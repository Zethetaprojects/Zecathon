"""Launch tokens: how a player enters a game for a hackathon game round without a
separate game login.

When a player presses Play, Zeckathon records a GameLaunch and sends them to the game's
launch URL with ?token=<JWT>. The token is signed with Zeckathon's RSA key (RS256); games
verify it with the public keys at /api/games/launch/jwks.json, check iss/aud/exp, reject a
reused jti, and sign the player into that hackathon round's instance of the game. When the
play ends, the game reports the score to POST /api/games/round-results with its API key and
the launch id. See docs/game-launch-integration.md.
"""

import datetime as dt
import hashlib
import secrets
import threading
import uuid
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from jose import jwk, jwt
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Game, GameLaunch, Hackathon, HackathonRound, SigningKey, Team, User

TOKEN_TTL = dt.timedelta(minutes=5)  # time to open the game; the play itself can take longer
ALGORITHM = "RS256"
_lock = threading.Lock()
_cache: dict = {}


def issuer() -> str:
    return settings.site_url.rstrip("/")


def results_url() -> str:
    return f"{issuer()}/api/games/round-results"


def return_url(hackathon_id: int, round_number: int) -> str:
    """The contest page, scrolled to this round, where the player sees their score."""
    return f"{issuer()}/hackathons/{hackathon_id}#round-{round_number}"


def jwks_url() -> str:
    return f"{issuer()}/api/games/launch/jwks.json"


# ---------------------------------------------------------------- signing key

def _signing_key(db: Session) -> SigningKey:
    """The one signing key (row id 1), created on first use."""
    row = db.get(SigningKey, 1)
    if row:
        return row
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                            serialization.NoEncryption()).decode()
    db.add(SigningKey(id=1, kid=f"zk-{uuid.uuid4().hex[:12]}", private_pem=pem))
    try:
        db.commit()
    except IntegrityError:  # another worker created it at the same moment
        db.rollback()
    return db.get(SigningKey, 1)


def _key(db: Session) -> tuple[str, str, dict]:
    """(kid, private PEM, public JWK), cached per process."""
    with _lock:
        if "key" in _cache:
            return _cache["key"]
    row = _signing_key(db)
    private = serialization.load_pem_private_key(row.private_pem.encode(), password=None)
    public_pem = private.public_key().public_bytes(serialization.Encoding.PEM,
                                                   serialization.PublicFormat.SubjectPublicKeyInfo).decode()
    public = jwk.construct(public_pem, ALGORITHM).to_dict()
    public = {"kty": public["kty"], "n": public["n"], "e": public["e"], "kid": row.kid, "alg": ALGORITHM, "use": "sig"}
    value = (row.kid, row.private_pem, public)
    with _lock:
        _cache["key"] = value
    return value


def jwks(db: Session) -> dict:
    return {"keys": [_key(db)[2]]}


# ---------------------------------------------------------------- game API keys

def new_api_key() -> str:
    return "zkg_" + secrets.token_urlsafe(32)


def hash_api_key(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def game_for_api_key(db: Session, key: str | None) -> Game | None:
    if not key or not key.startswith("zkg_"):
        return None
    return db.query(Game).filter(Game.api_key_hash == hash_api_key(key)).first()


# ---------------------------------------------------------------- launching

def event_id(hackathon_id: int, round_number: int) -> str:
    """The game-side instance id for one hackathon round (stable: use it as the event key)."""
    return f"zk-h{hackathon_id}-r{round_number}"


def launch(db: Session, *, user: User, game: Game, hackathon: Hackathon, round_row: HackathonRound,
           team: Team, window_end: dt.datetime | None, round_name: str,
           external_event_id: str | None = None) -> tuple[str, GameLaunch]:
    """Record a launch and return (the URL to send the player to, the launch)."""
    now = dt.datetime.utcnow()
    row = GameLaunch(id=uuid.uuid4().hex, game_id=game.id, user_id=user.id, hackathon_id=hackathon.id,
                     round_number=round_row.number, team_id=team.id, created_at=now, expires_at=now + TOKEN_TTL)
    db.add(row)
    db.commit()

    kid, private_pem, _ = _key(db)
    name = (user.display_name or user.username or "Player").strip()
    claims = {
        "iss": issuer(),
        "aud": game.slug,
        "sub": f"zk:{user.id}",
        "jti": row.id,
        "iat": int(now.replace(tzinfo=dt.timezone.utc).timestamp()),
        "nbf": int(now.replace(tzinfo=dt.timezone.utc).timestamp()),
        "exp": int(row.expires_at.replace(tzinfo=dt.timezone.utc).timestamp()),
        "name": name,
        "preferred_username": user.username,
        "email": user.email,
        "role": "participant",
        "event": {
            # The game's own event id when it creates rounds on its side, else ours.
            "id": external_event_id or event_id(hackathon.id, round_row.number),
            "external_round_id": event_id(hackathon.id, round_row.number),
            "name": f"{hackathon.name} · {round_name}",
            "hackathon_id": hackathon.id,
            "round": round_row.number,
            "ends_at": window_end.replace(tzinfo=dt.timezone.utc).isoformat().replace("+00:00", "Z") if window_end else None,
            "attempt_rule": round_row.attempt_rule or "best",
        },
        "team": {"id": team.id, "name": team.name},
        "launch_id": row.id,
        "results_url": results_url(),
        "return_url": return_url(hackathon.id, round_row.number),
    }
    token = jwt.encode(claims, private_pem, algorithm=ALGORITHM, headers={"kid": kid})
    parts = urlparse(game.launch_url)
    query = [(k, v) for k, v in parse_qsl(parts.query) if k != "token"] + [("token", token)]
    return urlunparse(parts._replace(query=urlencode(query))), row
