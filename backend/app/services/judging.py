"""Track-based judging (docs/judges-portal.md).

Organisers assign each judge to a track. The judge sees only those contests, the track's
finalist teams (from judging day), and scores each team with the track's judge rubric:
marks per criterion that add up to one mark out of 1000.
"""
import datetime as dt
from typing import Iterable, List, Optional

from sqlalchemy.orm import Session

from app.models import (
    Hackathon, HackathonRound, JudgeAssignment, ProblemStatement, Submission, SubmissionType, Team, Track, User,
)
from app.services.scoring.constants import get_rubric

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))

# What judges score when a track has no rubric of its own: the live task, then their questions.
DEFAULT_JUDGE_RUBRIC = [
    {
        "name": "Live task",
        "max": 600,
        "description": "The team does a short task live in the session and explains what happened.",
        "bands": [
            {"from": 480, "to": 600, "text": "Done correctly, and they explained what happened"},
            {"from": 270, "to": 479, "text": "Partly done, or done with a mistake they noticed and explained"},
            {"from": 70, "to": 269, "text": "Tried, but it did not work and they were unsure why"},
            {"from": 0, "to": 69, "text": "Could not start, or only talked about it"},
        ],
    },
    {
        "name": "Questions",
        "max": 400,
        "description": "Your questions about their work, answered by any member of the team.",
        "bands": [
            {"from": 300, "to": 400, "text": "Clear answers from any member, with honest limits and reasons"},
            {"from": 170, "to": 299, "text": "Good answers from one person, or some gaps"},
            {"from": 1, "to": 169, "text": "Memorised or vague answers"},
            {"from": 0, "to": 0, "text": "Could not explain their own work"},
        ],
    },
]

# The judges' brief organisers fill in (Hackathon.judge_brief).
BRIEF_DEFAULTS = {
    "onboarding_at": None,      # ISO time of the judges' onboarding call
    "onboarding_url": None,     # its meeting link
    "onboarding_note": None,    # e.g. "Dashboard demo with our founder"
    "statements_at": None,      # when problem statements are released (else the contest start)
    "review_minutes": 60,       # reading reports before the pitches
    "pitch_minutes": 5,         # each team's pitch
    "qa_minutes": 10,           # judges' questions per team
    "finalists": [],            # team ids judges score (max 6 a track); empty = top 6 of the shortlist, else of the track
}


def utc_iso(value: Optional[dt.datetime]) -> Optional[str]:
    return value.isoformat() + "Z" if value else None


def brief(h: Hackathon) -> dict:
    stored = h.judge_brief if isinstance(h.judge_brief, dict) else {}
    return {**BRIEF_DEFAULTS, **{k: v for k, v in stored.items() if k in BRIEF_DEFAULTS}}


def winners_count(h: Hackathon) -> int:
    return len(h.prizes) if isinstance(h.prizes, list) and h.prizes else 3


# ------------------------------------------------------------------ rubrics
def judge_rubric(track: Optional[Track]) -> List[dict]:
    stored = track.judge_rubric if track is not None else None
    return stored if valid_rubric(stored) is None else DEFAULT_JUDGE_RUBRIC


def valid_rubric(criteria) -> Optional[str]:
    """None when the rubric is usable, else what is wrong with it."""
    if not isinstance(criteria, list) or not criteria:
        return "Add at least one criterion"
    if len(criteria) > 10:
        return "Use at most 10 criteria"
    names = set()
    for c in criteria:
        if not isinstance(c, dict) or not str(c.get("name") or "").strip():
            return "Every criterion needs a name"
        name = str(c["name"]).strip()
        if name.lower() in names:
            return f'"{name}" is listed twice'
        names.add(name.lower())
        if not isinstance(c.get("max"), int) or isinstance(c.get("max"), bool) or c["max"] <= 0:
            return f'"{name}" needs points above 0'
    if sum(c["max"] for c in criteria) != 1000:
        return f"The points add up to {sum(c['max'] for c in criteria)}; they must add up to 1000"
    return None


def clean_rubric(criteria: list) -> List[dict]:
    out = []
    for c in criteria:
        bands = []
        for b in c.get("bands") or []:
            if isinstance(b, dict) and str(b.get("text") or "").strip():
                bands.append({"from": int(b.get("from") or 0), "to": int(b.get("to") or 0), "text": str(b["text"]).strip()[:300]})
        out.append({"name": str(c["name"]).strip()[:80], "max": int(c["max"]),
                    "description": (str(c.get("description") or "").strip()[:400] or None), "bands": bands[:6]})
    return out


def track_kind(db: Session, h: Hackathon, track: Optional[Track]) -> str:
    """tech or non_tech: what the track's teams submit."""
    if track is not None:
        label = (track.label or "").lower()
        if "idea" in label or "non" in label:
            return "non_tech"
        if "tech" in label:
            return "tech"
    return "tech"


def file_rubric(db: Session, h: Hackathon, track: Optional[Track]) -> dict:
    """The rubric the teams' files are scored with (AI report), for the judge's reference."""
    kind = track_kind(db, h, track)
    statement = None
    if track is not None:
        statement = (db.query(ProblemStatement)
                     .filter(ProblemStatement.hackathon_id == h.id, ProblemStatement.track_id == track.id)
                     .order_by(ProblemStatement.id).first())
    rubric = get_rubric(h, SubmissionType(kind), statement)
    return {"kind": kind, "categories": [{"name": k, "max": v} for k, v in rubric.items()]}


# ------------------------------------------------------------------ who judges what
def confirmed(db: Session, user: User, hackathon_id: Optional[int] = None) -> List[JudgeAssignment]:
    q = db.query(JudgeAssignment).filter(JudgeAssignment.user_id == user.id, JudgeAssignment.status == "confirmed")
    if hackathon_id is not None:
        q = q.filter(JudgeAssignment.hackathon_id == hackathon_id)
    return q.all()


def session(h: Hackathon, track: Optional[Track]):
    at = (track.judging_at if track is not None else None) or h.judging_at
    url = (track.meet_url if track is not None else None) or h.judging_meet_url
    return at, url


def reports_from(h: Hackathon, track: Optional[Track]) -> Optional[dt.datetime]:
    """When judges can open their teams (UTC): the start of judging day in India, else when
    submissions close. None = open now."""
    at, _ = session(h, track)
    if at:
        day = at.replace(tzinfo=dt.timezone.utc).astimezone(IST).date()
        return dt.datetime.combine(day, dt.time(0, 0), tzinfo=IST).astimezone(dt.timezone.utc).replace(tzinfo=None)
    return h.submission_deadline


def reports_open(h: Hackathon, track: Optional[Track], now: Optional[dt.datetime] = None) -> bool:
    start = reports_from(h, track)
    return start is None or (now or dt.datetime.utcnow()) >= start


FINALISTS_PER_TRACK = 6  # judges see only the top six teams of their track


def _ranked(db: Session, h: Hackathon, teams: List[Team]) -> List[Team]:
    """Teams best first, by the latest round with scores for any of them; unscored teams last."""
    from app.routers.leaderboard import _build_leaderboard

    ids = {t.id for t in teams}
    score: dict = {}
    rounds = (db.query(HackathonRound.number).filter(HackathonRound.hackathon_id == h.id)
              .order_by(HackathonRound.number.desc()).all())
    for (n,) in rounds or [(None,)]:  # no round rows: the contest's default leaderboard
        try:
            entries = _build_leaderboard(db, h.id, n)
        except Exception:  # a round that can't be ranked doesn't block judging
            continue
        for e in entries:
            if e.team_id in ids and e.team_id not in score:
                score[e.team_id] = e.total_score or 0
        if score:
            break
    return sorted(teams, key=lambda t: (t.id not in score, -score.get(t.id, 0), t.name or ""))


def finalist_teams(db: Session, h: Hackathon, track: Optional[Track]) -> List[Team]:
    """The teams judges score, at most the top six of the track: the organisers' finalists,
    else the last round's shortlist, else every team, ranked by the latest scored round."""
    q = db.query(Team).filter(Team.hackathon_id == h.id)
    if track is not None:
        q = q.filter(Team.track_id == track.id)
    teams = q.order_by(Team.name).all()
    picked = {int(i) for i in (brief(h)["finalists"] or []) if str(i).isdigit()}
    if picked:
        teams = [t for t in teams if t.id in picked]
    else:
        last = (db.query(HackathonRound).filter(HackathonRound.hackathon_id == h.id)
                .order_by(HackathonRound.number.desc()).first())
        if last and (last.open_to or "shortlist") == "shortlist" and last.shortlist:
            ids = {s.team_id for s in last.shortlist}
            teams = [t for t in teams if t.id in ids]
    if len(teams) <= FINALISTS_PER_TRACK:
        return teams
    return _ranked(db, h, teams)[:FINALISTS_PER_TRACK]


def judged_submission(team: Team) -> Optional[Submission]:
    """The submission a judge's mark is attached to: the team's latest."""
    subs = sorted(team.submissions or [], key=lambda s: (s.round_number or 0, s.created_at or dt.datetime.min, s.id))
    return subs[-1] if subs else None


def scope_tracks(assignments: Iterable[JudgeAssignment]) -> Optional[set]:
    """Track ids a judge judges in one contest, or None for every team (a whole-contest judge)."""
    rows = list(assignments)
    if any(a.track_id is None for a in rows):
        return None
    return {a.track_id for a in rows}


def may_score(db: Session, user: User, submission: Submission) -> bool:
    """A judge may mark a submission only of a finalist team in a track they judge."""
    team = submission.team
    if not team:
        return False
    rows = confirmed(db, user, team.hackathon_id)
    if not rows:
        return False
    scope = scope_tracks(rows)
    if scope is not None and team.track_id not in scope:
        return False
    h = team.hackathon
    track = next((t for t in h.tracks if t.id == team.track_id), None)
    return any(t.id == team.id for t in finalist_teams(db, h, track))


def team_games(db: Session, h: Hackathon, team: Team) -> List[dict]:
    """The team's game rounds: the team score and each member's percent per game (0-100)."""
    from app.models import Game
    from app.services.rounds import game_round_scores, is_game_round, round_name

    names = dict(db.query(Game.slug, Game.name))
    out = []
    for row in (db.query(HackathonRound).filter(HackathonRound.hackathon_id == h.id)
                .order_by(HackathonRound.number).all()):
        if not is_game_round(row):
            continue
        try:
            entry = next((t for t in game_round_scores(db, h, row.number, row) if t["team_id"] == team.id), None)
        except Exception:  # one round that can't be scored doesn't hide the others
            entry = None
        members = []
        for m in (entry or {}).get("members", []):
            members.append({"user_id": m["user_id"], "score": m["score"], "played": m["played"],
                            "games": [{"name": names.get(slug, slug), "percent": pc} for slug, pc in (m["best_percent"] or {}).items()]})
        out.append({"number": row.number, "name": round_name(row.number, row),
                    "score": entry["score"] if entry and entry["members_played"] else None, "members": members})
    return out


def team_interviews(db: Session, h: Hackathon, team: Team) -> List[dict]:
    """Each member's AI interview (ZIOS) in the contest: status and marks."""
    from app.models import InterviewAssessment, InterviewInvite

    users = {m.user_id for m in team.members}
    rows = (db.query(InterviewInvite, InterviewAssessment)
            .join(InterviewAssessment, InterviewAssessment.id == InterviewInvite.assessment_id)
            .filter(InterviewAssessment.hackathon_id == h.id)
            .filter((InterviewInvite.team_id == team.id) | (InterviewInvite.user_id.in_(users or {0})))
            .order_by(InterviewAssessment.round_number, InterviewInvite.id).all())
    return [{"user_id": inv.user_id, "round_number": a.round_number, "title": a.title, "status": inv.status,
             "scoring_status": inv.scoring_status, "total": inv.total, "max_total": inv.max_total,
             "flags": inv.flag_count, "completed_at": utc_iso(inv.completed_at)}
            for inv, a in rows if inv.user_id in users]
