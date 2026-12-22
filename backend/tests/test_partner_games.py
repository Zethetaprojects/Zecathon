"""The ZeTheta ATS launches games through Zeckathon: anonymous tokens, scores passed back."""
from urllib.parse import parse_qs, urlparse

from jose import jwt as jose_jwt

from app.config import settings
from app.models import Game, PartnerResult
from app.services import partner_games

PK = "atsp_test_partner_key_123"


def _setup(db, admin_client, monkeypatch, slug="escape-theta"):
    monkeypatch.setattr(settings, "ats_partner_key", PK)
    monkeypatch.setattr(settings, "ats_results_url", "https://ats.example/api/games/zeckathon-results")
    monkeypatch.setattr(settings, "ats_webhook_secret", "hook-secret")
    game = db.query(Game).filter(Game.slug == slug).first()
    game.launch_url, game.events_url, game.events_key = f"https://{slug}.example/auth/zeckathon", "https://g.example/events", "zkp_x"
    db.commit()
    monkeypatch.setattr(partner_games, "ensure_event", lambda db, **kw: "evt_1")
    return admin_client.post(f"/api/games/admin/games/{slug}/api-key").json()["api_key"]


BODY = {"game": "escape-theta", "ref": "atslaunch0001", "player": "pseudo1234567", "code": "AB12-CD34",
        "event_key": "ats-j8-r3", "event_name": "Games · AB12", "round": 1, "return_url": "https://ats.example/me/tok"}


def test_partner_launch_is_anonymous_and_score_goes_back(db, client, admin_client, monkeypatch):
    key = _setup(db, admin_client, monkeypatch)
    H = {"X-Partner-Key": PK}
    assert client.get("/api/partner/ats/games").status_code == 401
    assert client.get("/api/partner/ats/games", headers={"X-Partner-Key": "wrong"}).status_code == 401
    games = {g["slug"]: g["launch"] for g in client.get("/api/partner/ats/games", headers=H).json()}
    assert games["escape-theta"] is True

    r = client.post("/api/partner/ats/launch", headers=H, json=BODY)
    assert r.status_code == 200, r.text
    url = urlparse(r.json()["url"])
    assert url.netloc == "escape-theta.example"
    token = parse_qs(url.query)["token"][0]
    jwks = client.get("/api/games/launch/jwks.json").json()
    claims = jose_jwt.decode(token, jwks, algorithms=["RS256"], audience="escape-theta", issuer="https://www.zeckathon.com")
    assert claims["sub"] == "ats:pseudo1234567" and claims["name"] == "Candidate AB12-CD34" and "email" not in claims
    assert claims["event"]["external_round_id"] == "ats-j8-r3" and claims["return_url"] == "https://ats.example/me/tok"
    assert isinstance(claims["team"]["id"], int)
    assert claims["event"]["ends_at"].endswith("Z")  # games refuse a launch without one

    sent = []
    monkeypatch.setattr(partner_games, "deliver_in_background", lambda rid: sent.append(rid))
    post = lambda body: client.post("/api/games/round-results", json=body, headers={"Authorization": f"Bearer {key}"})
    lid = r.json()["launch_id"]
    assert post({"launchId": lid, "score": 11, "maxScore": 10}).status_code == 400
    r2 = post({"launchId": lid, "score": 7, "maxScore": 10, "durationSeconds": 90})
    assert r2.status_code == 201 and r2.json()["status"] == "recorded" and len(sent) == 1
    assert post({"launchId": lid, "score": 7, "maxScore": 10}).json()["status"] == "duplicate"
    # Not counted as a Zeckathon player's attempt.
    assert client.get("/api/games/me", headers={}).status_code in (401, 403)

    # Delivery is signed; the ATS can also fetch it.
    calls = []

    class Resp:
        status_code = 201
        text = ""

    def fake_post(url, content, timeout, headers):
        calls.append((url, content, headers))
        return Resp()

    monkeypatch.setattr(partner_games.httpx, "post", fake_post)
    assert partner_games.deliver(db, sent[0]) is True
    url_, content, headers = calls[0]
    assert url_ == "https://ats.example/api/games/zeckathon-results"
    assert headers["X-Zeckathon-Signature"] == partner_games.sign(content, headers["X-Zeckathon-Timestamp"])
    assert b'"ref": "atslaunch0001"' in content and b'"score": 7.0' in content
    assert db.get(PartnerResult, sent[0]).delivered_at is not None
    got = client.get("/api/partner/ats/results", params={"refs": ["atslaunch0001"]}, headers=H).json()
    assert got[0]["score"] == 7 and got[0]["game"] == "escape-theta"


def test_partner_off_without_key(client, monkeypatch):
    monkeypatch.setattr(settings, "ats_partner_key", "")
    assert client.get("/api/partner/ats/games", headers={"X-Partner-Key": "x"}).status_code == 404
