from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session, selectinload

from app.auth import optional_user, require_permission
from app.database import get_db
from app.models import Evaluation, Hackathon, HackathonRound, ProblemStatement, Submission, Team, Track, User, UserRole
from app.routers.common import can_access_hackathon, can_manage_hackathon, can_see_hackathon
from app.schemas import LeaderboardEntry
from app.services.rounds import game_round_scores, get_round, is_game_round, published_result_rounds, round_score
from app.services.scoring.constants import verdict_for_score
from app.services.winners import pick_winners

router = APIRouter()


def default_round(db: Session, hackathon_id: int) -> int:
    """The latest round that has scored submissions (1 when nothing is scored yet)."""
    numbers = [
        n or 1
        for (n,) in db.query(Submission.round_number)
        .join(Team, Submission.team_id == Team.id)
        .outerjoin(Evaluation, Submission.id == Evaluation.submission_id)
        .filter(Team.hackathon_id == hackathon_id)
        .filter(or_(Evaluation.id.isnot(None), Submission.judge_scores.any()))
        .distinct()
    ]
    # Game rounds are scored as soon as they open (round 1, or once published).
    numbers += [
        r.number
        for r in db.query(HackathonRound).filter(HackathonRound.hackathon_id == hackathon_id, HackathonRound.kind == "game")
        if r.number == 1 or r.published
    ]
    return max(numbers, default=1)


def _build_leaderboard(db: Session, hackathon_id: int, round_number: Optional[int] = None,
                       track: Optional[int] = None) -> List[LeaderboardEntry]:
    """A round's leaderboard; with track, only that track's teams (tracks: docs/tracks.md)."""
    entries = _round_entries(db, hackathon_id, round_number)
    teams = dict(db.query(Team.id, Team.track_id).filter(Team.hackathon_id == hackathon_id))
    names = dict(db.query(Track.id, Track.name).filter(Track.hackathon_id == hackathon_id))
    for e in entries:
        e.track_id = teams.get(e.team_id)
        e.track_name = names.get(e.track_id)
    if track is not None:
        entries = [e for e in entries if e.track_id == track]
    return entries


def _round_entries(db: Session, hackathon_id: int, round_number: Optional[int] = None) -> List[LeaderboardEntry]:
    round_number = round_number or default_round(db, hackathon_id)
    row = get_round(db, hackathon_id, round_number)
    if is_game_round(row):
        return _game_leaderboard(db, hackathon_id, round_number, row)
    judge_weight = row.judge_weight if row else 0

    rows = (
        db.query(Team, ProblemStatement, Submission)
        .join(Submission, Team.id == Submission.team_id)
        .join(ProblemStatement, Submission.problem_statement_id == ProblemStatement.id)
        .options(selectinload(Submission.evaluation), selectinload(Submission.judge_scores))
        .filter(Team.hackathon_id == hackathon_id)
        .filter(Submission.round_number == round_number)
        .all()
    )
    entries: List[LeaderboardEntry] = []
    for team, ps, sub in rows:
        ev = sub.evaluation
        final, ai, judge_avg, judge_count, awaiting = round_score(ev, sub.judge_scores, judge_weight)
        if final is None:
            continue  # not scored yet
        # The AI verdict stands while the score is the AI score; otherwise derive it.
        verdict = ev.verdict if ev and final == ai and not judge_count else verdict_for_score(final)
        entries.append(
            LeaderboardEntry(
                team_id=team.id,
                team_name=team.name,
                problem_statement_id=ps.id,
                problem_statement_title=ps.title,
                submission_id=sub.id,
                type=sub.type,
                total_score=final,
                percentage=round(final / 10.0, 2),
                verdict=verdict,
                needs_review=bool(ev.needs_review) if ev else False,
                round_number=round_number,
                ai_score=ai,
                judge_score=judge_avg,
                judge_count=judge_count,
                awaiting_judges=awaiting,
            )
        )
    entries.sort(key=lambda e: e.total_score, reverse=True)
    return entries


def _game_leaderboard(db: Session, hackathon_id: int, round_number: int, row) -> List[LeaderboardEntry]:
    """A game round: one entry per team that has played, scored 0-1000 from game percents."""
    hackathon = db.get(Hackathon, hackathon_id)
    entries = []
    for t in game_round_scores(db, hackathon, round_number, row):
        played = t["members_played"]
        if not played:
            continue
        total = round(t["score"] * 10)
        entries.append(LeaderboardEntry(
            team_id=t["team_id"], team_name=t["team_name"], total_score=total, percentage=round(t["score"], 2),
            verdict=verdict_for_score(total), needs_review=False, round_number=round_number, kind="game",
            members_played=played, member_count=len(t["members"]),
        ))
    return entries


def _visible_leaderboard(db: Session, hackathon_id: int, round_number: Optional[int],
                         track: Optional[int] = None) -> List[LeaderboardEntry]:
    """What teams and the public may see: only rounds whose results are published.

    Without a round, the latest published round. Unpublished rounds come back empty.
    """
    published = published_result_rounds(db, hackathon_id)
    if round_number is None:
        if not published:
            return []
        round_number = published[-1]
    if round_number not in published:
        return []
    return _build_leaderboard(db, hackathon_id, round_number, track)


@router.get("/{hackathon_id}", response_model=List[LeaderboardEntry])
def get_leaderboard(
    hackathon_id: int,
    round: Optional[int] = Query(None, ge=1, description="Round number; defaults to the latest scored round"),
    track: Optional[int] = Query(None, description="Only this track's teams; all tracks when absent"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("view_leaderboard")),
):
    hackathon = db.query(Hackathon).filter(Hackathon.id == hackathon_id).first()
    if not hackathon:
        raise HTTPException(status_code=404, detail="Hackathon not found")
    if not can_access_hackathon(current_user, hackathon):
        raise HTTPException(status_code=403, detail="You do not have access to this hackathon")
    # Organisers, admins and judges always see the scores, published or not.
    if can_manage_hackathon(current_user, hackathon) or current_user.role == UserRole.judge:
        return _build_leaderboard(db, hackathon_id, round, track)
    return _visible_leaderboard(db, hackathon_id, round, track)


@router.get("/public/{hackathon_id}", response_model=List[LeaderboardEntry])
def get_public_leaderboard(
    hackathon_id: int,
    round: Optional[int] = Query(None, ge=1),
    track: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    viewer: Optional[User] = Depends(optional_user),
):
    hackathon = db.query(Hackathon).filter(Hackathon.id == hackathon_id).first()
    if not can_see_hackathon(viewer, hackathon):
        raise HTTPException(status_code=404, detail="Hackathon not found")
    return _visible_leaderboard(db, hackathon_id, round, track)


# ------------------------------------------------------------------ winners (organisers only)
class WinnerRules(BaseModel):
    """Organiser-only rules for picking winners (app/services/winners.py)."""

    one_per_college_tracks: List[int] = []
    pedigree_tracks: List[int] = []
    places: Optional[int] = Field(None, ge=1, le=10)


def _managed(db: Session, hackathon_id: int, user: User) -> Hackathon:
    hackathon = db.get(Hackathon, hackathon_id)
    if not hackathon:
        raise HTTPException(status_code=404, detail="Hackathon not found")
    if not can_manage_hackathon(user, hackathon):
        raise HTTPException(status_code=403, detail="Only the organisers can see this")
    return hackathon


@router.get("/{hackathon_id}/winners")
def get_winners(
    hackathon_id: int,
    round: Optional[int] = Query(None, ge=1, description="Submission round; defaults to the last one"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("view_leaderboard")),
):
    """Each track's suggested winners with the contest's winner rules applied, and who was passed over."""
    return pick_winners(db, _managed(db, hackathon_id, current_user), round)


@router.get("/{hackathon_id}/winner-rules", response_model=WinnerRules)
def get_winner_rules(hackathon_id: int, db: Session = Depends(get_db),
                     current_user: User = Depends(require_permission("view_leaderboard"))):
    return WinnerRules(**(_managed(db, hackathon_id, current_user).winner_rules or {}))


@router.put("/{hackathon_id}/winner-rules", response_model=WinnerRules)
def set_winner_rules(hackathon_id: int, payload: WinnerRules, db: Session = Depends(get_db),
                     current_user: User = Depends(require_permission("edit_hackathon"))):
    hackathon = _managed(db, hackathon_id, current_user)
    ids = {t.id for t in hackathon.tracks}
    bad = (set(payload.one_per_college_tracks) | set(payload.pedigree_tracks)) - ids
    if bad:
        raise HTTPException(status_code=400, detail=f"Not tracks of this contest: {sorted(bad)}")
    rules = payload.model_dump(exclude_none=True)
    hackathon.winner_rules = rules if (rules.get("one_per_college_tracks") or rules.get("pedigree_tracks")) else None
    db.commit()
    return WinnerRules(**(hackathon.winner_rules or {}))
