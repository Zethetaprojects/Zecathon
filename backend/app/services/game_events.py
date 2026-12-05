"""Rounds created on a game's side before players launch into them.

Some games (Escape Theta) keep their own event per hackathon round: Zeckathon creates it with
POST <game.events_url> (idempotent on externalRoundId), stores the game's event id, and puts
that id in the launch token's event.id. If the round's name or closing time changes, the next
launch PATCHes the event. Games without events_url use Zeckathon's own id (zk-h<id>-r<n>).
"""

import datetime as dt
import logging

import httpx
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Game, GameEvent, Hackathon, HackathonRound
from app.services.game_launch import event_id

log = logging.getLogger(__name__)
TIMEOUT = 10.0


class GameEventError(Exception):
    """The game's event API refused or couldn't be reached."""


def _iso(value: dt.datetime) -> str:
    return value.replace(tzinfo=dt.timezone.utc, microsecond=0).isoformat().replace("+00:00", "Z")


def _ends_at(window_end: dt.datetime | None) -> dt.datetime:
    # The game requires a closing time; a round without one stays open for a year.
    return (window_end or dt.datetime.utcnow() + dt.timedelta(days=365)).replace(microsecond=0)


def _call(game: Game, method: str, url: str, body: dict) -> dict:
    try:
        r = httpx.request(method, url, json=body, timeout=TIMEOUT,
                          headers={"Authorization": f"Bearer {game.events_key}"})
    except httpx.HTTPError as exc:
        log.warning("Game events %s %s failed: %s", method, url, exc)
        raise GameEventError(f"{game.name} can't be reached") from exc
    if r.status_code not in (200, 201):
        log.warning("Game events %s %s -> %s %s", method, url, r.status_code, r.text[:300])
        raise GameEventError(f"{game.name} refused the round ({r.status_code})")
    try:
        return r.json()
    except ValueError as exc:
        raise GameEventError(f"{game.name} sent an unreadable answer") from exc


def ensure_event(db: Session, *, game: Game, hackathon: Hackathon, round_row: HackathonRound,
                 window_end: dt.datetime | None, round_name: str) -> str | None:
    """The game's event id for this round (creating or updating the event), or None when the
    game doesn't use events."""
    if not game.events_url:
        return None
    if not game.events_key:
        raise GameEventError(f"{game.name} has no events key yet")
    name = f"{hackathon.name} · {round_name}"
    ends_at = _ends_at(window_end)
    base = game.events_url.rstrip("/")
    row = db.query(GameEvent).filter(GameEvent.game_id == game.id, GameEvent.hackathon_id == hackathon.id,
                                     GameEvent.round_number == round_row.number).first()
    if row:
        if row.name != name or row.ends_at != ends_at:
            _call(game, "PATCH", f"{base}/{row.external_id}", {"name": name, "endsAt": _iso(ends_at)})
            row.name, row.ends_at = name, ends_at
            db.commit()
        return row.external_id

    rule = round_row.attempt_rule or "best"
    body = {
        "externalRoundId": event_id(hackathon.id, round_row.number),
        "name": name,
        "endsAt": _iso(ends_at),
        # The game knows best/last/unlimited; "first" is enforced by Zeckathon (no relaunch).
        "attemptRule": "best",
    }
    if rule == "first":
        body["config"] = {"maxAttemptsPerPlayer": 1}
    data = _call(game, "POST", base, body)
    external = data.get("eventId")
    if external is None and isinstance(data.get("data"), dict):  # some games wrap it: {"success":…, "data":{"eventId":…}}
        external = data["data"].get("eventId")
    if not isinstance(external, str) or not external:
        raise GameEventError(f"{game.name} didn't return an event id")
    db.add(GameEvent(game_id=game.id, hackathon_id=hackathon.id, round_number=round_row.number,
                     external_id=external, name=name, ends_at=ends_at, attempt_rule=rule))
    try:
        db.commit()
    except IntegrityError:  # another launch created it at the same moment (same id: creation is idempotent)
        db.rollback()
    log.info("Game event %s created for %s hackathon=%s round=%s", external, game.slug, hackathon.id, round_row.number)
    return external


def facet_percent(game: Game, data: dict | None) -> float | None:
    """Mean of the game's chosen ratio facets as a percent, or None if none were sent."""
    names = game.score_facets or []
    facets = data.get("facets") if isinstance(data, dict) else None
    if not names or not isinstance(facets, dict):
        return None
    values = []
    for n in names:
        f = facets.get(n)
        if isinstance(f, dict) and f.get("scale") == "ratio" and isinstance(f.get("score"), (int, float)) \
                and not isinstance(f.get("score"), bool) and 0 <= f["score"] <= 1:
            values.append(float(f["score"]))
    if not values:
        return None
    return round(sum(values) / len(values) * 100, 2)
