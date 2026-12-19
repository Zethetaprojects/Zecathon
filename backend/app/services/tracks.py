"""Tracks: which rounds, games and problem statements a team gets (docs/tracks.md).

A hackathon without tracks behaves exactly as before: every helper here then reduces to the
old rules (round 1 for everyone, later rounds for the shortlist, the round's games for all).
"""
import datetime as dt
from typing import List, Optional

from sqlalchemy.orm import Session

from app.models import GameLaunch, HackathonRound, ProblemStatement, Submission, Team


def round_track_ids(row: Optional[HackathonRound]) -> Optional[List[int]]:
    """The tracks a round is for, or None when it is for every team."""
    ids = (row.track_ids or []) if row else []
    return [int(i) for i in ids] or None


def round_for_team(row: Optional[HackathonRound], team: Team) -> bool:
    """Whether a round applies to a team's track (rounds for every team apply to all)."""
    ids = round_track_ids(row)
    return ids is None or (team.track_id is not None and team.track_id in ids)


def open_to_everyone(row: Optional[HackathonRound]) -> bool:
    return bool(row and row.open_to == "everyone")


def takes_part(number: int, row: Optional[HackathonRound], team: Team) -> bool:
    """Whether a team is in a round: round 1 and "everyone" rounds take every team (of the
    round's tracks), other later rounds only the shortlist. Publishing is checked by callers."""
    if not round_for_team(row, team):
        return False
    if number == 1 or open_to_everyone(row):
        return True
    return bool(row and any(s.team_id == team.id for s in row.shortlist))


def track_games(row: Optional[HackathonRound]) -> dict:
    """{track id: [slugs]} of a game round's extra per-track games."""
    out = {}
    for key, slugs in ((row.track_games or {}) if row else {}).items():
        try:
            out[int(key)] = [s for s in (slugs or []) if s]
        except (TypeError, ValueError):
            continue
    return {k: v for k, v in out.items() if v}


def all_round_slugs(row: Optional[HackathonRound]) -> List[str]:
    """Every game a round uses: its common games, then each track's games."""
    out = list((row.game_slugs or []) if row else [])
    for slugs in track_games(row).values():
        out += [s for s in slugs if s not in out]
    return out


def team_slugs(row: Optional[HackathonRound], track_id: Optional[int]) -> List[str]:
    """The games a team plays in a round: the common games plus its track's games."""
    common = list((row.game_slugs or []) if row else [])
    extra = track_games(row).get(track_id, []) if track_id is not None else []
    return common + [s for s in extra if s not in common]


def team_slots(row: Optional[HackathonRound], track_id: Optional[int]) -> int:
    """How many games a team's round score is averaged over. A team without a track in a
    round with track games still has a track-game slot, scored 0 until it picks."""
    slugs = team_slugs(row, track_id)
    if track_id is None and track_games(row):
        return len(slugs) + max(len(v) for v in track_games(row).values())
    return len(slugs)


def is_track_game(row: Optional[HackathonRound], track_id: Optional[int], slug: str) -> bool:
    return track_id is not None and slug in track_games(row).get(track_id, []) and slug not in (row.game_slugs or [])


def lock_reason(db: Session, team: Team) -> Optional[str]:
    """Why a team can no longer change its own track (None = it still can)."""
    hackathon = team.hackathon
    if hackathon.track_deadline and dt.datetime.utcnow() > hackathon.track_deadline:
        return "The deadline for picking a track has passed"
    if team.track_id is None:
        return None
    rounds = db.query(HackathonRound).filter(HackathonRound.hackathon_id == team.hackathon_id).all()
    played = {(slug, n) for (slug, n) in db.query(GameLaunch.game_id, GameLaunch.round_number)
              .filter(GameLaunch.team_id == team.id)}
    if played:
        from app.models import Game

        slugs = {g.id: g.slug for g in db.query(Game).all()}
        for row in rounds:
            for game_id, n in played:
                if n == row.number and is_track_game(row, team.track_id, slugs.get(game_id, "")):
                    return "Your team has already played its track game"
    submitted = (db.query(Submission.id).join(ProblemStatement, Submission.problem_statement_id == ProblemStatement.id)
                 .filter(Submission.team_id == team.id, ProblemStatement.track_id.isnot(None)).first())
    if submitted:
        return "Your team has already submitted on one of its track's problem statements"
    return None


def statement_visible(statement: ProblemStatement, team: Optional[Team], round_open) -> bool:
    """Whether a participant (in `team`, or in no team) may see a statement.

    round_open(number) says whether a round has opened. Track statements need the team's
    track; round statements need their round to be open."""
    if statement.track_id is not None and (team is None or team.track_id != statement.track_id):
        return False
    if statement.round_number is not None and not round_open(statement.round_number):
        return False
    return True


def round_open_check(db: Session, hackathon):
    """round_open(number) for statement_visible: whether a round has opened for participants."""
    from app.services.rounds import game_status

    rows = {r.number: r for r in db.query(HackathonRound).filter(HackathonRound.hackathon_id == hackathon.id)}
    cache: dict = {}

    def round_open(number: int) -> bool:
        if number not in cache:
            if number != 1 and number not in rows:
                cache[number] = False
            else:
                cache[number] = game_status(hackathon, number, rows.get(number)) != "upcoming"
        return cache[number]

    return round_open


def user_team(db: Session, hackathon_id: int, user_id: int) -> Optional[Team]:
    from app.models import TeamMember

    return (db.query(Team).join(TeamMember, TeamMember.team_id == Team.id)
            .filter(Team.hackathon_id == hackathon_id, TeamMember.user_id == user_id).first())


def visible_statements(db: Session, hackathon, statements, team: Optional[Team]) -> list:
    """The statements a participant (or the public, team=None) may see right now."""
    if not any(s.track_id is not None or s.round_number is not None for s in statements):
        return list(statements)
    round_open = round_open_check(db, hackathon)
    return [s for s in statements if statement_visible(s, team, round_open)]


def statement_placement(db: Session, hackathon_id: int, track_id, round_number) -> tuple:
    """Check a statement's track and round from a form ("" or None = none); (track_id, round_number)."""
    from fastapi import HTTPException

    from app.models import Track

    def number(value, label):
        if value in (None, "", "null"):
            return None
        try:
            return int(value)
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail=f"Invalid {label}")

    track_id, round_number = number(track_id, "track"), number(round_number, "round")
    if track_id is not None and not db.query(Track.id).filter(Track.id == track_id, Track.hackathon_id == hackathon_id).first():
        raise HTTPException(status_code=400, detail="That track is not in this hackathon")
    if round_number is not None and not 1 <= round_number <= 10:
        raise HTTPException(status_code=400, detail="Round must be between 1 and 10")
    return track_id, round_number
