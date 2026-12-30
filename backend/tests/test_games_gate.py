"""Games are off until the event starts, except for staff, testers and test contests."""
from app.config import settings
from app.models import User
from tests.test_game_rounds import _launchable, _setup, second_participant  # noqa: F401  (fixture)


def test_games_closed_until_the_event_except_testers(db, auth_client, admin_client, participant_client, second_participant, monkeypatch):
    _launchable(db, admin_client)
    hid, _ps, _teams = _setup(auth_client, participant_client, second_participant)
    auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"kind": "game", "game_slugs": ["escape-theta"]})
    monkeypatch.setattr(settings, "games_open_at", "2099-01-15T00:00:00+05:30")
    monkeypatch.setattr(settings, "games_test_hackathons", "")

    # A participant: no play links anywhere, and launching from a round is refused.
    assert participant_client.get("/api/games/access").json()["open"] is False
    assert all(g["play_url"] is None and not g["available"] for g in participant_client.get("/api/games").json())
    mine = participant_client.get("/api/games/me").json()
    assert mine["locked"] is True and mine["opens_at"] and all(g["play_url"] is None for g in mine["games"])
    r = participant_client.post("/api/games/launch", json={"hackathon_id": hid, "round": 1, "game": "escape-theta"})
    assert r.status_code == 403 and "Games open on 15 January 2099" in r.json()["detail"]
    # Visitors who aren't signed in get no play links either.
    assert all(g["play_url"] is None for g in auth_client.__class__(auth_client.app).get("/api/games").json())

    # Staff and testers still can.
    assert admin_client.get("/api/games/access").json()["open"] is True
    monkeypatch.setattr(settings, "games_testers", "participant")
    assert participant_client.get("/api/games/access").json()["open"] is True
    assert participant_client.post("/api/games/launch", json={"hackathon_id": hid, "round": 1, "game": "escape-theta"}).status_code == 200

    # So can anyone inside a test contest.
    monkeypatch.setattr(settings, "games_testers", "")
    monkeypatch.setattr(settings, "games_test_hackathons", str(hid))
    assert participant_client.post("/api/games/launch", json={"hackathon_id": hid, "round": 1, "game": "escape-theta"}).status_code == 200

    # From the opening time, everyone.
    monkeypatch.setattr(settings, "games_test_hackathons", "")
    monkeypatch.setattr(settings, "games_open_at", "2000-01-01T00:00:00+05:30")
    assert participant_client.get("/api/games/access").json()["open"] is True
    assert db.query(User).filter(User.username == "participant").count() == 1

