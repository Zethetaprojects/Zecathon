"""ZIOS partner API, assessment mode (AI video interviews). Server only: the key never
reaches a browser. The contract is the ZIOS handover "assessment" (docs 01-07):

  ZIOS_API               e.g. https://interview-api.zetheta.online
  ZIOS_KEY               zios_test_... or zios_live_...; scopes assessments:read/write,
                         interviews:read/write, kits:read, evaluations:write, media:read,
                         credits:read
  ZIOS_WEBHOOK_SECRET    the key's webhook secret (signs callback_url deliveries)
  ZIOS_ENDPOINT_SECRET   optional: a company endpoint's signing secret
"""
import hashlib
import hmac
import logging
import time
from typing import Any, Optional

import httpx

from app.config import settings

log = logging.getLogger(__name__)
TIMEOUT = 30.0
SIGNATURE_TOLERANCE = 300  # seconds


class ZiosError(Exception):
    """ZIOS refused the call or couldn't be reached. `code` is ZIOS's error code."""

    def __init__(self, status: int, code: str, message: str, body: Optional[dict] = None):
        super().__init__(message)
        self.status, self.code, self.message, self.body = status, code, message, body or {}


def configured() -> bool:
    return bool(settings.zios_api.strip() and settings.zios_key.strip())


def test_mode() -> bool:
    return settings.zios_key.strip().startswith("zios_test_")


def _friendly(status: int, code: str, message: str, body: dict) -> str:
    """Plain words for the errors an organiser can act on; ZIOS's own message otherwise."""
    if code == "INSUFFICIENT_CREDITS":
        return f"Not enough ZIOS credits: {body.get('required')} needed, {body.get('balance')} available. Nothing was charged."
    if code == "TEST_AI_QUOTA_EXCEEDED":
        return f"The ZIOS test key has used its {body.get('limit', 50)} AI operations for today. It resets at midnight UTC."
    if code in ("RATE_LIMITED",):
        return f"ZIOS is busy. Try again in {body.get('retryAfterSeconds') or 60} seconds."
    if code in ("INVALID_API_KEY", "API_KEY_EXPIRED"):
        return "The ZIOS key was refused (missing, revoked or expired). Ask an admin to update ZIOS_KEY."
    if code == "FORBIDDEN_SCOPE":
        return "The ZIOS key is missing a permission this needs. Ask the ZIOS team to add the assessment scopes."
    if code == "STALE_WRITE":
        return "This question changed since you opened it. Reload and try again."
    if code == "RETURN_URL_NOT_ALLOWED":
        return "ZIOS doesn't accept Zeckathon as the return address yet. Ask the ZIOS team to register https://www.zeckathon.com on the key."
    if status >= 500:
        rid = body.get("requestId")
        return f"ZIOS had a problem{f' (request {rid})' if rid else ''}. Try again shortly."
    return message or f"ZIOS refused the request ({status})"


def call(method: str, path: str, body: Any = None, params: Optional[dict] = None) -> Any:
    """One API call; returns the parsed JSON (None for 204). Raises ZiosError."""
    if not configured():
        raise ZiosError(503, "NOT_CONFIGURED", "AI interviews are not set up on this server (ZIOS_API and ZIOS_KEY).")
    url = settings.zios_api.strip().rstrip("/") + path
    try:
        r = httpx.request(method, url, json=body, params=params, timeout=TIMEOUT,
                          headers={"Authorization": f"Bearer {settings.zios_key.strip()}"})
    except httpx.HTTPError as exc:
        log.warning("ZIOS %s %s failed: %s", method, path, exc)
        raise ZiosError(503, "UNREACHABLE", "ZIOS can't be reached right now. Try again shortly.") from exc
    if r.status_code == 204:
        return None
    try:
        data = r.json()
    except ValueError:
        data = {}
    if r.status_code >= 400:
        data = data if isinstance(data, dict) else {}
        code = str(data.get("code") or "ERROR")
        log.warning("ZIOS %s %s -> %s %s", method, path, r.status_code, code)
        raise ZiosError(r.status_code, code, _friendly(r.status_code, code, str(data.get("message") or ""), data), data)
    return data


def paged(path: str, params: Optional[dict] = None, limit: int = 100, max_pages: int = 50) -> list:
    """Every item of a cursor-paginated list."""
    out: list = []
    cursor = None
    for _ in range(max_pages):
        q = {**(params or {}), "limit": limit, **({"cursor": cursor} if cursor else {})}
        page = call("GET", path, params=q) or {}
        out.extend(page.get("data") or [])
        cursor = page.get("next_cursor")
        if not cursor:
            break
    return out


def verify_signature(raw: bytes, header: Optional[str], now: Optional[float] = None) -> bool:
    """x-zios-signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>, within 5 minutes.
    Either the key's webhook secret or a company endpoint's secret may have signed it."""
    if not header:
        return False
    parts = {}
    for piece in header.split(","):
        key, _, value = piece.partition("=")
        parts[key.strip()] = value.strip()
    try:
        t = int(parts.get("t", ""))
    except ValueError:
        return False
    v1 = parts.get("v1")
    if not v1 or abs((now or time.time()) - t) > SIGNATURE_TOLERANCE:
        return False
    for secret in (settings.zios_webhook_secret, settings.zios_endpoint_secret):
        secret = (secret or "").strip()
        if not secret:
            continue
        expected = hmac.new(secret.encode(), f"{t}.".encode() + raw, hashlib.sha256).hexdigest()
        if hmac.compare_digest(expected, v1):
            return True
    return False
