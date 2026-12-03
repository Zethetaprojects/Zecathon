"""Client side of "Sign in with ZeTheta" (OpenID Connect, authorization code + PKCE).

ZeTheta is the identity hub for Zeckathon and the games: its login page offers
email/password plus Google, LinkedIn and GitHub. We only ever talk OIDC to ZeTheta.
"""

import base64
import hashlib
import secrets
import threading
import time
from typing import Any
from urllib.parse import urlencode

import requests
from jose import jwt
from jose.exceptions import JWTError

from app.config import settings

HTTP_TIMEOUT = 10
_DISCOVERY_TTL = 3600
_JWKS_TTL = 3600

_lock = threading.Lock()
_cache: dict[str, tuple[float, Any]] = {}


class ZethetaError(Exception):
    """Sign-in failed; the message is safe to show to the user."""


def enabled() -> bool:
    return bool(settings.zetheta_issuer and settings.zetheta_client_id and settings.zetheta_client_secret)


def issuer() -> str:
    return settings.zetheta_issuer.rstrip("/")


def known_issuers() -> set[str]:
    """The configured issuer plus other addresses of the same ZeTheta server (same accounts)."""
    others = {i.strip().rstrip("/") for i in settings.zetheta_other_issuers.split(",") if i.strip()}
    return {issuer(), *others} - {""}


def _cached(key: str, ttl: int, loader):
    now = time.time()
    with _lock:
        hit = _cache.get(key)
        if hit and now - hit[0] < ttl:
            return hit[1]
    value = loader()
    with _lock:
        _cache[key] = (now, value)
    return value


def _get_json(url: str) -> dict:
    try:
        resp = requests.get(url, timeout=HTTP_TIMEOUT)
    except requests.RequestException as exc:
        raise ZethetaError("ZeTheta could not be reached. Please try again in a minute.") from exc
    if resp.status_code != 200:
        raise ZethetaError("ZeTheta sign-in is unavailable right now. Please try again later.")
    return resp.json()


def discovery() -> dict:
    def load():
        doc = _get_json(f"{issuer()}/.well-known/openid-configuration")
        if doc.get("issuer", "").rstrip("/") != issuer():
            raise ZethetaError("ZeTheta sign-in is misconfigured (issuer mismatch).")
        return doc

    return _cached("discovery", _DISCOVERY_TTL, load)


def _jwks(force: bool = False) -> dict:
    if force:
        with _lock:
            _cache.pop("jwks", None)
    return _cached("jwks", _JWKS_TTL, lambda: _get_json(discovery()["jwks_uri"]))


def new_pkce() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(64)[:96]
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return verifier, challenge


def authorize_url(*, redirect_uri: str, state: str, nonce: str, code_challenge: str, prompt: str | None) -> str:
    params = {
        "response_type": "code",
        "client_id": settings.zetheta_client_id,
        "redirect_uri": redirect_uri,
        "scope": "openid profile email",
        "state": state,
        "nonce": nonce,
        "code_challenge": code_challenge,
        "code_challenge_method": "S256",
    }
    if prompt in ("login", "create"):
        params["prompt"] = prompt
    return f"{discovery()['authorization_endpoint']}?{urlencode(params)}"


def exchange_code(*, code: str, redirect_uri: str, code_verifier: str) -> dict:
    try:
        resp = requests.post(
            discovery()["token_endpoint"],
            data={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": redirect_uri,
                "code_verifier": code_verifier,
            },
            auth=(settings.zetheta_client_id, settings.zetheta_client_secret),
            headers={"Accept": "application/json"},
            timeout=HTTP_TIMEOUT,
        )
    except requests.RequestException as exc:
        raise ZethetaError("ZeTheta could not be reached. Please try again.") from exc
    if resp.status_code != 200:
        raise ZethetaError("ZeTheta sign-in expired or was already used. Please try again.")
    tokens = resp.json()
    if not tokens.get("id_token"):
        raise ZethetaError("ZeTheta did not return an identity. Please try again.")
    return tokens


def verify_id_token(id_token: str, *, nonce: str, access_token: str | None = None) -> dict:
    """Check signature (RS256 via JWKS), iss, aud, exp/nbf and nonce."""
    try:
        header = jwt.get_unverified_header(id_token)
    except JWTError as exc:
        raise ZethetaError("ZeTheta returned an invalid identity token.") from exc
    if header.get("alg") != "RS256":
        raise ZethetaError("ZeTheta returned an identity token with an unexpected algorithm.")

    keys = _jwks()
    if header.get("kid") and not any(k.get("kid") == header["kid"] for k in keys.get("keys", [])):
        keys = _jwks(force=True)  # key rotation

    try:
        claims = jwt.decode(
            id_token,
            keys,
            algorithms=["RS256"],
            audience=settings.zetheta_client_id,
            issuer=issuer(),
            access_token=access_token,
            options={"leeway": 60},
        )
    except JWTError as exc:
        raise ZethetaError("ZeTheta identity could not be verified. Please try again.") from exc
    if not nonce or claims.get("nonce") != nonce:
        raise ZethetaError("ZeTheta sign-in could not be matched to this browser. Please try again.")
    if not claims.get("sub"):
        raise ZethetaError("ZeTheta identity has no user id.")
    return claims


def role_for(zetheta_role: str | None) -> str:
    mapping = {}
    for pair in settings.zetheta_role_map.split(","):
        if ":" in pair:
            k, v = pair.split(":", 1)
            mapping[k.strip().lower()] = v.strip().lower()
    return mapping.get((zetheta_role or "").lower(), "participant")
