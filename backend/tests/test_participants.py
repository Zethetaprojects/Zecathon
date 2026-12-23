"""The participants' portal: profile setup (skippable), my contests and prize fields."""
from tests.test_rounds import _setup, second_participant  # noqa: F401  (fixtures)


def test_setup_validates_skips_and_finishes(participant_client):
    me = participant_client.get("/api/participants/me").json()
    assert me["setup_done_at"] is None and me["recruiter_visible"] is True and "Python" in me["skill_choices"]

    assert participant_client.put("/api/participants/me", json={"interests": ["Cooking"]}).status_code == 422
    assert participant_client.put("/api/participants/me", json={"interests": [
        "Investing & markets", "Data & AI", "HealthTech", "HR & talent"]}).status_code == 422
    assert participant_client.put("/api/participants/me", json={"course": "Astrology"}).status_code == 422
    assert participant_client.put("/api/participants/me", json={"mobile": "12"}).status_code == 422

    # Skipping is remembered; finishing needs both steps.
    assert participant_client.put("/api/participants/me", json={"skip": True}).json()["setup_skipped_at"]
    r = participant_client.put("/api/participants/me", json={"finish": True})
    assert r.status_code == 400 and "college" in r.json()["detail"]
    r = participant_client.put("/api/participants/me", json={
        "full_name": "Aarav Shah", "mobile": "+91 98000 00045", "college": "NMIMS", "course": "B.Tech / B.E.",
        "grad_year": 2027, "city": "Mumbai", "interests": ["Data & AI", "Investing & markets"], "skills": ["Excel", "Python"],
        "github": "github.com/aarav", "recruiter_visible": False, "finish": True})
    assert r.status_code == 200, r.text
    done = r.json()
    assert done["setup_done_at"] and done["interests"] == ["Investing & markets", "Data & AI"]
    assert done["skills"] == ["Python", "Excel"] and done["recruiter_visible"] is False
    assert participant_client.get("/api/auth/me").json()["display_name"] == "Aarav Shah"


def test_my_contests_lists_team_members_and_cv(auth_client, participant_client, second_participant):
    hid, _, (team,) = _setup(auth_client, participant_client)
    assert participant_client.get("/api/participants/contests").json()[0]["team"]["id"] == team
    code = participant_client.get(f"/api/teams/{team}").json()["join_code"]
    assert second_participant.post("/api/teams/join-by-code", json={"code": code}).status_code in (200, 201)

    auth_client.put(f"/api/hackathons/{hid}", json={"prize_pool": "₹30 Lakhs", "prizes": ["₹2.5L", " ", "₹1.5L"]})
    (c,) = participant_client.get("/api/participants/contests").json()
    assert c["hackathon"]["prize_pool"] == "₹30 Lakhs" and c["hackathon"]["prizes"] == ["₹2.5L", "₹1.5L"]
    assert c["team"]["join_code"] == code and len(c["team"]["members"]) == 2
    assert [m["is_me"] for m in c["team"]["members"]].count(True) == 1
    assert all(m["has_cv"] is False and "email" not in m for m in c["team"]["members"])
    assert participant_client.get(f"/api/hackathons/public/{hid}").json()["prizes"] == ["₹2.5L", "₹1.5L"]
