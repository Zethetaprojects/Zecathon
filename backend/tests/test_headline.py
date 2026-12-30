"""The one-line contest banner headline."""


def test_banner_headline_is_saved_and_shown(auth_client, participant_client):
    hid = auth_client.post("/api/hackathons", json={"name": "Headline test", "description": "x"}).json()["id"]
    text = "Guaranteed Internships & Live Projects with Placement assistance & Rs.30 Lakh worth of Stipend for winners"
    assert auth_client.put(f"/api/hackathons/{hid}", json={"headline": f"  {text} "}).status_code == 200
    assert auth_client.get(f"/api/hackathons/{hid}").json()["headline"] == text
    assert auth_client.put(f"/api/hackathons/{hid}", json={"headline": "x" * 161}).status_code == 422
    assert auth_client.put(f"/api/hackathons/{hid}", json={"headline": ""}).json()["headline"] is None
