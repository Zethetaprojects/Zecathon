"""Sign in with ZeTheta: browser redirect flow and account linking.

GET  /api/auth/zetheta/config      -> {"enabled": bool}
GET  /api/auth/zetheta/start       -> 302 to ZeTheta (?next=/path&prompt=create|login)
POST /api/auth/zetheta/link-start  -> {"url": ...} for a signed-in user to connect ZeTheta
GET  /api/auth/zetheta/callback    -> 302 to /auth/zetheta/done?code=... (or back with ?error=)
POST /api/auth/zetheta/exchange    -> swaps the single-use code for a Zeckathon access token
"""

import datetime as dt
import hashlib
import logging
import re
import secrets
from urllib.parse import urlencode

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from jose import JWTError, jwt
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import RateLimiter, _client_ip, create_access_token, get_current_active_user, registration_open
from app.config import settings
from app.database import get_db
from app.models import LoginCode, User, UserRole
from app.routers import signup_links
from app.services import worklens, zetheta_consent, zetheta_export, zetheta_oidc
from app.services.zetheta_oidc import ZethetaError

router = APIRouter()
log = logging.getLogger(__name__)

STATE_COOKIE = "zk_zetheta"
COOKIE_PATH = "/api/auth/zetheta"
STATE_TTL = dt.timedelta(minutes=10)
CODE_TTL = dt.timedelta(minutes=2)

EXCHANGE_PER_IP = RateLimiter("zetheta-exchange", _client_ip, max_requests=60, window_seconds=300)
START_PER_IP = RateLimiter("zetheta-start", _client_ip, max_requests=60, window_seconds=300)


def _base_url(request: Request) -> str:
    if settings.public_base_url:
        return settings.public_base_url.rstrip("/")
    return str(request.base_url).rstrip("/")


def _redirect_uri(request: Request) -> str:
    return f"{_base_url(request)}{COOKIE_PATH}/callback"


def _safe_next(value: str | None, default: str = "/dashboard") -> str:
    """Only same-site relative paths: no scheme, no //host, no backslashes."""
    if not value or not value.startswith("/") or value.startswith("//") or "\\" in value:
        return default
    if any(ord(c) < 32 for c in value):
        return default
    return value


def _require_enabled():
    if not zetheta_oidc.enabled():
        raise HTTPException(status_code=404, detail="Sign in with ZeTheta is not configured")


def _set_state_cookie(response, request: Request, payload: dict) -> None:
    payload = {**payload, "exp": dt.datetime.utcnow() + STATE_TTL, "typ": "zetheta-state"}
    response.set_cookie(
        STATE_COOKIE,
        jwt.encode(payload, settings.secret_key, algorithm=settings.algorithm),
        max_age=int(STATE_TTL.total_seconds()),
        httponly=True,
        secure=_base_url(request).startswith("https"),
        samesite="lax",  # must survive the top-level redirect back from ZeTheta
        path=COOKIE_PATH,
    )


def _begin(request: Request, *, next_path: str, prompt: str | None, link_user_id: int | None) -> tuple[str, dict]:
    state = secrets.token_urlsafe(32)
    nonce = secrets.token_urlsafe(32)
    verifier, challenge = zetheta_oidc.new_pkce()
    url = zetheta_oidc.authorize_url(
        redirect_uri=_redirect_uri(request), state=state, nonce=nonce, code_challenge=challenge, prompt=prompt
    )
    cookie = {"state": state, "nonce": nonce, "verifier": verifier, "next": next_path}
    if link_user_id:
        cookie["link"] = link_user_id
    return url, cookie


@router.get("/config")
def config():
    return {"enabled": zetheta_oidc.enabled()}


@router.get("/start")
def start(request: Request, next: str | None = None, prompt: str | None = None, db: Session = Depends(get_db)):
    if not zetheta_oidc.enabled():
        return RedirectResponse(f"/login?{urlencode({'error': 'Sign in with ZeTheta is not available yet.'})}", 303)
    START_PER_IP(request, db)
    try:
        url, cookie = _begin(request, next_path=_safe_next(next), prompt=prompt, link_user_id=None)
    except ZethetaError as exc:
        return RedirectResponse(f"/login?{urlencode({'error': str(exc)})}", 303)
    response = RedirectResponse(url, 303)
    _set_state_cookie(response, request, cookie)
    return response


@router.post("/link-start")
def link_start(request: Request, user: User = Depends(get_current_active_user)):
    _require_enabled()
    if user.zetheta_sub:
        raise HTTPException(status_code=409, detail="Your account is already connected to ZeTheta")
    try:
        url, cookie = _begin(request, next_path="/profile", prompt=None, link_user_id=user.id)
    except ZethetaError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    from fastapi.responses import JSONResponse

    response = JSONResponse({"url": url})
    _set_state_cookie(response, request, cookie)
    return response


def _fail(cookie: dict | None, message: str) -> RedirectResponse:
    target = "/profile" if cookie and cookie.get("link") else "/login"
    response = RedirectResponse(f"{target}?{urlencode({'error': message})}", 303)
    response.delete_cookie(STATE_COOKIE, path=COOKIE_PATH)
    return response


def _unique_username(db: Session, claims: dict) -> str:
    seed = (claims.get("email") or "").split("@")[0] or (claims.get("name") or "player")
    base = re.sub(r"[^a-z0-9_]+", "", seed.lower().replace(".", "_").replace("-", "_"))[:24] or "player"
    if len(base) < 3:
        base = f"{base}_zt"
    candidate = base
    while db.query(User.id).filter(User.username == candidate).first():
        candidate = f"{base}_{secrets.randbelow(9000) + 1000}"
    return candidate


def _merged_message(db: Session, merged: User) -> str:
    """Tell someone whose duplicate account was merged which account to use, without
    showing the whole address."""
    kept = db.get(User, merged.merged_into_id) if merged.merged_into_id else None
    if not kept or not kept.email or "@" not in kept.email:
        return "This account was merged into another Zeckathon account. Contact support if you need help."
    local, domain = kept.email.split("@", 1)
    return (f"This account was merged into your other Zeckathon account. Sign in to ZeTheta with "
            f"{local[:2]}***@{domain} instead.")


def _resolve_user(db: Session, claims: dict, link_user_id: int | None, source: dict | None = None) -> User:
    sub = str(claims["sub"])
    linked = db.query(User).filter(User.zetheta_sub == sub).first()

    if link_user_id:
        user = db.get(User, link_user_id)
        if not user or not user.is_active:
            raise ZethetaError("Your Zeckathon session ended. Log in again and retry.")
        if linked and linked.id != user.id:
            raise ZethetaError("That ZeTheta account is already connected to another Zeckathon account.")
        user.zetheta_issuer, user.zetheta_sub = zetheta_oidc.issuer(), sub
        user.display_name = user.display_name or claims.get("name")
        db.commit()
        return user

    if linked:
        if not linked.is_active:
            raise ZethetaError("This account has been deactivated.")
        if claims.get("name") and linked.display_name != claims["name"]:
            linked.display_name = claims["name"]
            db.commit()
        return linked

    merged = db.query(User).filter(User.merged_zetheta_sub == sub).first()
    if merged:
        raise ZethetaError(_merged_message(db, merged))

    email = (claims.get("email") or "").strip().lower()
    if not email:
        raise ZethetaError("ZeTheta did not share an email address, which Zeckathon needs.")
    existing = db.query(User).filter(User.email.ilike(email)).first()
    if existing and existing.merged_into_id:
        raise ZethetaError(_merged_message(db, existing))
    if existing:
        # Linking on email is only safe when ZeTheta has verified the address; otherwise
        # anyone could claim an existing account by signing up on ZeTheta with its email.
        if not claims.get("email_verified"):
            raise ZethetaError(
                "A Zeckathon account with this email already exists. Log in with your username and "
                "password, then connect ZeTheta from your profile."
            )
        if existing.zetheta_sub:
            raise ZethetaError("This email's Zeckathon account is connected to a different ZeTheta account.")
        if not existing.is_active:
            raise ZethetaError("This account has been deactivated.")
        existing.zetheta_issuer, existing.zetheta_sub = zetheta_oidc.issuer(), sub
        existing.display_name = existing.display_name or claims.get("name")
        db.commit()
        return existing

    if not registration_open(db):
        raise ZethetaError("New registrations are currently closed.")
    role = zetheta_oidc.role_for(claims.get("role"))
    user = User(
        username=_unique_username(db, claims),
        email=email,
        # Unusable password: "!" is never a valid bcrypt hash. Password login is refused
        # until an admin sets a password.
        hashed_password="!" + secrets.token_hex(16),
        role=UserRole(role) if role in UserRole._value2member_map_ else UserRole.participant,
        zetheta_issuer=zetheta_oidc.issuer(),
        zetheta_sub=sub,
        display_name=claims.get("name"),
    )
    # Came through a sign-up link (Admin → Sign-up links) in the last 30 days?
    signup_links.tag_new_user(db, user, source)
    db.add(user)
    db.commit()
    db.refresh(user)
    log.info("Created user %s from ZeTheta sign-in (role %s)", user.username, user.role.value)
    return user


@router.get("/callback")
def callback(
    request: Request,
    background: BackgroundTasks,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    error_description: str | None = None,
    iss: str | None = None,
    db: Session = Depends(get_db),
):
    raw = request.cookies.get(STATE_COOKIE)
    try:
        cookie = jwt.decode(raw, settings.secret_key, algorithms=[settings.algorithm]) if raw else None
    except JWTError:
        cookie = None
    if not cookie or cookie.get("typ") != "zetheta-state":
        return _fail(None, "Your sign-in took too long or was started in another browser. Please try again.")
    if not state or not secrets.compare_digest(state, cookie.get("state", "")):
        return _fail(cookie, "Sign-in could not be verified. Please try again.")
    if iss and iss.rstrip("/") != zetheta_oidc.issuer():
        return _fail(cookie, "Sign-in came from an unexpected server.")
    if error:
        message = error_description or ("Sign-in was cancelled." if error == "access_denied" else "Sign-in failed.")
        return _fail(cookie, message[:300])
    if not code:
        return _fail(cookie, "Sign-in failed. Please try again.")

    try:
        tokens = zetheta_oidc.exchange_code(
            code=code, redirect_uri=_redirect_uri(request), code_verifier=cookie["verifier"]
        )
        claims = zetheta_oidc.verify_id_token(
            tokens["id_token"], nonce=cookie["nonce"], access_token=tokens.get("access_token")
        )
        source = None if cookie.get("link") else signup_links.read_source(request)
        user = _resolve_user(db, claims, cookie.get("link"), source)
    except ZethetaError as exc:
        db.rollback()
        return _fail(cookie, str(exc))
    # Hackathon game results played before linking ZeTheta now go to the ZeTheta account.
    background.add_task(zetheta_export.run_in_background, user_id=user.id)
    background.add_task(worklens.export_user_in_background, user.id)
    background.add_task(zetheta_consent.push_in_background, user.id)

    if cookie.get("link"):
        response = RedirectResponse("/profile?linked=1", 303)
    else:
        login_code = secrets.token_urlsafe(32)
        db.add(LoginCode(
            code_hash=hashlib.sha256(login_code.encode()).hexdigest(),
            user_id=user.id,
            expires_at=dt.datetime.utcnow() + CODE_TTL,
        ))
        db.commit()
        query = urlencode({"code": login_code, "next": _safe_next(cookie.get("next"))})
        response = RedirectResponse(f"/auth/zetheta/done?{query}", 303)
    response.delete_cookie(STATE_COOKIE, path=COOKIE_PATH)
    if source and user.signup_link_id == source.get("lid"):
        signup_links.clear_source(response)  # counted once; a second account in this browser isn't
    return response


class ExchangeIn(BaseModel):
    code: str


@router.post("/exchange")
def exchange(payload: ExchangeIn, request: Request, db: Session = Depends(get_db)):
    EXCHANGE_PER_IP(request, db)
    digest = hashlib.sha256(payload.code.encode()).hexdigest()
    row = db.query(LoginCode).filter(LoginCode.code_hash == digest).with_for_update().first()
    if not row or row.used or row.expires_at < dt.datetime.utcnow():
        raise HTTPException(status_code=400, detail="This sign-in link has expired. Please sign in again.")
    row.used = True
    user = db.get(User, row.user_id)
    db.commit()
    if not user or not user.is_active:
        raise HTTPException(status_code=403, detail="This account has been deactivated")
    # Old codes are useless; keep the table small.
    db.query(LoginCode).filter(LoginCode.expires_at < dt.datetime.utcnow() - dt.timedelta(days=1)).delete()
    db.commit()
    return {"access_token": create_access_token(data={"sub": user.username}), "token_type": "bearer"}
