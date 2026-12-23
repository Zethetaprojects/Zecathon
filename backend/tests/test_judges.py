"""The judges' panel: setup, interest, organisers confirming, dashboard, reports, certificates."""
from datetime import datetime, timedelta

from app.models import Evaluation, Hackathon, User
from tests.test_rounds import _iso, _setup, _submit, judge_client, second_participant  # noqa: F401  (fixtures)


def _tracks(owner, hid, *specs):
    return [owner.post(f"/api/hackathons/{hid}/tracks", json={"name": n, "label": "Tech", "areas": a}).json()["id"]
            for n, a in specs]


def test_setup_profile_pledge_and_public_listing(db, auth_client, judge_client, participant_client):
    me = judge_client.get("/api/judges/me").json()
    assert me["setup_done_at"] is None and me["show_public"] is True and "Investing & markets" in me["area_choices"]

    r = judge_client.put("/api/judges/me", json={"full_name": "Rohan Mehta", "designation": "VP", "company": "Northbridge",
                                                  "areas": ["Investing & markets", "Risk & fraud"], "judges_kind": "both",
                                                  "availability": ["Sundays", "Weekday evenings"], "mobile": "+91 98000 00021"})
    assert r.status_code == 200, r.text
    assert r.json()["availability"] == ["Weekday evenings", "Sundays"]
    assert judge_client.put("/api/judges/me", json={"areas": ["Investing & markets", "Risk & fraud", "HR & talent",
                                                               "HealthTech", "Data & AI"]}).status_code == 422
    assert judge_client.put("/api/judges/me", json={"areas": ["Cooking"]}).status_code == 422
    # Finishing needs the pledge.
    assert judge_client.put("/api/judges/me", json={"finish": True}).status_code == 400
    # ...and a complete profile.
    r = judge_client.put("/api/judges/me", json={"pledge": True, "finish": True})
    assert r.status_code == 400 and "industry" in r.json()["detail"]
    judge_client.put("/api/judges/me", json={"industry": "Finance", "experience": "10-15 years", "linkedin": "linkedin.com/in/rohan",
                                             "city": "Mumbai", "country": "India", "timezone": "Asia/Kolkata (IST, UTC+5:30)"})
    done = judge_client.put("/api/judges/me", json={"pledge": True, "finish": True}).json()
    assert done["pledge_signed_at"] and done["setup_done_at"]
    assert db.query(User).filter(User.username == "judge1").first().display_name == "Rohan Mehta"

    # Participants can't use the panel.
    assert participant_client.get("/api/judges/me").status_code == 403

    # Confirmed and listed on the public contest page; hidden when they opt out.
    hid, _, _ = _setup(auth_client)
    assert auth_client.post(f"/api/hackathons/{hid}/judges", json={"login": "judge1"}).status_code == 201
    judges = participant_client.get(f"/api/hackathons/public/{hid}").json()["judges"]
    assert judges == [{"name": "Rohan Mehta", "designation": "VP", "company": "Northbridge", "photo_path": None, "tracks": []}]
    judge_client.put("/api/judges/me", json={"show_public": False})
    assert participant_client.get(f"/api/hackathons/public/{hid}").json()["judges"] == []


def test_temporary_password_is_replaced_without_retyping(db, judge_client):
    user = db.query(User).filter(User.username == "judge1").first()
    user.must_change_password = True
    db.commit()
    r = judge_client.put("/api/auth/me/password", json={"new_password": "Another123!"})
    assert r.status_code == 200, r.text
    assert r.json()["must_change_password"] is False
    # Afterwards the current password is needed again.
    assert judge_client.put("/api/auth/me/password", json={"new_password": "Third123!x"}).status_code == 400


def test_interest_confirm_dashboard_and_open_for_you(db, auth_client, judge_client, participant_client):
    hid, _, (team,) = _setup(auth_client, participant_client)
    invest, hr = _tracks(auth_client, hid, ("Invest-Thon", ["Investing & markets"]), ("HR-Thon", ["HR & talent"]))
    judge_client.put("/api/judges/me", json={"areas": ["Investing & markets"]})

    board = judge_client.get("/api/judges/me/dashboard").json()
    assert board["next_session"] is None
    assert [o["track_name"] for o in board["open_for_you"]] == ["Invest-Thon"]  # matches expertise only

    contest = next(c for c in judge_client.get("/api/judges/me/hackathons").json() if c["id"] == hid)
    assert {t["name"]: t["match"] for t in contest["tracks"]} == {"Invest-Thon": True, "HR-Thon": False}

    assert judge_client.post("/api/judges/me/interest", json={"hackathon_id": hid, "track_id": invest}).status_code == 201
    contest = next(c for c in judge_client.get("/api/judges/me/hackathons").json() if c["id"] == hid)
    assert next(t for t in contest["tracks"] if t["id"] == invest)["status"] == "interested"
    assert judge_client.post("/api/judges/me/interest", json={"hackathon_id": hid, "track_id": 99999}).status_code == 400

    # Organisers see the interest and confirm it; the session shows on the dashboard.
    listed = auth_client.get(f"/api/hackathons/{hid}/judges").json()
    assert [(j["username"], j["status"], j["track_name"]) for j in listed] == [("judge1", "interested", "Invest-Thon")]
    assert participant_client.get(f"/api/hackathons/{hid}/judges").status_code == 403
    r = auth_client.put(f"/api/hackathons/{hid}/judges/{listed[0]['id']}", json={"status": "confirmed"})
    assert r.json()["status"] == "confirmed"
    when = datetime.utcnow() + timedelta(days=3)
    auth_client.put(f"/api/hackathons/{hid}/tracks/{invest}", json={"name": "Invest-Thon", "label": "Tech",
                                                                      "meet_url": "https://meet.google.com/abc-defg-hij"})
    auth_client.put(f"/api/hackathons/{hid}/track-settings", json={"judging_at": _iso(when)})
    auth_client.put(f"/api/teams/{team}/track", json={"track_id": invest})
    board = judge_client.get("/api/judges/me/dashboard").json()
    nxt = board["next_session"]
    assert nxt["track_name"] == "Invest-Thon" and nxt["meet_url"] == "https://meet.google.com/abc-defg-hij"
    assert nxt["judging_at"].startswith(when.strftime("%Y-%m-%dT%H:%M")) and nxt["teams"] == 1
    assert board["open_for_you"] == [] and board["contests"][0]["status"] == "confirmed"
    # A confirmed judge can't withdraw by themselves.
    judge_client.delete(f"/api/judges/me/interest?hackathon_id={hid}&track_id={invest}")
    assert auth_client.get(f"/api/hackathons/{hid}/judges").json()[0]["status"] == "confirmed"

    # Track meeting links must be https.
    r = auth_client.put(f"/api/hackathons/{hid}/tracks/{invest}", json={"name": "Invest-Thon", "meet_url": "javascript:x"})
    assert r.status_code == 422
    # Only judge accounts can be added.
    assert auth_client.post(f"/api/hackathons/{hid}/judges", json={"login": "participant"}).status_code == 400


def test_reports_scope_marks_export_and_certificate(db, auth_client, judge_client, participant_client, second_participant):
    hid, ps, (t1, t2) = _setup(auth_client, participant_client, second_participant)
    invest, hr = _tracks(auth_client, hid, ("Invest-Thon", None), ("HR-Thon", None))
    auth_client.put(f"/api/teams/{t1}/track", json={"track_id": invest})
    auth_client.put(f"/api/teams/{t2}/track", json={"track_id": hr})
    s1 = _submit(participant_client, t1, ps).json()["id"]
    _submit(second_participant, t2, ps, url="https://github.com/o/r2")
    db.add(Evaluation(submission_id=s1, total_score=820, percentage=82, verdict="EXCELLENT", raw_score=820,
                      multiplier=1.0, authenticity_band="HIGH_HUMAN_INPUT",
                      category_scores={"Innovation & Creativity": 120}, category_max_points={"Innovation & Creativity": 150},
                      review_flags=["README missing"], judge_questions=["Why this design?"], key_strengths=["Clean code"]))
    db.commit()

    assert judge_client.get(f"/api/judges/me/reports/{hid}").status_code == 404  # not judging it yet
    auth_client.post(f"/api/hackathons/{hid}/judges", json={"login": "judge1", "track_id": invest})
    assert [c["id"] for c in judge_client.get("/api/judges/me/reports").json()] == [hid]

    judge_client.put(f"/api/submissions/{s1}/judge-score", json={"score": 900, "comment": "Strong on risk"})
    rep = judge_client.get(f"/api/judges/me/reports/{hid}").json()
    assert [s["team_name"] for s in rep["submissions"]] == ["Team 1"]  # only their track
    row = rep["submissions"][0]
    assert (row["ai_score"], row["my_mark"], row["flags"], rep["scored_by_me"]) == (820, 900, ["README missing"], 1)

    detail = judge_client.get(f"/api/judges/me/reports/{hid}/submissions/{s1}").json()
    assert detail["categories"] == [{"name": "Innovation & Creativity", "score": 120, "max": 150, "percent": 80}]
    assert detail["questions"] == ["Why this design?"] and detail["my_comment"] == "Strong on risk"

    csv = judge_client.get(f"/api/judges/me/reports/{hid}/export.csv")
    assert csv.status_code == 200 and "Team 1,Invest-Thon,1,820,900,Strong on risk" in csv.text

    # Certificates once the contest has ended.
    assert judge_client.get("/api/judges/me/certificates").json() == []
    h = db.get(Hackathon, hid)
    h.end_date = datetime.utcnow() - timedelta(hours=1)
    db.commit()
    assert [c["hackathon_id"] for c in judge_client.get("/api/judges/me/certificates").json()] == [hid]
    pdf = judge_client.get(f"/api/judges/me/certificates/{hid}.pdf")
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"
    assert judge_client.get("/api/judges/me/dashboard").json()["contests"][0]["status"] == "completed"


def test_log_out_of_all_devices(db, judge_client):
    from app.auth import create_access_token
    import time

    old = judge_client.headers["Authorization"]
    assert judge_client.post("/api/auth/me/logout-all").status_code == 204
    assert judge_client.get("/api/auth/me").status_code == 401
    time.sleep(1.1)
    judge_client.headers["Authorization"] = "Bearer " + create_access_token({"sub": "judge1"})
    assert judge_client.get("/api/auth/me").status_code == 200
    judge_client.headers["Authorization"] = old
    assert judge_client.get("/api/auth/me").status_code == 401
