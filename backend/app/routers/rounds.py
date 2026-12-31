"""Hackathon rounds, shortlists and judges' marks.

Round 1 is the hackathon itself. Organisers add rounds 2, 3... and shortlist the
teams that advance; once a round is published those teams see it and may submit
to it. Judges (and the hackathon's managers) can mark any submission out of
1000; each round's judge weight decides how much those marks count against the
AI score on that round's leaderboard.
"""
import datetime as dt
import logging
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, selectinload

from app.auth import get_current_active_user, is_platform_admin, optional_user, require_permission
from app.database import get_db
from app.models import Game, Hackathon, HackathonRound, Track, InterviewAssessment, InterviewInvite, JudgeScore, RoundShortlist, Submission, Team, TeamMember, User, UserRole
from app.routers.common import can_access_hackathon, can_manage_hackathon, can_see_hackathon
from app.schemas import EvaluationOut, JudgeScoreIn, JudgeScoreOut, ReviewIn, RoundOut, RoundUpdate, ShortlistUpdate
from app.services.game_events import GameEventError, clean_settings, ensure_event, numeric_options
from app.services.games import scoring_info
from app.services.rounds import game_round_scores, game_status, game_window, get_round, last_round_number, round_name
from app.services import worklens
from app.services.tracks import all_round_slugs, open_to_everyone, round_track_ids, takes_part, team_slugs, track_games

router = APIRouter()
logger = logging.getLogger(__name__)

MAX_ROUNDS = 10


def _hackathon(db: Session, hackathon_id: int) -> Hackathon:
    hackathon = db.query(Hackathon).filter(Hackathon.id == hackathon_id).first()
    if not hackathon:
        raise HTTPException(status_code=404, detail="Hackathon not found")
    return hackathon


def _managed_hackathon(db: Session, hackathon_id: int, user: User) -> Hackathon:
    hackathon = _hackathon(db, hackathon_id)
    if not can_manage_hackathon(user, hackathon):
        raise HTTPException(status_code=403, detail="Only the hackathon organiser or an admin can change its rounds")
    return hackathon


def _round_out(db: Session, hackathon: Hackathon, number: int, row: HackathonRound | None, user: User) -> RoundOut:
    staff = can_manage_hackathon(user, hackathon) or user.role == UserRole.judge
    submission_count = (
        db.query(Submission)
        .join(Team, Submission.team_id == Team.id)
        .filter(Team.hackathon_id == hackathon.id, Submission.round_number == number)
        .count()
    )
    out = RoundOut(
        number=number,
        name=round_name(number, row),
        instructions=row.instructions if row else None,
        submission_deadline=hackathon.submission_deadline if number == 1 else (row.submission_deadline if row else None),
        judge_weight=row.judge_weight if row else 0,
        # Round 1 is open to every team from the start.
        published=True if number == 1 else bool(row and row.published),
        results_published=bool(row and row.results_published),
        submission_count=submission_count,
        track_ids=round_track_ids(row),
        open_to="everyone" if open_to_everyone(row) else "shortlist",
    )
    if row and row.is_game:
        games = {g.slug: g for g in db.query(Game).filter(Game.slug.in_(all_round_slugs(row)))}
        start, end = game_window(hackathon, number, row)
        out.kind = "game"
        out.game_slugs = [s for s in (row.game_slugs or []) if s in games]
        per_track = track_games(row)
        out.track_games = {str(k): [s for s in v if s in games] for k, v in per_track.items()}

        def game_out(g, track_id=None):
            return {"slug": g.slug, "name": g.name, "skills": g.skills,
                    # launch: plays through a Zeckathon launch token (no ZeTheta needed for this game)
                    "launch": bool(g.launch_url and g.is_active),
                    "available": bool((g.play_url or g.launch_url) and g.is_active),
                    "scoring": scoring_info(g),
                    # None = a common game every team plays; else only that track's teams.
                    "track_id": track_id,
                    # Settings organisers can give this game per round (e.g. time per match).
                    "settings": numeric_options(g) if staff else []}

        out.games = [game_out(games[s]) for s in out.game_slugs]
        for track_id, slugs in per_track.items():
            out.games += [game_out(games[s], track_id) for s in slugs if s in games and s not in out.game_slugs]
        out.opens_at = row.opens_at
        out.attempt_rule = row.attempt_rule or "best"
        if staff:
            out.game_settings = {k: v for k, v in (row.game_settings or {}).items() if k in games}
        out.window_start, out.window_end = start, end
        out.game_status = game_status(hackathon, number, row)
        if number == 1:
            out.submission_deadline = end
    if row and row.is_interview:
        start, end = game_window(hackathon, number, row)
        out.kind = "interview"
        out.opens_at = row.opens_at
        out.window_start, out.window_end = start, end
        out.game_status = game_status(hackathon, number, row)
        if number == 1:
            out.submission_deadline = end
        a = (db.query(InterviewAssessment)
             .filter(InterviewAssessment.hackathon_id == hackathon.id, InterviewAssessment.round_number == number,
                     InterviewAssessment.replaced.is_(False))
             .order_by(InterviewAssessment.id.desc()).first())
        out.interview = {"status": a.status, "published": a.published, "time_limit_min": (a.config or {}).get("time_limit_min"),
                         "questions": (a.config or {}).get("questions_per_set")} if a else None
    if number > 1 and row and (staff or row.published):
        teams = sorted((s.team for s in row.shortlist if s.team), key=lambda t: t.name.lower())
        out.shortlisted_team_ids = [t.id for t in teams]
        out.shortlisted_teams = [{"id": t.id, "name": t.name} for t in teams]
    return out


def _all_rounds(db: Session, hackathon: Hackathon, user: User) -> List[RoundOut]:
    rows = {
        r.number: r
        for r in db.query(HackathonRound)
        .options(selectinload(HackathonRound.shortlist).selectinload(RoundShortlist.team))
        .filter(HackathonRound.hackathon_id == hackathon.id)
    }
    numbers = sorted({1, *rows})
    return [_round_out(db, hackathon, n, rows.get(n), user) for n in numbers]


@router.get("/{hackathon_id}/rounds", response_model=List[RoundOut])
def list_rounds(
    hackathon_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    hackathon = _hackathon(db, hackathon_id)
    if not can_access_hackathon(current_user, hackathon):
        raise HTTPException(status_code=403, detail="You do not have access to this hackathon")
    return _all_rounds(db, hackathon, current_user)


@router.get("/public/{hackathon_id}/rounds", response_model=List[RoundOut])
def list_public_rounds(hackathon_id: int, db: Session = Depends(get_db), viewer: Optional[User] = Depends(optional_user)):
    """Rounds as anyone may see them: unpublished rounds keep their shortlist hidden."""
    hackathon = _hackathon(db, hackathon_id)
    if not can_see_hackathon(viewer, hackathon):
        raise HTTPException(status_code=404, detail="Hackathon not found")
    anonymous = User(id=0, role=UserRole.participant)
    return _all_rounds(db, hackathon, anonymous)


def _round_submission_count(db: Session, hackathon_id: int, number: int) -> int:
    return (
        db.query(Submission)
        .join(Team, Submission.team_id == Team.id)
        .filter(Team.hackathon_id == hackathon_id, Submission.round_number == number)
        .count()
    )


def _interviews_taken(db: Session, row: HackathonRound) -> bool:
    return bool(
        db.query(InterviewInvite.id)
        .join(InterviewAssessment, InterviewInvite.assessment_id == InterviewAssessment.id)
        .filter(InterviewAssessment.hackathon_id == row.hackathon_id, InterviewAssessment.round_number == row.number)
        .first()
    )


def _apply_game_settings(db: Session, row: HackathonRound, payload: RoundUpdate, deadline=None) -> None:
    """Round type, counted games, opening time and attempt rule. Everything is checked
    before anything changes, so a refused update leaves the round as it was."""
    fields = payload.model_fields_set
    kind = payload.kind if ("kind" in fields and payload.kind) else (row.kind or "submission")
    slugs = payload.game_slugs if ("game_slugs" in fields and payload.game_slugs is not None) else (row.game_slugs or [])
    per_track = payload.track_games if ("track_games" in fields and payload.track_games is not None) else (row.track_games or {})
    per_track = {str(k): list(dict.fromkeys(v or [])) for k, v in per_track.items() if v}
    track_ids = (payload.track_ids or None) if "track_ids" in fields else row.track_ids
    open_to = payload.open_to if ("open_to" in fields and payload.open_to) else (row.open_to or "shortlist")
    hackathon_tracks = {t.id for t in db.query(Track.id).filter(Track.hackathon_id == row.hackathon_id)}
    if track_ids:
        track_ids = sorted({int(i) for i in track_ids})
        if set(track_ids) - hackathon_tracks:
            raise HTTPException(status_code=400, detail="Some of those tracks are not in this hackathon")
    bad = [k for k in per_track if not k.isdigit() or int(k) not in hackathon_tracks]
    if bad:
        raise HTTPException(status_code=400, detail="Track games refer to tracks that are not in this hackathon")
    opens_at = payload.opens_at if "opens_at" in fields else row.opens_at
    rule = payload.attempt_rule if ("attempt_rule" in fields and payload.attempt_rule) else (row.attempt_rule or "best")
    closes_at = deadline if deadline is not None else row.submission_deadline

    current = row.kind or "submission"
    if kind != "submission" and current != kind and _round_submission_count(db, row.hackathon_id, row.number):
        label = "a game round" if kind == "game" else "an AI interview round"
        raise HTTPException(status_code=400, detail=f"Teams have already submitted to this round, so it cannot become {label}")
    if current == "interview" and kind != "interview" and row.id and _interviews_taken(db, row):
        raise HTTPException(status_code=400, detail="People already have interviews in this round, so its type can't change")
    wanted = list(payload.game_slugs or []) if "game_slugs" in fields else []
    if "track_games" in fields:
        wanted += [s for v in per_track.values() for s in v]
    if wanted:
        known = {slug for (slug,) in db.query(Game.slug)}
        unknown = sorted({s for s in wanted if s not in known})
        if unknown:
            raise HTTPException(status_code=400, detail=f"Unknown games: {', '.join(unknown)}")
    if kind == "game" and not slugs and not per_track:
        raise HTTPException(status_code=400, detail="Pick at least one game for a game round")
    if kind in ("game", "interview") and opens_at and closes_at and opens_at >= closes_at:
        raise HTTPException(status_code=400, detail="The round must close after it opens")
    settings = row.game_settings or {}
    if "game_settings" in fields and payload.game_settings is not None:
        in_round = set(slugs) | {s for v in per_track.values() for s in v}
        found = {g.slug: g for g in db.query(Game).filter(Game.slug.in_(list(payload.game_settings)))}
        settings = {}
        for slug, values in payload.game_settings.items():
            if slug not in in_round or slug not in found:
                continue  # settings for a game that isn't in the round are dropped
            try:
                cleaned = clean_settings(found[slug], values)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc))
            if cleaned:
                settings[slug] = cleaned

    row.kind, row.game_slugs, row.opens_at, row.attempt_rule = kind, slugs, opens_at, rule
    row.track_games, row.track_ids, row.open_to = per_track or None, track_ids or None, open_to
    row.game_settings = settings or None


def _sync_game_events(db: Session, hackathon: Hackathon, row: HackathonRound) -> list:
    """Create or update this round on every game in it that keeps its own rounds, so a refusal
    shows up for the organiser now rather than for the first player at launch."""
    if not row.is_game:
        return []
    out = []
    _, end = game_window(hackathon, row.number, row)
    for game in db.query(Game).filter(Game.slug.in_(all_round_slugs(row)), Game.events_url.isnot(None)).order_by(Game.name):
        if not game.is_active:
            continue
        try:
            event = ensure_event(db, game=game, hackathon=hackathon, round_row=row, window_end=end, round_name=round_name(row.number, row))
            out.append({"slug": game.slug, "name": game.name, "ok": True, "message": f"Round ready on {game.name}", "event_id": event})
        except GameEventError as exc:
            db.rollback()
            out.append({"slug": game.slug, "name": game.name, "ok": False, "message": f"{game.name}: {exc}"})
        except Exception:  # never fail the save because a game is down
            db.rollback()
            logger.exception("Game event sync failed for %s hackathon=%s round=%s", game.slug, hackathon.id, row.number)
            out.append({"slug": game.slug, "name": game.name, "ok": False, "message": f"{game.name} couldn't be reached"})
    return out


@router.post("/{hackathon_id}/rounds", response_model=RoundOut, status_code=status.HTTP_201_CREATED)
def add_round(
    hackathon_id: int,
    payload: RoundUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("edit_hackathon")),
):
    hackathon = _managed_hackathon(db, hackathon_id, current_user)
    number = last_round_number(db, hackathon_id) + 1
    if number > MAX_ROUNDS:
        raise HTTPException(status_code=400, detail=f"A hackathon can have at most {MAX_ROUNDS} rounds")
    row = HackathonRound(
        hackathon_id=hackathon_id,
        number=number,
        name=payload.name,
        instructions=payload.instructions,
        submission_deadline=payload.submission_deadline,
        judge_weight=payload.judge_weight if payload.judge_weight is not None else 0,
        published=False,  # publish after shortlisting
        kind="submission",
        attempt_rule="best",
    )
    _apply_game_settings(db, row, payload)
    db.add(row)
    db.commit()
    db.refresh(row)
    logger.info("Round %s added to hackathon id=%s by user id=%s", number, hackathon_id, current_user.id)
    sync = _sync_game_events(db, hackathon, row)
    return _round_out(db, hackathon, number, row, current_user).model_copy(update={"game_sync": sync})


@router.put("/{hackathon_id}/rounds/{number}", response_model=RoundOut)
def update_round(
    hackathon_id: int,
    number: int,
    payload: RoundUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("edit_hackathon")),
):
    hackathon = _managed_hackathon(db, hackathon_id, current_user)
    row = get_round(db, hackathon_id, number)
    if not row:
        if number != 1:
            raise HTTPException(status_code=404, detail="Round not found")
        # Round 1 gets a settings row the first time it is named or weighted.
        row = HackathonRound(hackathon_id=hackathon_id, number=1, judge_weight=0, published=True, results_published=False,
                             kind="submission", attempt_rule="best")
        db.add(row)

    fields = payload.model_fields_set
    if "name" in fields:
        row.name = payload.name
    if "instructions" in fields:
        row.instructions = payload.instructions
    if "judge_weight" in fields and payload.judge_weight is not None:
        row.judge_weight = payload.judge_weight
    # Round 1 games can close at their own time (the hackathon's deadline otherwise).
    sets_deadline = "submission_deadline" in fields and (number > 1 or (payload.kind or row.kind) in ("game", "interview"))
    _apply_game_settings(db, row, payload, payload.submission_deadline if sets_deadline else None)
    if sets_deadline:
        row.submission_deadline = payload.submission_deadline
    if "results_published" in fields and payload.results_published is not None:
        if payload.results_published and number > 1 and not row.published:
            raise HTTPException(status_code=400, detail="Publish the round itself before publishing its results")
        row.results_published = payload.results_published
        logger.info("Results of round %s of hackathon id=%s %s by user id=%s", number, hackathon_id,
                    "published" if payload.results_published else "hidden", current_user.id)
    if number > 1:
        if "published" in fields and payload.published is not None:
            if payload.published and not row.shortlist and not open_to_everyone(row):
                raise HTTPException(status_code=400, detail="Shortlist at least one team before publishing this round")
            row.published = payload.published
            if row.published and not row.published_at:
                row.published_at = dt.datetime.utcnow()
    db.commit()
    db.refresh(row)
    logger.info("Round %s of hackathon id=%s updated by user id=%s (%s)", number, hackathon_id, current_user.id, sorted(fields))
    if payload.results_published:
        # scores reach ZeTheta only now; publishing again sends whatever it still lacks
        worklens.export_round_in_background(hackathon_id, number)
    sync = _sync_game_events(db, hackathon, row)
    return _round_out(db, hackathon, number, row, current_user).model_copy(update={"game_sync": sync})


@router.delete("/{hackathon_id}/rounds/{number}", status_code=status.HTTP_204_NO_CONTENT)
def delete_round(
    hackathon_id: int,
    number: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("edit_hackathon")),
):
    _managed_hackathon(db, hackathon_id, current_user)
    if number == 1:
        raise HTTPException(status_code=400, detail="Round 1 is the hackathon itself and cannot be removed")
    row = get_round(db, hackathon_id, number)
    if not row:
        raise HTTPException(status_code=404, detail="Round not found")
    if number != last_round_number(db, hackathon_id):
        raise HTTPException(status_code=400, detail="Remove the later rounds first")
    has_submissions = (
        db.query(Submission)
        .join(Team, Submission.team_id == Team.id)
        .filter(Team.hackathon_id == hackathon_id, Submission.round_number == number)
        .first()
    )
    if has_submissions:
        raise HTTPException(status_code=400, detail="Teams have already submitted to this round, so it cannot be removed")
    if _interviews_taken(db, row):
        raise HTTPException(status_code=400, detail="People already have interviews in this round, so it cannot be removed")
    db.delete(row)
    db.commit()
    logger.info("Round %s removed from hackathon id=%s by user id=%s", number, hackathon_id, current_user.id)
    return None


@router.put("/{hackathon_id}/rounds/{number}/shortlist", response_model=RoundOut)
def set_shortlist(
    hackathon_id: int,
    number: int,
    payload: ShortlistUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("edit_hackathon")),
):
    """Replace the list of teams that advance to this round."""
    hackathon = _managed_hackathon(db, hackathon_id, current_user)
    if number == 1:
        raise HTTPException(status_code=400, detail="Every team takes part in round 1; shortlists start from round 2")
    row = get_round(db, hackathon_id, number)
    if not row:
        raise HTTPException(status_code=404, detail="Round not found")

    wanted = set(payload.team_ids)
    valid = {t.id for t in db.query(Team.id).filter(Team.hackathon_id == hackathon_id, Team.id.in_(wanted))} if wanted else set()
    unknown = wanted - valid
    if unknown:
        raise HTTPException(status_code=400, detail=f"Teams not in this hackathon: {sorted(unknown)}")
    if not wanted and row.published:
        raise HTTPException(status_code=400, detail="Unpublish the round before clearing its shortlist")

    removed = [s for s in row.shortlist if s.team_id not in wanted]
    submitted = {
        s.team_id
        for s in db.query(Submission.team_id).filter(
            Submission.round_number == number, Submission.team_id.in_([r.team_id for r in removed] or [0])
        )
    }
    if submitted:
        names = [s.team.name for s in removed if s.team_id in submitted]
        raise HTTPException(status_code=400, detail=f"Already submitted to this round, so they stay shortlisted: {', '.join(names)}")

    for s in removed:
        db.delete(s)
    existing = {s.team_id for s in row.shortlist}
    for team_id in wanted - existing:
        db.add(RoundShortlist(round_id=row.id, team_id=team_id))
    db.commit()
    db.refresh(row)
    logger.info("Shortlist for round %s of hackathon id=%s set to %s teams by user id=%s", number, hackathon_id, len(wanted), current_user.id)
    return _round_out(db, hackathon, number, row, current_user)


@router.get("/{hackathon_id}/rounds/my-status")
def my_round_status(
    hackathon_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """For a participant: which published rounds their team advanced to."""
    hackathon = _hackathon(db, hackathon_id)
    team = (
        db.query(Team)
        .join(TeamMember, TeamMember.team_id == Team.id)
        .filter(Team.hackathon_id == hackathon.id, TeamMember.user_id == current_user.id)
        .first()
    )
    if not team:
        return {"team_id": None, "rounds": []}
    rounds = (
        db.query(HackathonRound)
        .filter(HackathonRound.hackathon_id == hackathon.id, HackathonRound.number > 1, HackathonRound.published.is_(True))
        .order_by(HackathonRound.number)
        .all()
    )
    return {
        "team_id": team.id,
        "rounds": [
            {"number": r.number, "name": round_name(r.number, r), "kind": r.kind or "submission",
             # Whether the team takes part (shortlisted, or the round is open to every team of its tracks).
             "shortlisted": takes_part(r.number, r, team),
             "open_to": "everyone" if open_to_everyone(r) else "shortlist"}
            for r in rounds
        ],
    }


@router.get("/{hackathon_id}/rounds/{number}/game-scores")
def round_game_scores(
    hackathon_id: int,
    number: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """A game round's team scores with each member's counted percent per game.

    For the hackathon's organisers, its judges and Zeckathon staff, published or not.
    """
    hackathon = _hackathon(db, hackathon_id)
    allowed = is_platform_admin(current_user) or can_manage_hackathon(current_user, hackathon) or (
        current_user.role == UserRole.judge and can_access_hackathon(current_user, hackathon)
    )
    if not allowed:
        raise HTTPException(status_code=403, detail="Only this hackathon's organisers, judges and staff can see member game scores")
    row = get_round(db, hackathon_id, number)
    if not row or not row.is_game:
        raise HTTPException(status_code=404, detail="This round is not a game round")
    start, end = game_window(hackathon, number, row)
    return {
        "round": number,
        "window_start": start.isoformat() + "Z" if start else None,
        "window_end": end.isoformat() + "Z" if end else None,
        "attempt_rule": row.attempt_rule or "best",
        "status": game_status(hackathon, number, row),
        "teams": _with_utc(game_round_scores(db, hackathon, number, row)),
    }


def _z(value):
    return value.isoformat() + "Z" if value else None


def _with_utc(teams: List[dict]) -> List[dict]:
    """Datetimes as ISO strings with Z (they are stored as naive UTC)."""
    for t in teams:
        t["finished_at"] = _z(t["finished_at"])
        for m in t["members"]:
            m["finished_at"] = _z(m["finished_at"])
    return teams


@router.get("/{hackathon_id}/rounds/{number}/my-game-progress")
def my_game_progress(
    hackathon_id: int,
    number: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """For a participant: their team's progress in a game round.

    Who has connected ZeTheta and played each game, and the viewer's own counted
    percents. Teammates' percents and the team score appear once the organiser
    publishes the round's results.
    """
    hackathon = _hackathon(db, hackathon_id)
    row = get_round(db, hackathon_id, number)
    if not row or not row.is_game or (number > 1 and not row.published):
        raise HTTPException(status_code=404, detail="This round is not an open game round")
    team = (
        db.query(Team)
        .join(TeamMember, TeamMember.team_id == Team.id)
        .filter(Team.hackathon_id == hackathon.id, TeamMember.user_id == current_user.id)
        .first()
    )
    if not team:
        raise HTTPException(status_code=404, detail="You are not in a team in this hackathon")
    taking_part = takes_part(number, row, team)
    start, end = game_window(hackathon, number, row)
    scores = {t["team_id"]: t for t in game_round_scores(db, hackathon, number, row)} if taking_part else {}
    mine = scores.get(team.id)
    published = bool(row.results_published)
    members = []
    for m in (mine["members"] if mine else []):
        own = m["user_id"] == current_user.id
        members.append({
            "user_id": m["user_id"], "username": m["username"], "you": own,
            "zetheta_linked": m["zetheta_linked"],
            "played": {slug: v is not None for slug, v in m["best_percent"].items()},
            "percent": m["best_percent"] if (own or published) else None,
            "score": m["score"] if (own or published) else None,
        })
    return {
        "round": number,
        "team_id": team.id,
        "team_name": team.name,
        "taking_part": taking_part,
        "status": game_status(hackathon, number, row),
        "window_start": _z(start),
        "window_end": _z(end),
        "results_published": published,
        "team_score": mine["score"] if (mine and published) else None,
        "track_id": team.track_id,
        # The games this team plays in the round (common games plus its track's).
        "games": team_slugs(row, team.track_id),
        "members": members,
    }


# ---------------------------------------------------------------- judges' marks
judge_router = APIRouter()


def _submission_for_judging(db: Session, submission_id: int, user: User) -> Submission:
    submission = db.query(Submission).filter(Submission.id == submission_id).first()
    if not submission:
        raise HTTPException(status_code=404, detail="Submission not found")
    hackathon = submission.team.hackathon if submission.team else None
    if can_manage_hackathon(user, hackathon):
        return submission
    if user.role != UserRole.judge:
        raise HTTPException(status_code=403, detail="Only judges and the hackathon's organisers can mark submissions")
    # Judges mark only the finalist teams of the tracks they are assigned to.
    from app.services.judging import may_score

    if not may_score(db, user, submission):
        raise HTTPException(status_code=403, detail="You can mark only the finalist teams of the track you judge")
    return submission


@judge_router.get("/{submission_id}/judge-scores", response_model=List[JudgeScoreOut])
def list_judge_scores(
    submission_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("evaluate_submission")),
):
    submission = _submission_for_judging(db, submission_id, current_user)
    return sorted(submission.judge_scores, key=lambda j: j.updated_at)


@judge_router.put("/{submission_id}/judge-score", response_model=JudgeScoreOut)
def set_judge_score(
    submission_id: int,
    payload: JudgeScoreIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("evaluate_submission")),
):
    """Create or replace the current user's mark for a submission."""
    submission = _submission_for_judging(db, submission_id, current_user)
    mark = (
        db.query(JudgeScore)
        .filter(JudgeScore.submission_id == submission.id, JudgeScore.judge_id == current_user.id)
        .first()
    )
    if mark:
        mark.score = payload.score
        mark.comment = payload.comment
    else:
        mark = JudgeScore(submission_id=submission.id, judge_id=current_user.id, score=payload.score, comment=payload.comment)
        db.add(mark)
    db.commit()
    db.refresh(mark)
    logger.info("Judge mark %s for submission id=%s by user id=%s", payload.score, submission.id, current_user.id)
    return mark


@judge_router.delete("/{submission_id}/judge-score", status_code=status.HTTP_204_NO_CONTENT)
def delete_judge_score(
    submission_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("evaluate_submission")),
):
    submission = _submission_for_judging(db, submission_id, current_user)
    mark = (
        db.query(JudgeScore)
        .filter(JudgeScore.submission_id == submission.id, JudgeScore.judge_id == current_user.id)
        .first()
    )
    if not mark:
        raise HTTPException(status_code=404, detail="You have not marked this submission")
    db.delete(mark)
    db.commit()
    return None


@judge_router.put("/{submission_id}/review", response_model=EvaluationOut)
def resolve_review(
    submission_id: int,
    payload: ReviewIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("evaluate_submission")),
):
    """Record that a judge or organiser checked a flagged score; clears the flag."""
    submission = _submission_for_judging(db, submission_id, current_user)
    evaluation = submission.evaluation
    if not evaluation:
        raise HTTPException(status_code=400, detail="This submission has not been evaluated yet")
    evaluation.review_note = payload.note
    evaluation.reviewed_by = current_user.username
    evaluation.reviewed_at = dt.datetime.utcnow()
    evaluation.needs_review = False
    db.commit()
    db.refresh(evaluation)
    logger.info("Review of submission id=%s resolved by user id=%s", submission.id, current_user.id)
    return evaluation


@judge_router.delete("/{submission_id}/review", response_model=EvaluationOut)
def reopen_review(
    submission_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("evaluate_submission")),
):
    """Put the flag back (e.g. the review was a mistake); the note is cleared."""
    submission = _submission_for_judging(db, submission_id, current_user)
    evaluation = submission.evaluation
    if not evaluation:
        raise HTTPException(status_code=400, detail="This submission has not been evaluated yet")
    evaluation.review_note = None
    evaluation.reviewed_by = None
    evaluation.reviewed_at = None
    evaluation.needs_review = True
    db.commit()
    db.refresh(evaluation)
    logger.info("Review of submission id=%s reopened by user id=%s", submission.id, current_user.id)
    return evaluation
