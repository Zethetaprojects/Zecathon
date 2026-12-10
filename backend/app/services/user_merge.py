"""Find accounts that probably belong to one person, and merge one into another.

A merge moves everything the removed account owns (team places, game results and launches,
judge scores, hackathons it created, support messages) to the kept account, then deactivates
the removed account and records where it went. Nothing is deleted.
"""

from collections import defaultdict

from sqlalchemy.orm import Session

from app.models import (
    Evaluation, GameAttempt, GameLaunch, Hackathon, JudgeScore, LoginCode, SupportMessage,
    Team, TeamMember, User,
)

GMAIL = {"gmail.com", "googlemail.com"}


class MergeError(Exception):
    pass


def normalized_email(email: str | None) -> str:
    """The inbox an address delivers to: case ignored, and for Gmail, dots and +tags too."""
    e = (email or "").strip().lower()
    if "@" not in e:
        return e
    local, domain = e.rsplit("@", 1)
    if domain in GMAIL:
        local, domain = local.split("+", 1)[0].replace(".", ""), "gmail.com"
    return f"{local}@{domain}"


def _summary(db: Session, u: User) -> dict:
    return {
        "id": u.id, "username": u.username, "email": u.email, "display_name": u.display_name,
        "role": u.role.value, "zetheta_linked": u.zetheta_linked, "has_password": u.has_password,
        "created_at": u.created_at,
        "teams": db.query(TeamMember).filter(TeamMember.user_id == u.id).count(),
        "game_results": db.query(GameAttempt).filter(
            GameAttempt.zetheta_sub.in_([s for s in (u.zetheta_sub, f"zk:{u.id}") if s])).count(),
    }


def find_duplicates(db: Session) -> list[dict]:
    """Groups of active accounts that look like one person, strongest reason first."""
    users = db.query(User).filter(User.is_active.is_(True)).all()
    keys: dict[tuple[int, str], dict[str, list[User]]] = {
        (0, "Same inbox (Gmail dots, +tags or capitals)"): defaultdict(list),
        (1, "Same name"): defaultdict(list),
        (2, "Same email name, different domain"): defaultdict(list),
    }
    for u in users:
        keys[(0, "Same inbox (Gmail dots, +tags or capitals)")][normalized_email(u.email)].append(u)
        name = " ".join((u.display_name or "").lower().split())
        if len(name) >= 4:
            keys[(1, "Same name")][name].append(u)
        local = (u.email or "").lower().split("@")[0]
        if len(local) >= 5:
            keys[(2, "Same email name, different domain")][local].append(u)

    groups, seen = [], set()
    for (_, reason), buckets in sorted(keys.items()):
        for members in buckets.values():
            ids = frozenset(u.id for u in members)
            if len(ids) < 2 or ids in seen:
                continue
            seen.add(ids)
            groups.append({"reason": reason, "users": [_summary(db, u) for u in sorted(members, key=lambda x: x.id)]})
    return groups


def merge_users(db: Session, *, keep: User, remove: User) -> dict:
    """Move everything from `remove` to `keep`, then deactivate `remove`. Refuses (changing
    nothing) when the two can't be combined, for example teams in the same hackathon."""
    if keep.id == remove.id:
        raise MergeError("Pick two different accounts.")
    if not keep.is_active:
        raise MergeError("The account to keep is deactivated.")

    moved = defaultdict(int)

    # Team places: one person can be in only one team per hackathon.
    keep_teams = {t.hackathon_id: t.id for t in
                  db.query(Team).join(TeamMember).filter(TeamMember.user_id == keep.id)}
    for m in db.query(TeamMember).filter(TeamMember.user_id == remove.id).all():
        team = db.get(Team, m.team_id)
        other = keep_teams.get(team.hackathon_id)
        if other is None:
            m.user_id = keep.id
            keep_teams[team.hackathon_id] = team.id
            moved["team places"] += 1
        elif other == team.id:
            if m.role == "leader":  # keep the leadership
                kept = db.query(TeamMember).filter_by(team_id=team.id, user_id=keep.id).first()
                kept.role = "leader"
            db.delete(m)
        else:
            raise MergeError(f"Both accounts are in different teams of “{team.hackathon.name}”. "
                             "Remove one of them from its team first.")

    # Judge scores: one score per judge per submission.
    keep_scored = {s.submission_id for s in db.query(JudgeScore).filter(JudgeScore.judge_id == keep.id)}
    for s in db.query(JudgeScore).filter(JudgeScore.judge_id == remove.id).all():
        if s.submission_id in keep_scored:
            raise MergeError("Both accounts scored the same submission as judges.")
        s.judge_id = keep.id
        moved["judge scores"] += 1

    # Game results: hackathon plays are stored under "zk:<user id>", practice under the ZeTheta sub.
    for a in db.query(GameAttempt).filter(
            (GameAttempt.user_id == remove.id) | (GameAttempt.zetheta_sub == f"zk:{remove.id}")).all():
        a.user_id = keep.id
        if a.zetheta_sub == f"zk:{remove.id}":
            a.zetheta_sub = f"zk:{keep.id}"
        moved["game results"] += 1
    moved["game launches"] += db.query(GameLaunch).filter(GameLaunch.user_id == remove.id).update(
        {GameLaunch.user_id: keep.id}, synchronize_session=False)
    moved["hackathons created"] += db.query(Hackathon).filter(Hackathon.created_by == remove.id).update(
        {Hackathon.created_by: keep.id}, synchronize_session=False)
    moved["support messages"] += db.query(SupportMessage).filter(SupportMessage.user_id == remove.id).update(
        {SupportMessage.user_id: keep.id}, synchronize_session=False)
    db.query(Evaluation).filter(Evaluation.reviewed_by == remove.username).update(
        {Evaluation.reviewed_by: keep.username}, synchronize_session=False)
    db.query(LoginCode).filter(LoginCode.user_id == remove.id).delete(synchronize_session=False)

    # ZeTheta link: an account holds one. If the kept one has none, it takes over the removed
    # one's, so that ZeTheta login lands on the kept account. Otherwise the removed account's
    # practice results are moved under the kept account's ZeTheta id.
    old_sub = remove.zetheta_sub
    remove.zetheta_sub = None
    db.flush()
    if old_sub:
        if not keep.zetheta_sub:
            keep.zetheta_sub, keep.zetheta_issuer = old_sub, remove.zetheta_issuer
            moved["ZeTheta link"] += 1
        else:
            moved["game results"] += db.query(GameAttempt).filter(GameAttempt.zetheta_sub == old_sub).update(
                {GameAttempt.zetheta_sub: keep.zetheta_sub}, synchronize_session=False)
            remove.merged_zetheta_sub = old_sub  # so its ZeTheta login can point to the kept account

    if remove.cv_path and not keep.cv_path:
        keep.cv_path, keep.cv_filename, keep.cv_uploaded_at = remove.cv_path, remove.cv_filename, remove.cv_uploaded_at
        remove.cv_path = remove.cv_filename = remove.cv_uploaded_at = None
        moved["CV"] += 1
    keep.display_name = keep.display_name or remove.display_name
    if not keep.has_password and remove.has_password:
        keep.hashed_password, keep.must_change_password = remove.hashed_password, remove.must_change_password
    remove.is_active = False
    remove.merged_into_id = keep.id
    db.commit()
    return {"kept": keep.id, "removed": remove.id, "moved": {k: v for k, v in moved.items() if v}}
