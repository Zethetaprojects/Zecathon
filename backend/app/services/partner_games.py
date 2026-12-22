"""ZeTheta games played from a partner site (the ZeTheta ATS) through Zeckathon.

The games already trust Zeckathon's launch tokens and report scores to Zeckathon. So the ATS
asks Zeckathon to launch a game for one of its candidates: Zeckathon signs the usual launch
token, but with the ATS's anonymous player id and code (no name, no email), and sends the
candidate back to the ATS afterwards. When the game reports the score, Zeckathon keeps only
the anonymous score until the ATS has received it (signed POST to ats_results_url).
"""

import datetime as dt
import hashlib
import hmac
import json
import logging
import time
import uuid

import httpx
from jose import jwt
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Game, PartnerEvent, PartnerLaunch, PartnerResult
from app.services import game_launch as svc
from app.services.game_events import GameEventError, _call, _ends_at, _iso

log = logging.getLogger(__name__)
MAX_DELIVERY_ATTEMPTS = 8


def enabled() -> bool:
    return bool(settings.ats_partner_key)


def key_ok(given: str | None) -> bool:
    return enabled() and bool(given) and hmac.compare_digest(given.encode(), settings.ats_partner_key.encode())


def launchable(game: Game) -> bool:
    # Partner rounds are new to the game, so it must be able to create them (events API).
    # Games without one only know rounds set up by hand on their side.
    return bool(game.is_active and game.launch_url and game.events_url and game.events_key)


def ensure_event(db: Session, *, game: Game, event_key: str, name: str, ends_at: dt.datetime | None,
                 attempt_rule: str) -> str | None:
    """The game's event id for a partner round (created on first launch), or None if the game has no events API."""
    if not game.events_url:
        return None
    if not game.events_key:
        raise GameEventError(f"{game.name} has no events key yet")
    ends = _ends_at(ends_at)
    base = game.events_url.rstrip("/")
    row = db.query(PartnerEvent).filter(PartnerEvent.game_id == game.id, PartnerEvent.event_key == event_key).first()
    if row:
        if row.name != name or row.ends_at != ends:
            _call(game, "PATCH", f"{base}/{row.external_id}", {"name": name, "endsAt": _iso(ends)})
            row.name, row.ends_at = name, ends
            db.commit()
        return row.external_id
    body = {"externalRoundId": event_key, "name": name, "endsAt": _iso(ends), "attemptRule": "best"}
    if attempt_rule == "first":
        body["config"] = {"maxAttemptsPerPlayer": 1}
    data = _call(game, "POST", base, body)
    external = data.get("eventId")
    if external is None and isinstance(data.get("data"), dict):
        external = data["data"].get("eventId")
    if not isinstance(external, str) or not external:
        raise GameEventError(f"{game.name} didn't return an event id")
    db.add(PartnerEvent(game_id=game.id, event_key=event_key, external_id=external, name=name, ends_at=ends))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
    log.info("Partner game event %s created for %s (%s)", external, game.slug, event_key)
    return external


def _team_id(player: str) -> int:
    # Games expect a numeric team id; each candidate plays alone, so derive a stable one from the player.
    return 2_000_000_000 + int(hashlib.sha256(player.encode()).hexdigest()[:7], 16) % 100_000_000


def launch(db: Session, *, game: Game, ref: str, player: str, code: str, event_key: str, event_name: str,
           round_number: int, ends_at: dt.datetime | None, attempt_rule: str, return_url: str) -> tuple[str, PartnerLaunch]:
    external = ensure_event(db, game=game, event_key=event_key, name=event_name, ends_at=ends_at,
                            attempt_rule=attempt_rule)
    now = dt.datetime.utcnow()
    row = PartnerLaunch(id=uuid.uuid4().hex, partner="ats", game_id=game.id, ref=ref, player=player,
                        event_key=event_key, created_at=now, expires_at=now + svc.TOKEN_TTL)
    db.add(row)
    db.commit()
    kid, private_pem, _ = svc._key(db)
    ts = int(now.replace(tzinfo=dt.timezone.utc).timestamp())
    claims = {
        "iss": svc.issuer(), "aud": game.slug, "sub": f"ats:{player}", "jti": row.id,
        "iat": ts, "nbf": ts, "exp": int(row.expires_at.replace(tzinfo=dt.timezone.utc).timestamp()),
        "name": f"Candidate {code}", "preferred_username": code.lower(), "role": "participant",
        "event": {
            "id": external or event_key, "external_round_id": event_key, "name": event_name,
            "round": round_number,
            # Games refuse a launch without a closing time; a round with no deadline gets the same one as its event.
            "ends_at": _iso(_ends_at(ends_at)),
            "attempt_rule": attempt_rule,
        },
        "team": {"id": _team_id(player), "name": f"Candidate {code}"},
        "launch_id": row.id, "results_url": svc.results_url(), "return_url": return_url,
    }
    token = jwt.encode(claims, private_pem, algorithm=svc.ALGORITHM, headers={"kid": kid})
    from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse
    parts = urlparse(game.launch_url)
    query = [(k, v) for k, v in parse_qsl(parts.query) if k != "token"] + [("token", token)]
    return urlunparse(parts._replace(query=urlencode(query))), row


def result_out(res: PartnerResult, launch: PartnerLaunch, game: Game) -> dict:
    return {
        "ref": launch.ref, "game": game.slug, "externalId": res.external_id or launch.id,
        "score": res.score, "maxScore": res.max_score, "completed": res.completed, "passed": res.passed,
        "durationSeconds": res.duration_seconds,
        "occurredAt": res.occurred_at.replace(tzinfo=dt.timezone.utc).isoformat().replace("+00:00", "Z"),
        "data": res.data or {},
    }


def sign(body: bytes, ts: str) -> str:
    return "sha256=" + hmac.new(settings.ats_webhook_secret.encode(), ts.encode() + b"." + body, hashlib.sha256).hexdigest()


def deliver(db: Session, result_id: int) -> bool:
    """Send one stored score to the ATS. True once the ATS has it."""
    res = db.get(PartnerResult, result_id)
    if not res or res.delivered_at:
        return True
    if not (settings.ats_results_url and settings.ats_webhook_secret):
        return False
    launch = db.get(PartnerLaunch, res.launch_id)
    game = db.get(Game, launch.game_id)
    body = json.dumps(result_out(res, launch, game)).encode()
    ts = str(int(time.time()))
    res.attempts = (res.attempts or 0) + 1
    try:
        r = httpx.post(settings.ats_results_url, content=body, timeout=10.0, headers={
            "Content-Type": "application/json", "User-Agent": "Zeckathon/1.0 (+https://zeckathon.com)", "X-Zeckathon-Timestamp": ts, "X-Zeckathon-Signature": sign(body, ts)})
        ok = r.status_code in (200, 201)
        if not ok:
            log.warning("ATS refused result %s: %s %s", res.id, r.status_code, r.text[:200])
    except httpx.HTTPError as exc:
        log.warning("ATS unreachable for result %s: %s", res.id, exc)
        ok = False
    if ok:
        res.delivered_at = dt.datetime.utcnow()
    db.commit()
    return ok


def deliver_in_background(result_id: int) -> None:
    """Try a few times with growing pauses; the ATS can also fetch missed scores itself."""
    from app.database import SessionLocal
    for wait in (0, 5, 30, 120):
        time.sleep(wait)
        db = SessionLocal()
        try:
            if deliver(db, result_id):
                return
            res = db.get(PartnerResult, result_id)
            if res and res.attempts >= MAX_DELIVERY_ATTEMPTS:
                return
        finally:
            db.close()
