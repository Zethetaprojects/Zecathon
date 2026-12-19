"""Rounds: round 1 is the hackathon itself; rounds 2+ are for shortlisted teams."""
from typing import Iterable, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.models import Evaluation, HackathonRound, JudgeScore


def round_name(number: int, row: Optional[HackathonRound]) -> str:
    return (row.name if row and row.name else None) or f"Round {number}"


def get_round(db: Session, hackathon_id: int, number: int) -> Optional[HackathonRound]:
    return (
        db.query(HackathonRound)
        .filter(HackathonRound.hackathon_id == hackathon_id, HackathonRound.number == number)
        .first()
    )


def last_round_number(db: Session, hackathon_id: int) -> int:
    numbers = [n for (n,) in db.query(HackathonRound.number).filter(HackathonRound.hackathon_id == hackathon_id)]
    return max([1, *numbers])


def results_published(round_row: Optional[HackathonRound]) -> bool:
    """Whether everyone may see this round's scores and rankings (off until the organiser publishes)."""
    return bool(round_row and round_row.results_published)


def published_result_rounds(db: Session, hackathon_id: int) -> List[int]:
    return sorted(
        n
        for (n,) in db.query(HackathonRound.number).filter(
            HackathonRound.hackathon_id == hackathon_id, HackathonRound.results_published.is_(True)
        )
    )


def is_shortlisted(round_row: Optional[HackathonRound], team_id: int) -> bool:
    return bool(round_row and any(s.team_id == team_id for s in round_row.shortlist))


def round_score(
    evaluation: Optional[Evaluation], judge_scores: Iterable[JudgeScore], judge_weight: int
) -> Tuple[Optional[int], Optional[int], Optional[float], int, bool]:
    """Combine the AI score and the judges' marks for one submission.

    Returns (final, ai, judge_average, judge_count, awaiting_judges). The final
    score blends the two by the round's judge weight; when only one part exists
    it is used alone, and awaiting_judges is set while judges are expected but
    have not marked yet.
    """
    scores: List[int] = [j.score for j in judge_scores]
    ai = evaluation.total_score if evaluation else None
    judge_avg = round(sum(scores) / len(scores), 1) if scores else None
    weight = max(0, min(100, judge_weight or 0))

    if ai is not None and judge_avg is not None:
        final = round(ai * (100 - weight) / 100 + judge_avg * weight / 100) if weight else ai
    elif judge_avg is not None:
        final = round(judge_avg)
    else:
        final = ai
    awaiting = weight > 0 and judge_avg is None
    return final, ai, judge_avg, len(scores), awaiting


# ---------------------------------------------------------------- game rounds

def is_game_round(round_row: Optional[HackathonRound]) -> bool:
    return bool(round_row and round_row.is_game)


def game_window(hackathon, number: int, round_row: Optional[HackathonRound]):
    """(start, end) of the attempts that count in a game round, naive UTC; None = open.

    Starts at the round's own opening time, else the hackathon's start (round 1) or the
    moment the round was published (later rounds). Ends at the round's deadline (the
    hackathon's submission deadline for round 1).
    """
    start = round_row.opens_at if round_row else None
    if start is None:
        start = hackathon.start_date if number == 1 else (round_row.published_at if round_row else None)
    if number == 1:
        # Round 1 may close its games earlier/later than the hackathon's submission deadline.
        end = (round_row.submission_deadline if round_row and round_row.submission_deadline else None) or hackathon.submission_deadline
    else:
        end = round_row.submission_deadline if round_row else None
    return start, end


def game_status(hackathon, number: int, round_row: Optional[HackathonRound], now=None) -> str:
    """upcoming / live / closed for a game round (later rounds are upcoming until published)."""
    import datetime as dt

    now = now or dt.datetime.utcnow()
    if number > 1 and not (round_row and round_row.published):
        return "upcoming"
    start, end = game_window(hackathon, number, round_row)
    if start and now < start:
        return "upcoming"
    if end and now > end:
        return "closed"
    return "live"


def round_teams(db: Session, hackathon, number: int, round_row: Optional[HackathonRound]):
    """Teams taking part in a round: every team in round 1 (and in rounds open to everyone),
    the shortlist in other later rounds; only teams of the round's tracks when it has some."""
    from sqlalchemy.orm import selectinload

    from app.models import Team, TeamMember
    from app.services.tracks import open_to_everyone, round_track_ids

    query = db.query(Team).filter(Team.hackathon_id == hackathon.id).options(
        selectinload(Team.members).selectinload(TeamMember.user)
    )
    if number > 1 and not open_to_everyone(round_row):
        ids = [s.team_id for s in round_row.shortlist] if round_row else []
        if not ids:
            return []
        query = query.filter(Team.id.in_(ids))
    tracks = round_track_ids(round_row)
    if tracks is not None:
        query = query.filter(Team.track_id.in_(tracks))
    return query.all()


def game_round_scores(db: Session, hackathon, number: int, round_row: HackathonRound) -> List[dict]:
    """Per-team game scores (percent 0-100, with member breakdown) for a game round."""
    from app.models import Game
    from app.services import games as games_svc

    from app.services.tracks import all_round_slugs, team_slots, team_slugs

    known = {slug for (slug,) in db.query(Game.slug)}
    slugs = [s for s in all_round_slugs(round_row) if s in known]
    if not slugs:
        return []
    start, end = game_window(hackathon, number, round_row)
    teams = round_teams(db, hackathon, number, round_row)
    # Games played from Zeckathon's Play button count only through their launches: the same
    # game played on its own (practice, reported via ZeTheta) never counts in a competition.
    launch_only = {cid for (cid,) in db.query(Game.zetheta_client_id).filter(
        Game.slug.in_(slugs), Game.launch_url.isnot(None), Game.zetheta_client_id.isnot(None))}

    def include(a) -> bool:
        if a.hackathon_id is not None:
            # Launched from Zeckathon: counts only in its own round. Launching is only possible
            # while the round is live, so a game finished just after the deadline still counts.
            return a.hackathon_id == hackathon.id and a.round_number == number
        if a.client_id in launch_only:
            return False
        # Forwarded by ZeTheta: counts when it happened inside the round's window.
        return (start is None or a.occurred_at >= start) and (end is None or a.occurred_at <= end)

    def slugs_for(team):
        return [s for s in team_slugs(round_row, team.track_id) if s in known], team_slots(round_row, team.track_id)

    return games_svc.team_scores(db, teams, slugs, rule=round_row.attempt_rule or "best", include=include,
                                 slugs_for=slugs_for)
