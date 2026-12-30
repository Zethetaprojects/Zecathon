"""Hackathon play with launch tokens (no separate game login).

GET  /api/games/launch/jwks.json        public keys games verify launch tokens with
POST /api/games/launch                  player: start a game for a live game round
POST /api/games/round-results           game (API key): report the score of a launch
POST /api/games/admin/games/{slug}/api-key   staff: issue a new API key for a game
POST /api/games/admin/games/{slug}/events-key   staff: new key Zeckathon uses to create rounds on the game
"""

import datetime as dt
import logging
import math
import secrets
from typing import Any, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import get_current_active_user, is_platform_admin
from app.routers.common import can_see_hackathon
from app.database import get_db
from app.models import Game, GameAttempt, GameLaunch, Hackathon, PartnerLaunch, PartnerResult, Team, TeamMember, User
from app.services import game_launch as svc
from app.services.game_events import GameEventError, ensure_event, facet_percent
from app.services import games_gate, partner_games, zetheta_export
from app.services.games import launch_client_id, parse_time
from app.services.rounds import game_status, game_window, get_round, round_name
from app.services.tracks import all_round_slugs, takes_part, team_slugs

router = APIRouter()
log = logging.getLogger(__name__)


@router.get("/launch/jwks.json")
def launch_jwks(response: Response, db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "public, max-age=3600"
    return svc.jwks(db)


class LaunchIn(BaseModel):
    hackathon_id: int
    round: int = Field(ge=1)
    game: str = Field(min_length=1, max_length=100)


@router.post("/launch")
def launch_game(payload: LaunchIn, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    hackathon = db.get(Hackathon, payload.hackathon_id)
    if not can_see_hackathon(user, hackathon):
        raise HTTPException(status_code=404, detail="Hackathon not found")
    row = get_round(db, hackathon.id, payload.round)
    if not row or not row.is_game or payload.game not in all_round_slugs(row):
        raise HTTPException(status_code=404, detail="That game is not part of this round")
    label = round_name(row.number, row)
    if not games_gate.may_play(user, hackathon.id):
        opens = games_gate.opens_at() + dt.timedelta(hours=5, minutes=30)
        raise HTTPException(status_code=403, detail=f"Games open on {opens.day} {opens:%B %Y}")
    status = game_status(hackathon, row.number, row)
    if status == "upcoming":
        raise HTTPException(status_code=403, detail=f"{label} has not opened yet")
    if status == "closed":
        raise HTTPException(status_code=403, detail=f"{label} has closed")
    game = db.query(Game).filter(Game.slug == payload.game).first()
    if not game or not game.is_active or not game.launch_url:
        raise HTTPException(status_code=409, detail="This game can't be launched from Zeckathon yet")
    team = (
        db.query(Team).join(TeamMember, TeamMember.team_id == Team.id)
        .filter(Team.hackathon_id == hackathon.id, TeamMember.user_id == user.id).first()
    )
    if not team:
        raise HTTPException(status_code=403, detail="Join a team in this hackathon to play")
    if not takes_part(row.number, row, team):
        raise HTTPException(status_code=403, detail=f"Your team is not in {label}")
    if payload.game not in team_slugs(row, team.track_id):
        raise HTTPException(status_code=403, detail=(
            "Pick your team's track first: this game belongs to a track" if team.track_id is None
            else "This game belongs to another track"))
    if (row.attempt_rule or "best") == "first":
        played = db.query(GameAttempt.id).filter(
            GameAttempt.user_id == user.id, GameAttempt.hackathon_id == hackathon.id,
            GameAttempt.round_number == row.number, GameAttempt.client_id == launch_client_id(game),
            GameAttempt.voided.is_(False),
        ).first()
        if played:
            raise HTTPException(status_code=409, detail=f"Only your first attempt counts in {label}, and you have already played {game.name}")
    _, end = game_window(hackathon, row.number, row)
    try:
        external = ensure_event(db, game=game, hackathon=hackathon, round_row=row, window_end=end, round_name=label)
    except GameEventError as exc:
        log.warning("Game launch refused, event not ready: %s", exc)
        raise HTTPException(status_code=503, detail=f"{game.name} isn't ready for {label} yet. Try again in a few minutes.")
    url, launch = svc.launch(db, user=user, game=game, hackathon=hackathon, round_row=row, team=team,
                             window_end=end, round_name=label, external_event_id=external)
    log.info("Game launch %s: user=%s game=%s hackathon=%s round=%s", launch.id, user.id, game.slug, hackathon.id, row.number)
    return {"url": url, "launch_id": launch.id, "expires_at": launch.expires_at.isoformat() + "Z"}


class RoundResultIn(BaseModel):
    model_config = {"extra": "forbid"}

    launchId: str = Field(min_length=1, max_length=64)
    score: float
    maxScore: float = Field(gt=0)
    completed: bool = True
    passed: Optional[bool] = None
    durationSeconds: Optional[int] = Field(None, ge=0, le=604800)
    occurredAt: Optional[str] = None
    # Your id for this result: retries with the same id are safe. Defaults to the launch id
    # (one result per launch).
    externalId: Optional[str] = Field(None, min_length=1, max_length=200)
    activity: Optional[str] = Field(None, min_length=1, max_length=200)
    data: Optional[dict[str, Any]] = None


@router.post("/round-results")
def report_round_result(payload: RoundResultIn, response: Response, background: BackgroundTasks,
                        db: Session = Depends(get_db), authorization: Optional[str] = Header(None)):
    key = authorization[7:].strip() if authorization and authorization.lower().startswith("bearer ") else None
    game = svc.game_for_api_key(db, key)
    if not game:
        raise HTTPException(status_code=401, detail="Invalid or missing API key")
    launch = db.get(GameLaunch, payload.launchId)
    if not launch:
        partner_launch = db.get(PartnerLaunch, payload.launchId)
        if partner_launch and partner_launch.game_id == game.id:
            return _partner_result(db, game, partner_launch, payload, response, background)
    if not launch or launch.game_id != game.id:
        raise HTTPException(status_code=404, detail="Unknown launch for this game")
    if not math.isfinite(payload.score) or not math.isfinite(payload.maxScore):
        raise HTTPException(status_code=400, detail="score and maxScore must be numbers")
    if payload.score > payload.maxScore:
        raise HTTPException(status_code=400, detail="score can't be more than maxScore")
    try:
        occurred = parse_time(payload.occurredAt)
    except ValueError:
        raise HTTPException(status_code=400, detail="occurredAt must be ISO 8601 with a time zone")
    now = dt.datetime.utcnow()
    if occurred > now + dt.timedelta(minutes=2):
        raise HTTPException(status_code=400, detail="occurredAt can't be in the future")
    occurred = max(occurred, launch.created_at)

    score, max_score, data = payload.score, payload.maxScore, payload.data
    pct = facet_percent(game, data) if payload.completed else None
    if pct is not None:  # the game's headline score isn't final: score from its facets
        data = {**(data or {}), "reported": {"score": payload.score, "maxScore": payload.maxScore}}
        score, max_score = pct, 100.0

    result_id = f"zk:{game.slug}:{payload.externalId or launch.id}"
    existing = db.query(GameAttempt).filter(GameAttempt.zetheta_result_id == result_id).first()
    if existing:
        if existing.launch_id != launch.id:
            raise HTTPException(status_code=409, detail="externalId already used for another launch")
        response.status_code = 200
        return {"status": "duplicate", "id": existing.id}
    attempt = GameAttempt(
        zetheta_result_id=result_id, zetheta_sub=f"zk:{launch.user_id}", client_id=launch_client_id(game),
        client_name=game.name, activity=payload.activity or game.name, score=score, max_score=max_score, data=data,
        passed=payload.passed, completed=payload.completed, duration_seconds=payload.durationSeconds,
        occurred_at=occurred, user_id=launch.user_id, launch_id=launch.id,
        hackathon_id=launch.hackathon_id, round_number=launch.round_number,
    )
    db.add(attempt)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        response.status_code = 200
        return {"status": "duplicate"}
    response.status_code = 201
    # Also keep it on the player's ZeTheta account, without making the game wait.
    background.add_task(zetheta_export.run_in_background, attempt_id=attempt.id)
    log.info("Round result: game=%s launch=%s score=%s/%s", game.slug, launch.id, score, max_score)
    return {"status": "recorded", "id": attempt.id}


def _partner_result(db: Session, game: Game, launch: PartnerLaunch, payload: RoundResultIn, response: Response,
                    background: BackgroundTasks) -> dict:
    """A score for a game the ZeTheta ATS launched: keep it (anonymous) and pass it on to the ATS."""
    if not math.isfinite(payload.score) or not math.isfinite(payload.maxScore):
        raise HTTPException(status_code=400, detail="score and maxScore must be numbers")
    if payload.score > payload.maxScore:
        raise HTTPException(status_code=400, detail="score can't be more than maxScore")
    try:
        occurred = parse_time(payload.occurredAt)
    except ValueError:
        raise HTTPException(status_code=400, detail="occurredAt must be ISO 8601 with a time zone")
    if occurred > dt.datetime.utcnow() + dt.timedelta(minutes=2):
        raise HTTPException(status_code=400, detail="occurredAt can't be in the future")
    occurred = max(occurred, launch.created_at)
    score, max_score, data = payload.score, payload.maxScore, payload.data
    pct = facet_percent(game, data) if payload.completed else None
    if pct is not None:
        data = {**(data or {}), "reported": {"score": payload.score, "maxScore": payload.maxScore}}
        score, max_score = pct, 100.0
    ext = payload.externalId or ""
    existing = db.query(PartnerResult).filter(PartnerResult.launch_id == launch.id, PartnerResult.external_id == ext).first()
    if existing:
        response.status_code = 200
        return {"status": "duplicate", "id": f"ats-{existing.id}"}
    res = PartnerResult(launch_id=launch.id, external_id=ext, score=score, max_score=max_score,
                        completed=payload.completed, passed=payload.passed, duration_seconds=payload.durationSeconds,
                        occurred_at=occurred, data={**(data or {}), "activity": payload.activity} if payload.activity else data)
    db.add(res)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        response.status_code = 200
        return {"status": "duplicate"}
    response.status_code = 201
    background.add_task(partner_games.deliver_in_background, res.id)
    log.info("Partner round result: game=%s launch=%s score=%s/%s", game.slug, launch.id, score, max_score)
    return {"status": "recorded", "id": f"ats-{res.id}"}


@router.post("/admin/games/{slug}/api-key")
def issue_api_key(slug: str, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    """Create (or replace) a game's API key. The key is shown once; only its hash is stored."""
    if not is_platform_admin(user):
        raise HTTPException(status_code=403, detail="Staff only")
    game = db.query(Game).filter(Game.slug == slug).first()
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")
    key = svc.new_api_key()
    game.api_key_hash = svc.hash_api_key(key)
    game.api_key_hint = key[-4:]
    db.commit()
    log.info("API key issued for game %s by user id=%s", slug, user.id)
    return {"api_key": key, "hint": game.api_key_hint}


@router.post("/admin/games/{slug}/events-key")
def issue_events_key(slug: str, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    """Create (or replace) the key Zeckathon sends to the game's events API. Shown once here;
    give it to the game, which stores its hash."""
    if not is_platform_admin(user):
        raise HTTPException(status_code=403, detail="Staff only")
    game = db.query(Game).filter(Game.slug == slug).first()
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")
    key = "zkp_" + secrets.token_urlsafe(32)
    game.events_key = key
    db.commit()
    log.info("Events key issued for game %s by user id=%s", slug, user.id)
    return {"events_key": key, "hint": key[-4:]}
