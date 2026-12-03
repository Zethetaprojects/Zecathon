"""Copy hackathon game results to the player's ZeTheta account.

Results of games launched from a Zeckathon game round reach Zeckathon only. ZeTheta is
the main site where every player's game history lives, so each such result is sent to
ZeTheta's POST /api/v1/results/import (server to server, Zeckathon's client credentials,
results:import scope). Players are matched only by their linked ZeTheta id (sub), never
by email: Zeckathon doesn't verify emails. Results of players who haven't linked ZeTheta
wait and are sent when they link it; failed sends are retried on later results.
"""

import datetime as dt
import json
import logging

import httpx
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Game, GameAttempt, GameLaunch, Hackathon, Team, User

log = logging.getLogger(__name__)
TIMEOUT = 10.0
DATA_MAX_BYTES = 10_000
RETRY_AFTER = dt.timedelta(minutes=2)  # leave fresh results to the send that follows them


def enabled() -> bool:
    return bool(settings.zetheta_issuer and settings.zetheta_client_id and settings.zetheta_client_secret)


def _iso(value: dt.datetime) -> str:
    return value.replace(tzinfo=dt.timezone.utc).isoformat().replace("+00:00", "Z")


def _body(db: Session, attempt: GameAttempt, user: User) -> dict:
    game = db.query(Game).filter(Game.slug == attempt.client_id.split(":", 1)[1]).first()
    hackathon = db.get(Hackathon, attempt.hackathon_id) if attempt.hackathon_id else None
    launch = db.get(GameLaunch, attempt.launch_id) if attempt.launch_id else None
    team = db.get(Team, launch.team_id) if launch and launch.team_id else None
    where = f"{hackathon.name} · Round {attempt.round_number}" if hackathon else "Zeckathon"
    name = game.name if game else (attempt.client_name or "Game")
    # data.competition marks a competition attempt on ZeTheta (practice results have none).
    competition = {
        "platform": "zeckathon",
        "hackathonId": attempt.hackathon_id,
        "name": hackathon.name if hackathon else None,
        "round": attempt.round_number,
        "team": {"id": team.id, "name": team.name} if team else None,
    }
    data = {"source": "zeckathon", "competition": competition,
            **{k: v for k, v in (attempt.data or {}).items() if k not in ("source", "competition")}}
    if len(json.dumps(data)) > DATA_MAX_BYTES:  # ZeTheta keeps at most 10 KB per result
        data = {"source": "zeckathon", "competition": competition}
    result = {
        "activity": f"{name} — {where}"[:100],
        "completed": bool(attempt.completed),
        "occurredAt": _iso(attempt.occurred_at),
        "externalId": attempt.zetheta_result_id,
        "data": data,
    }
    if attempt.score is not None and attempt.max_score:
        result["score"], result["maxScore"] = attempt.score, attempt.max_score
    if attempt.passed is not None:
        result["passed"] = attempt.passed
    if attempt.duration_seconds is not None:
        result["durationSeconds"] = attempt.duration_seconds
    body = {"sub": user.zetheta_sub, "result": result}
    if game and game.zetheta_client_id:
        body["game"] = game.zetheta_client_id
    return body


def export_attempt(db: Session, attempt: GameAttempt) -> str:
    """Send one launched result to ZeTheta: "sent" (ZeTheta has it), "waiting" (player not
    linked), "refused" (ZeTheta said no to this one) or "down" (try again later)."""
    if attempt.zetheta_exported_at:
        return "sent"
    if not attempt.launch_id or not attempt.user_id or not enabled():
        return "waiting"
    user = db.get(User, attempt.user_id)
    if not user or not user.zetheta_sub:
        return "waiting"  # sent when the player links ZeTheta
    url = f"{settings.zetheta_issuer.rstrip('/')}/api/v1/results/import"
    try:
        r = httpx.post(url, json=_body(db, attempt, user), timeout=TIMEOUT,
                       auth=(settings.zetheta_client_id, settings.zetheta_client_secret))
    except httpx.HTTPError as exc:
        log.warning("ZeTheta export of result %s failed: %s", attempt.id, exc)
        return "down"
    if r.status_code in (200, 201):
        attempt.zetheta_exported_at = dt.datetime.utcnow()
        db.commit()
        return "sent"
    log.warning("ZeTheta export of result %s -> %s %s", attempt.id, r.status_code, r.text[:300])
    # 404 unknown player / 400 / 409 concern this result only; anything else is ZeTheta-wide.
    return "refused" if r.status_code in (400, 404, 409) else "down"


def export_pending(db: Session, *, user_id: int | None = None, limit: int = 20) -> int:
    """Send launched results ZeTheta doesn't have yet (one player's, or anyone's linked)."""
    if not enabled():
        return 0
    q = (db.query(GameAttempt).join(User, User.id == GameAttempt.user_id)
         .filter(GameAttempt.launch_id.isnot(None), GameAttempt.zetheta_exported_at.is_(None),
                 User.zetheta_sub.isnot(None)))
    if user_id is not None:
        q = q.filter(GameAttempt.user_id == user_id)
    else:
        q = q.filter(GameAttempt.received_at < dt.datetime.utcnow() - RETRY_AFTER)
    sent = 0
    for attempt in q.order_by(GameAttempt.id).limit(limit).all():
        outcome = export_attempt(db, attempt)
        if outcome == "down":
            break  # try again later
        sent += outcome == "sent"
    return sent


def run_in_background(attempt_id: int | None = None, user_id: int | None = None) -> None:
    """For FastAPI BackgroundTasks: its own session, never raises."""
    if not enabled():
        return
    from app.database import SessionLocal

    db = SessionLocal()
    try:
        if attempt_id is not None:
            attempt = db.get(GameAttempt, attempt_id)
            if attempt:
                export_attempt(db, attempt)
            export_pending(db)
        if user_id is not None:
            export_pending(db, user_id=user_id, limit=200)
    except Exception:  # noqa: BLE001 - a background copy must never break anything
        log.exception("ZeTheta export failed")
        db.rollback()
    finally:
        db.close()
