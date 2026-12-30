"""Whether employers on ZeTheta may see a participant and their hackathon reports.

Every participant is asked once on Zeckathon, with ZeTheta's own wording (the two employer
questions of ZeTheta's consent, same version). The answer is stored here and recorded on their
ZeTheta account through POST {issuer}/api/v1/consent/import, exactly as if given in ZeTheta's
Settings; participants who link ZeTheta later have it recorded then. Nobody is opted in without
answering.
"""
from __future__ import annotations

import datetime as dt
import logging
from typing import Optional

import httpx
from sqlalchemy.orm import Session

from app.config import settings
from app.models import User

log = logging.getLogger(__name__)

VERSION = "2026-12-08"
SHARING_KEY = "zetheta_consent_employer_data_sharing"
ATTRIBUTION_KEY = "zetheta_consent_project_attribution"
KEYS = (SHARING_KEY, ATTRIBUTION_KEY)
# Used only when ZeTheta can't be asked: word for word as on ZeTheta (web/src/lib/consent-terms.ts,
# version 2026-12-08). The live wording and version come from GET /api/v1/consent/import, so a new
# ZeTheta wording shows here as soon as ZeTheta ships it; ZeTheta refuses answers for a version it
# does not know.
QUESTIONS = [
    {"key": SHARING_KEY, "version": VERSION,
     "label": "Share my profile, scores and work with employers for internship and job opportunities."},
    {"key": ATTRIBUTION_KEY, "version": VERSION, "label": (
        "I consent to share my personal contact details and profile attributed to my submissions and reports generated, "
        "which will be shared with potential employers or other entities and persons associated with Zetheta.")},
]
_CACHE: dict = {"until": 0.0, "questions": None}
CACHE_SECONDS = 600


def enabled() -> bool:
    return bool(settings.zetheta_issuer and settings.zetheta_client_id and settings.zetheta_client_secret)


def current_questions() -> list:
    """The two questions as ZeTheta asks them today ({key, version, label}), cached for ten minutes."""
    import time

    now = time.monotonic()
    if _CACHE["questions"] and now < _CACHE["until"]:
        return _CACHE["questions"]
    if enabled():
        try:
            r = httpx.get(f"{settings.zetheta_issuer.rstrip('/')}/api/v1/consent/import", timeout=5,
                          auth=(settings.zetheta_client_id, settings.zetheta_client_secret))
            if r.status_code == 200:
                got = {q.get("key"): q for q in (r.json().get("questions") or [])}
                qs = [{"key": k, "version": str(got[k]["version"]), "label": str(got[k]["label"])}
                      for k in KEYS if got.get(k, {}).get("version") and got.get(k, {}).get("label")]
                if len(qs) == len(KEYS):
                    _CACHE.update(until=now + CACHE_SECONDS, questions=qs)
                    return qs
            log.warning("ZeTheta consent questions -> %s", r.status_code)
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
            log.warning("ZeTheta consent questions failed: %s", exc)
    # Keep the last good answer for a minute before asking again; else the built-in wording.
    if _CACHE["questions"]:
        _CACHE["until"] = now + 60
        return _CACHE["questions"]
    return QUESTIONS


def version_tag(questions: list) -> str:
    """What is stored as the user's version: one version, or key=version pairs when they differ."""
    versions = {q["version"] for q in questions}
    if len(versions) == 1:
        return versions.pop()
    return "|".join(f"{q['key']}={q['version']}" for q in questions)[:250]


def versions_by_key(tag: Optional[str]) -> dict:
    """key -> version from a stored tag (a plain version covers both questions)."""
    tag = tag or VERSION
    if "=" not in tag:
        return {k: tag for k in KEYS}
    pairs = dict(part.split("=", 1) for part in tag.split("|") if "=" in part)
    return {k: pairs.get(k, VERSION) for k in KEYS}


def push(db: Session, user: User) -> str:
    """Record the user's answer on ZeTheta: "sent", "waiting" (nothing to send yet) or "failed"."""
    if user.employer_sharing is None or not user.zetheta_sub or not enabled():
        return "waiting"
    if user.employer_sharing_synced_at and user.employer_sharing_at and user.employer_sharing_synced_at >= user.employer_sharing_at:
        return "sent"
    # One request per wording version: ZeTheta takes one version for all the answers it is sent.
    groups: dict = {}
    for key, version in versions_by_key(user.employer_sharing_version).items():
        groups.setdefault(version, {})[key] = bool(user.employer_sharing)
    for version, answers in groups.items():
        body = {"sub": user.zetheta_sub, "version": version, "answers": answers}
        if user.employer_sharing_ip:
            body["ipAddress"] = user.employer_sharing_ip[:64]
        try:
            r = httpx.post(f"{settings.zetheta_issuer.rstrip('/')}/api/v1/consent/import", json=body, timeout=20,
                           auth=(settings.zetheta_client_id, settings.zetheta_client_secret))
        except httpx.HTTPError as exc:
            log.warning("ZeTheta consent for user %s failed: %s", user.id, exc)
            return "failed"
        if r.status_code != 200:
            log.warning("ZeTheta consent for user %s -> %s %s", user.id, r.status_code, r.text[:200])
            return "failed"
    user.employer_sharing_synced_at = dt.datetime.utcnow()
    db.commit()
    return "sent"


def push_in_background(user_id: int) -> None:
    if not enabled():
        return
    from app.database import SessionLocal

    db = SessionLocal()
    try:
        user = db.get(User, user_id)
        if user:
            push(db, user)
    except Exception:  # noqa: BLE001
        log.exception("ZeTheta consent push for user %s crashed", user_id)
        db.rollback()
    finally:
        db.close()


def push_pending(db: Session, limit: int = 200) -> int:
    """Linked users whose answer is not on ZeTheta yet (e.g. given before ZeTheta had the endpoint)."""
    users = (db.query(User).filter(User.employer_sharing.isnot(None), User.zetheta_sub.isnot(None))
             .order_by(User.id).limit(limit * 5).all())
    sent = 0
    for u in users:
        if u.employer_sharing_synced_at and u.employer_sharing_at and u.employer_sharing_synced_at >= u.employer_sharing_at:
            continue
        outcome = push(db, u)
        if outcome == "failed":
            break
        sent += outcome == "sent"
        if sent >= limit:
            break
    return sent
