"""Sign in with ZeTheta, the ZeTheta results webhook, game scores and support messages."""

import hashlib
import hmac
import json
import time
from urllib.parse import parse_qs, urlparse

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from jose import jwk, jwt

from app.config import settings
from app.models import Game, GameAttempt, Team, TeamMember, User, UserRole
from app.services import zetheta_oidc
from app.services.zetheta_oidc import ZethetaError

ISSUER = "https://id.zetheta.test"
CLIENT_ID = "zt_zeckathon"
WEBHOOK_SECRET = "whsec_test_0123456789abcdef0123456789abcdef"


@pytest.fixture
def zetheta(monkeypatch):
    monkeypatch.setattr(settings, "zetheta_issuer", ISSUER)
    monkeypatch.setattr(settings, "zetheta_client_id", CLIENT_ID)
    monkeypatch.setattr(settings, "zetheta_client_secret", "zts_secret")
    monkeypatch.setattr(settings, "public_base_url", "http://testserver")
    monkeypatch.setattr(settings, "zetheta_results_webhook_secret", WEBHOOK_SECRET)
    monkeypatch.setattr(zetheta_oidc, "discovery", lambda: {
        "issuer": ISSUER,
        "authorization_endpoint": f"{ISSUER}/oauth/authorize",
        "token_endpoint": f"{ISSUER}/oauth/token",
        "jwks_uri": f"{ISSUER}/oauth/jwks",
    })
    state = {"claims": None}

    def fake_exchange(*, code, redirect_uri, code_verifier):
        assert redirect_uri == "http://testserver/api/auth/zetheta/callback"
        assert code_verifier
        if code == "bad":
            raise ZethetaError("ZeTheta sign-in expired or was already used. Please try again.")
        return {"id_token": "idt", "access_token": "at"}

    def fake_verify(id_token, *, nonce, access_token=None):
        return {**state["claims"], "nonce": nonce}

    monkeypatch.setattr(zetheta_oidc, "exchange_code", fake_exchange)
    monkeypatch.setattr(zetheta_oidc, "verify_id_token", fake_verify)
    return state


def _start(client, path="/api/auth/zetheta/start?next=/hackathons"):
    r = client.get(path, follow_redirects=False)
    assert r.status_code == 303, r.text
    q = parse_qs(urlparse(r.headers["location"]).query)
    assert q["code_challenge_method"] == ["S256"]
    assert q["client_id"] == [CLIENT_ID]
    return q["state"][0]


def _callback(client, state, code="good"):
    r = client.get(f"/api/auth/zetheta/callback?code={code}&state={state}&iss={ISSUER}", follow_redirects=False)
    assert r.status_code == 303, r.text
    return urlparse(r.headers["location"])


def _sign_in(client, zetheta, claims):
    zetheta["claims"] = claims
    loc = _callback(client, _start(client))
    assert loc.path == "/auth/zetheta/done", loc
    q = parse_qs(loc.query)
    assert q["next"] == ["/hackathons"]
    r = client.post("/api/auth/zetheta/exchange", json={"code": q["code"][0]})
    assert r.status_code == 200, r.text
    return q["code"][0], r.json()["access_token"]


# ---------- sign-in ----------

def test_config_reports_disabled_without_settings(client, monkeypatch):
    monkeypatch.setattr(settings, "zetheta_client_id", "")
    assert client.get("/api/auth/zetheta/config").json() == {"enabled": False}
    r = client.get("/api/auth/zetheta/start", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"].startswith("/login?error=")


def test_new_user_signs_in_and_code_is_single_use(client, db, zetheta):
    code, token = _sign_in(client, zetheta, {
        "sub": "zt-user-1", "email": "Priya@Example.com", "email_verified": False,
        "name": "Priya Sharma", "role": "candidate",
    })
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).json()
    assert me["email"] == "priya@example.com"
    assert me["role"] == "participant"
    assert me["zetheta_linked"] is True
    assert me["has_password"] is False
    assert me["accepted_terms_at"] is None
    assert me["display_name"] == "Priya Sharma"
    # The code can't be replayed.
    assert client.post("/api/auth/zetheta/exchange", json={"code": code}).status_code == 400
    # Password login is refused for a ZeTheta-only account, with a clear message.
    r = client.post("/api/auth/login", data={"username": me["username"], "password": "anything1!"})
    assert r.status_code == 400 and "ZeTheta" in r.json()["detail"]
    # Accepting the Terms once.
    r = client.post("/api/auth/me/accept-terms", headers={"Authorization": f"Bearer {token}"})
    assert r.json()["accepted_terms_at"]


def test_returning_user_gets_same_account(client, db, zetheta):
    claims = {"sub": "zt-user-2", "email": "sam@example.com", "name": "Sam", "role": "employer"}
    _sign_in(client, zetheta, claims)
    _sign_in(client, zetheta, claims)
    users = db.query(User).filter(User.zetheta_sub == "zt-user-2").all()
    assert len(users) == 1 and users[0].role == UserRole.employer


def test_zetheta_admin_is_not_made_admin(client, db, zetheta):
    _sign_in(client, zetheta, {"sub": "zt-adm", "email": "boss@example.com", "role": "admin"})
    assert db.query(User).filter(User.zetheta_sub == "zt-adm").one().role == UserRole.participant


def test_state_mismatch_and_missing_cookie_rejected(client, zetheta):
    zetheta["claims"] = {"sub": "x", "email": "x@example.com"}
    _start(client)
    loc = _callback(client, "forged-state")
    assert loc.path == "/login" and "error" in parse_qs(loc.query)
    client.cookies.clear()
    loc = _callback(client, "anything")
    assert loc.path == "/login" and "error" in parse_qs(loc.query)


def test_provider_error_is_shown(client, zetheta):
    state = _start(client)
    r = client.get(f"/api/auth/zetheta/callback?error=access_denied&error_description=Nope&state={state}",
                   follow_redirects=False)
    loc = urlparse(r.headers["location"])
    assert loc.path == "/login" and parse_qs(loc.query)["error"] == ["Nope"]


def test_open_redirect_blocked(client, zetheta):
    zetheta["claims"] = {"sub": "zt-or", "email": "or@example.com"}
    state = _start(client, "/api/auth/zetheta/start?next=//evil.example/x")
    q = parse_qs(_callback(client, state).query)
    assert q["next"] == ["/dashboard"]


def test_existing_email_unverified_is_not_linked(client, db, participant_client, zetheta):
    zetheta["claims"] = {"sub": "attacker", "email": "participant@example.com", "email_verified": False}
    loc = _callback(client, _start(client))
    assert loc.path == "/login" and "already exists" in parse_qs(loc.query)["error"][0]
    assert db.query(User).filter(User.username == "participant").one().zetheta_sub is None


def test_existing_email_verified_is_linked(client, db, participant_client, zetheta):
    _sign_in(client, zetheta, {"sub": "zt-p", "email": "participant@example.com", "email_verified": True})
    assert db.query(User).filter(User.username == "participant").one().zetheta_sub == "zt-p"


def test_signed_in_user_links_account(participant_client, db, zetheta):
    zetheta["claims"] = {"sub": "zt-link", "email": "someone-else@example.com"}
    r = participant_client.post("/api/auth/zetheta/link-start")
    assert r.status_code == 200, r.text
    state = parse_qs(urlparse(r.json()["url"]).query)["state"][0]
    loc = _callback(participant_client, state)
    assert loc.path == "/profile" and "linked=1" in loc.query
    assert db.query(User).filter(User.username == "participant").one().zetheta_sub == "zt-link"
    assert participant_client.post("/api/auth/zetheta/link-start").status_code == 409


def test_cannot_link_identity_owned_by_another_account(participant_client, client, db, zetheta):
    _sign_in(client, zetheta, {"sub": "zt-taken", "email": "taken@example.com"})
    zetheta["claims"] = {"sub": "zt-taken", "email": "taken@example.com"}
    r = participant_client.post("/api/auth/zetheta/link-start")
    state = parse_qs(urlparse(r.json()["url"]).query)["state"][0]
    loc = _callback(participant_client, state)
    assert loc.path == "/profile" and "another Zeckathon account" in parse_qs(loc.query)["error"][0]


# ---------- real ID token verification ----------

@pytest.fixture
def rsa_keys(monkeypatch):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                            serialization.NoEncryption()).decode()
    pub = key.public_key().public_bytes(serialization.Encoding.PEM,
                                        serialization.PublicFormat.SubjectPublicKeyInfo).decode()
    public_jwk = {**jwk.construct(pub, "RS256").to_dict(), "kid": "k1", "use": "sig"}
    monkeypatch.setattr(settings, "zetheta_issuer", ISSUER)
    monkeypatch.setattr(settings, "zetheta_client_id", CLIENT_ID)
    monkeypatch.setattr(zetheta_oidc, "_jwks", lambda force=False: {"keys": [public_jwk]})
    return pem


def _id_token(pem, **overrides):
    now = int(time.time())
    claims = {"iss": ISSUER, "aud": CLIENT_ID, "sub": "u1", "nonce": "n1", "iat": now, "nbf": now,
              "exp": now + 3600, **overrides}
    return jwt.encode(claims, pem, algorithm="RS256", headers={"kid": "k1"})


def test_verify_id_token_accepts_valid(rsa_keys):
    assert zetheta_oidc.verify_id_token(_id_token(rsa_keys), nonce="n1")["sub"] == "u1"


@pytest.mark.parametrize("overrides,nonce", [
    ({"aud": "zt_other"}, "n1"),
    ({"iss": "https://evil.test"}, "n1"),
    ({"exp": int(time.time()) - 3600}, "n1"),
    ({}, "wrong-nonce"),
])
def test_verify_id_token_rejects_bad(rsa_keys, overrides, nonce):
    with pytest.raises(ZethetaError):
        zetheta_oidc.verify_id_token(_id_token(rsa_keys, **overrides), nonce=nonce)


def test_verify_id_token_rejects_hs256(rsa_keys):
    forged = jwt.encode({"iss": ISSUER, "aud": CLIENT_ID, "sub": "u1", "nonce": "n1",
                         "exp": int(time.time()) + 60}, "secret", algorithm="HS256")
    with pytest.raises(ZethetaError):
        zetheta_oidc.verify_id_token(forged, nonce="n1")


# ---------- results webhook ----------

def _post_result(client, body, *, secret=WEBHOOK_SECRET, ts=None):
    raw = json.dumps(body).encode()
    ts = str(ts or int(time.time()))
    sig = hmac.new(secret.encode(), ts.encode() + b"." + raw, hashlib.sha256).hexdigest()
    return client.post("/api/games/results", content=raw, headers={
        "Content-Type": "application/json", "X-Zetheta-Event": "result.created",
        "X-Zetheta-Timestamp": ts, "X-Zetheta-Signature": f"sha256={sig}",
    })


def _result(rid, sub, client_id, score, max_score=100, occurred="2026-12-02T10:00:00Z", **extra):
    return {"event": "result.created", "id": rid, "issuer": ISSUER, "sub": sub, "client_id": client_id,
            "client_name": "Bug Hunt 60", "activity": "Bug Hunt 60", "score": score, "maxScore": max_score,
            "completed": True, "occurredAt": occurred, **extra}


def _set_client_id(db, slug, client_id):
    game = db.query(Game).filter(Game.slug == slug).one()
    game.zetheta_client_id = client_id
    game.play_url = f"https://games.test/{slug}"
    db.commit()


def test_webhook_signature_and_duplicates(client, db, zetheta):
    body = _result("r1", "zt-1", "zt_bug", 40)
    assert _post_result(client, body).json() == {"status": "recorded"}
    assert _post_result(client, body).json() == {"status": "duplicate"}
    assert _post_result(client, _result("r2", "zt-1", "zt_bug", 50), secret="wrong").status_code == 401
    assert _post_result(client, _result("r3", "zt-1", "zt_bug", 50), ts=int(time.time()) - 3600).status_code == 401
    r = client.post("/api/games/results", json=_result("r4", "zt-1", "zt_bug", 50))
    assert r.status_code == 401
    bad_issuer = _result("r5", "zt-1", "zt_bug", 50, issuer="https://evil.test")
    assert _post_result(client, bad_issuer).status_code == 400
    # Another address of the same ZeTheta server is accepted.
    other = _result("r6", "zt-1", "zt_bug", 60, issuer="https://zetheta.online")
    assert _post_result(client, other).json() == {"status": "recorded"}
    assert db.query(GameAttempt).count() == 2


def test_webhook_disabled_without_secret(client, monkeypatch):
    monkeypatch.setattr(settings, "zetheta_results_webhook_secret", "")
    assert _post_result(client, _result("r1", "s", "c", 1)).status_code == 404


def test_previous_secret_accepted_during_rotation(client, monkeypatch, zetheta):
    monkeypatch.setattr(settings, "zetheta_results_webhook_secret_previous", "old_secret")
    assert _post_result(client, _result("rot", "s", "c", 1), secret="old_secret").json()["status"] == "recorded"


# ---------- profile: best attempt counts ----------

def test_profile_best_attempt_and_visibility(client, db, participant_client, admin_client, zetheta):
    _set_client_id(db, "bug-hunt-60", "zt_bug")
    user = db.query(User).filter(User.username == "participant").one()
    user.zetheta_sub = "zt-pp"
    db.commit()
    _post_result(client, _result("a1", "zt-pp", "zt_bug", 40))
    _post_result(client, _result("a2", "zt-pp", "zt_bug", 90, occurred="2026-12-03T10:00:00Z"))
    _post_result(client, _result("a3", "zt-pp", "zt_bug", 70))
    _post_result(client, _result("a4", "zt-pp", "zt_unknown", 10))  # game not mapped (yet)

    me = participant_client.get("/api/games/me").json()
    bug = next(g for g in me["games"] if g["slug"] == "bug-hunt-60")
    assert bug["attempts"] == 3 and bug["best"]["percent"] == 90.0
    assert len(me["history"]) == 4

    # Staff can void a suspicious attempt; the next best counts.
    best_id = bug["best"]["id"]
    participant_client_forbidden = participant_client.put(f"/api/games/attempts/{best_id}/void", json={"voided": True})
    assert participant_client_forbidden.status_code == 403
    r = admin_client.put(f"/api/games/attempts/{best_id}/void", json={"voided": True, "reason": "Duplicate account"})
    assert r.status_code == 200 and r.json()["voided"]
    bug = next(g for g in participant_client.get("/api/games/me").json()["games"] if g["slug"] == "bug-hunt-60")
    assert bug["best"]["percent"] == 70.0

    # Only staff see other people's scores.
    assert participant_client.get(f"/api/games/users/{user.id}").status_code == 403
    assert admin_client.get(f"/api/games/users/{user.id}").status_code == 200


def test_staff_manage_games(admin_client, participant_client):
    assert participant_client.get("/api/games/admin/games").status_code == 403
    r = admin_client.put("/api/games/admin/games/zone-in", json={"play_url": "https://zonein.test", "zetheta_client_id": "zt_zone"})
    assert r.status_code == 200 and r.json()["available"] is True
    assert admin_client.put("/api/games/admin/games/zone-in", json={"play_url": "javascript:alert(1)"}).status_code == 422
    assert admin_client.put("/api/games/admin/games/escape-theta", json={"zetheta_client_id": "zt_zone"}).status_code == 409
    games = {g["slug"]: g for g in admin_client.get("/api/games").json()}
    assert len(games) == 8 and games["zone-in"]["play_url"] == "https://zonein.test"


# ---------- game scores in a hackathon ----------

def test_hackathon_game_scores(client, db, auth_client, participant_client, admin_client, zetheta):
    _set_client_id(db, "bug-hunt-60", "zt_bug")
    _set_client_id(db, "zone-in", "zt_zone")
    hid = auth_client.post("/api/hackathons", json={"name": "Game Hack"}).json()["id"]
    p = db.query(User).filter(User.username == "participant").one()
    p.zetheta_sub = "zt-h1"
    team = Team(hackathon_id=hid, name="Alpha")
    db.add(team)
    db.flush()
    db.add(TeamMember(team_id=team.id, user_id=p.id, role="leader"))
    db.commit()

    # Off by default; organisers can't switch it on, staff can.
    assert auth_client.get(f"/api/games/hackathons/{hid}/teams").status_code == 409
    body = {"enabled": True, "slugs": ["bug-hunt-60", "zone-in"],
            "window_start": "2026-12-01T00:00:00Z", "window_end": "2026-12-10T00:00:00Z"}
    assert auth_client.put(f"/api/games/hackathons/{hid}/settings", json=body).status_code == 403
    assert admin_client.put(f"/api/games/hackathons/{hid}/settings", json={**body, "slugs": ["nope"]}).status_code == 400
    assert admin_client.put(f"/api/games/hackathons/{hid}/settings", json=body).status_code == 200

    _post_result(client, _result("h1", "zt-h1", "zt_bug", 99, occurred="2026-11-01T00:00:00Z"))  # before window
    _post_result(client, _result("h2", "zt-h1", "zt_bug", 60, occurred="2026-12-02T00:00:00Z"))
    _post_result(client, _result("h3", "zt-h1", "zt_zone", 8, max_score=10, occurred="2026-12-03T00:00:00Z"))

    # Participants learn about it on the hackathon page.
    detail = participant_client.get(f"/api/hackathons/{hid}").json()
    assert detail["game_scores_enabled"] is True and detail["game_slugs"] == ["bug-hunt-60", "zone-in"]

    # Organiser of this hackathon sees team scores; participants don't.
    assert participant_client.get(f"/api/games/hackathons/{hid}/teams").status_code == 403
    data = auth_client.get(f"/api/games/hackathons/{hid}/teams").json()
    member = data["teams"][0]["members"][0]
    assert member["best_percent"] == {"bug-hunt-60": 60.0, "zone-in": 80.0}
    assert member["score"] == 70.0 and data["teams"][0]["score"] == 70.0


# ---------- registration terms, support, employer ----------

def test_register_requires_terms(client):
    r = client.post("/api/auth/register", json={"username": "noterms", "email": "nt@example.com", "password": "Secret123!"})
    assert r.status_code == 400 and "Terms" in r.json()["detail"]


def test_support_messages(client, participant_client, admin_client):
    assert client.post("/api/support/messages", json={"email": "a@example.com", "message": "Help please"}).status_code == 201
    assert participant_client.post("/api/support/messages", json={"email": "participant@example.com",
                                                                   "message": "Logged-in help"}).status_code == 201
    assert participant_client.get("/api/support/messages").status_code == 403
    msgs = admin_client.get("/api/support/messages").json()
    assert {m["message"] for m in msgs} >= {"Help please", "Logged-in help"}
    mid = msgs[0]["id"]
    assert admin_client.put(f"/api/support/messages/{mid}/resolve").json()["resolved"] is True


def test_employer_default_permissions(client, db):
    from app.auth import has_permission

    u = User(username="emp", email="emp@example.com", hashed_password="!x", role=UserRole.employer)
    db.add(u)
    db.commit()
    assert has_permission(u, "view_leaderboard", db)
    assert not has_permission(u, "create_hackathon", db)
    assert not has_permission(u, "submit_project", db)


def test_seed_fills_empty_play_urls_but_keeps_staff_edits(db):
    from app.models import Game
    from app.services.games import DEFAULT_PLAY_URLS, seed_games

    edited = db.query(Game).filter_by(slug="portfolio-tetris").one()
    edited.play_url = "https://staff-choice.example"
    db.query(Game).filter_by(slug="bug-hunt-60").one().play_url = None
    db.commit()
    seed_games(db)
    assert db.query(Game).filter_by(slug="bug-hunt-60").one().play_url == DEFAULT_PLAY_URLS["bug-hunt-60"]
    assert db.query(Game).filter_by(slug="portfolio-tetris").one().play_url == "https://staff-choice.example"
    assert db.query(Game).filter_by(slug="zone-in").one().play_url in (None, "")


def test_guest_url_defaults_and_admin_edit(client, admin_client, db):
    games = {g["slug"]: g for g in client.get("/api/games").json()}
    assert games["spot-the-phish"]["guest_url"].endswith("/auth/login")
    assert games["prompt-war-games"]["guest_url"] is None  # no guest mode
    r = admin_client.put("/api/games/admin/games/prompt-war-games", json={"guest_url": "https://pwg.test/guest"})
    assert r.status_code == 200 and r.json()["guest_url"] == "https://pwg.test/guest"
    assert admin_client.put("/api/games/admin/games/prompt-war-games", json={"guest_url": "javascript:x"}).status_code == 422
    assert admin_client.put("/api/games/admin/games/prompt-war-games", json={"guest_url": ""}).json()["guest_url"] is None
