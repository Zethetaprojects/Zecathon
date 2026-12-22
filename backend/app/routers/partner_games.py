"""The ZeTheta ATS plays ZeTheta games through Zeckathon (see services/partner_games.py).

GET  /api/partner/ats/games       the games the ATS can launch
POST /api/partner/ats/launch      start a game for an ATS candidate (anonymous)
GET  /api/partner/ats/results     scores for the ATS's launch ids (to pick up any it missed)
All need the X-Partner-Key header.
"""

import datetime as dt
import logging
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Game, PartnerLaunch, PartnerResult
from app.services import partner_games as pg
from app.services.game_events import GameEventError
from app.services.games import parse_time

router = APIRouter()
log = logging.getLogger(__name__)


def partner(x_partner_key: Optional[str] = Header(None)) -> str:
    if not pg.enabled():
        raise HTTPException(status_code=404, detail="Not found")
    if not pg.key_ok(x_partner_key):
        raise HTTPException(status_code=401, detail="Bad partner key")
    return "ats"


@router.get("/games")
def games(db: Session = Depends(get_db), _: str = Depends(partner)):
    return [{"slug": g.slug, "name": g.name, "launch": pg.launchable(g)} for g in db.query(Game).order_by(Game.id)]


class LaunchIn(BaseModel):
    model_config = {"extra": "forbid"}
    game: str = Field(min_length=1, max_length=100)
    ref: str = Field(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    player: str = Field(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    code: str = Field(min_length=2, max_length=20, pattern=r"^[A-Za-z0-9-]+$")
    event_key: str = Field(min_length=3, max_length=80, pattern=r"^[A-Za-z0-9_-]+$")
    event_name: str = Field(min_length=1, max_length=120)
    round: int = Field(1, ge=1, le=100)
    ends_at: Optional[str] = None
    attempt_rule: str = Field("best", pattern=r"^(best|first)$")
    return_url: str = Field(min_length=8, max_length=500, pattern=r"^https?://")


@router.post("/launch")
def launch(payload: LaunchIn, db: Session = Depends(get_db), _: str = Depends(partner)):
    game = db.query(Game).filter(Game.slug == payload.game).first()
    if not game or not pg.launchable(game):
        raise HTTPException(status_code=409, detail="This game can't be launched yet")
    try:
        ends = parse_time(payload.ends_at) if payload.ends_at else None
    except ValueError:
        raise HTTPException(status_code=400, detail="ends_at must be ISO 8601")
    try:
        url, row = pg.launch(db, game=game, ref=payload.ref, player=payload.player, code=payload.code,
                             event_key=payload.event_key, event_name=payload.event_name, round_number=payload.round,
                             ends_at=ends, attempt_rule=payload.attempt_rule, return_url=payload.return_url)
    except GameEventError as exc:
        log.warning("Partner launch refused, event not ready: %s", exc)
        raise HTTPException(status_code=503, detail=f"{game.name} isn't ready yet. Try again in a few minutes.")
    log.info("Partner game launch %s: game=%s ref=%s", row.id, game.slug, payload.ref)
    return {"url": url, "launch_id": row.id, "expires_at": row.expires_at.isoformat() + "Z"}


@router.get("/results")
def results(refs: list[str] = Query(default=[], max_length=200), db: Session = Depends(get_db), _: str = Depends(partner)):
    if not refs:
        return []
    out = []
    rows = (db.query(PartnerResult, PartnerLaunch, Game)
            .join(PartnerLaunch, PartnerLaunch.id == PartnerResult.launch_id)
            .join(Game, Game.id == PartnerLaunch.game_id)
            .filter(PartnerLaunch.ref.in_(refs)).all())
    for res, launch, game in rows:
        out.append(pg.result_out(res, launch, game))
        if not res.delivered_at:
            res.delivered_at = dt.datetime.utcnow()
    db.commit()
    return out
