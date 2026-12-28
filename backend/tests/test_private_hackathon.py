"""A private contest is seen only by Zeckathon admins and the users it was opened to."""
from fastapi.testclient import TestClient

from app.main import app
from app.models import User, UserRole
from tests.conftest import register_user


def _login(username, role, db):
    register_user(None, {"username": username, "email": f"{username}@example.com", "password": "Secret123!"})
    user = db.query(User).filter(User.username == username).first()
    user.role = role
    db.commit()
    c = TestClient(app)
    token = c.post("/api/auth/login", data={"username": username, "password": "Secret123!"}).json()["access_token"]
    c.headers["Authorization"] = f"Bearer {token}"
    return c, user


def test_private_contest_is_invisible_to_everyone_but_admins_and_invited_users(admin_client, db):
    public_id = admin_client.post("/api/hackathons", json={"name": "Open contest", "duration_hours": 24}).json()["id"]
    hid = admin_client.post("/api/hackathons", json={"name": "Secret demo", "duration_hours": 24}).json()["id"]
    admin_client.post(f"/api/hackathons/{hid}/tracks", json={"name": "Track A"})

    invited, invited_user = _login("invited", UserRole.participant, db)
    stranger, _ = _login("stranger", UserRole.participant, db)
    judge, _ = _login("judgey", UserRole.judge, db)
    organiser, _ = _login("organiser", UserRole.organizer, db)

    # Only admins may make it private or choose who sees it.
    assert organiser.put(f"/api/hackathons/{hid}", json={"private": True}).status_code == 403
    assert admin_client.put(f"/api/hackathons/{hid}", json={"access_user_ids": [999999]}).status_code == 400
    r = admin_client.put(f"/api/hackathons/{hid}", json={"private": True, "access_user_ids": [invited_user.id]})
    assert r.status_code == 200 and r.json()["private"] is True

    anonymous = TestClient(app)
    hidden = [
        (stranger, f"/api/hackathons/{hid}"),
        (anonymous, f"/api/hackathons/public/{hid}"),
        (stranger, f"/api/hackathons/public/{hid}"),
        (anonymous, f"/api/hackathons/public/{hid}/rounds"),
        (anonymous, f"/api/hackathons/{hid}/tracks"),
        (anonymous, f"/api/leaderboard/public/{hid}"),
        (judge, f"/api/hackathons/{hid}"),
    ]
    for c, url in hidden:
        assert c.get(url).status_code == 404, url

    # Not listed anywhere for others.
    for c in (stranger, judge):
        assert hid not in {h["id"] for h in c.get("/api/hackathons").json()}
        assert public_id in {h["id"] for h in c.get("/api/hackathons").json()}
    assert hid not in {h["id"] for h in anonymous.get("/api/hackathons/public").json()}
    assert "Secret demo" not in anonymous.get("/sitemap-hackathons.xml").text
    assert stranger.post("/api/teams", json={"hackathon_id": hid, "name": "Gatecrashers"}).status_code in (403, 404)

    # The invited user sees and uses it, including the public pages they load.
    assert hid in {h["id"] for h in invited.get("/api/hackathons").json()}
    assert invited.get(f"/api/hackathons/{hid}").status_code == 200
    assert invited.get(f"/api/hackathons/public/{hid}").status_code == 200
    assert invited.get(f"/api/hackathons/public/{hid}/rounds").status_code == 200
    assert invited.get(f"/api/hackathons/{hid}/tracks").status_code == 200
    track_id = invited.get(f"/api/hackathons/{hid}/tracks").json()[0]["id"]
    assert invited.post("/api/teams", json={"hackathon_id": hid, "name": "Testers", "track_id": track_id}).status_code == 201

    # Admins still manage it.
    assert hid in {h["id"] for h in admin_client.get("/api/hackathons").json()}
    assert admin_client.get(f"/api/hackathons/{hid}").status_code == 200
