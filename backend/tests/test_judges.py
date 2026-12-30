"""The judges' panel: setup, track assignments, judging day, rubric scoring, reports, certificates."""
from datetime import datetime, timedelta

from app.models import Evaluation, Hackathon, JudgeScore, Submission, User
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


def test_assigned_tracks_only_teams_open_on_judging_day_and_rubric_scoring(db, auth_client, judge_client, participant_client,
                                                                          second_participant):
    hid, ps, (t1, t2) = _setup(auth_client, participant_client, second_participant)
    invest, hr = _tracks(auth_client, hid, ("Invest-Thon", ["Investing & markets"]), ("HR-Thon", ["HR & talent"]))
    auth_client.put(f"/api/teams/{t1}/track", json={"track_id": invest})
    auth_client.put(f"/api/teams/{t2}/track", json={"track_id": hr})
    s1 = _submit(participant_client, t1, ps).json()["id"]

    # Nothing to see, and judges can't ask to judge.
    board = judge_client.get("/api/judges/me/dashboard").json()
    assert board["current"] is None and board["assignments"] == []
    assert judge_client.get("/api/judges/me/hackathons").json() == []
    assert judge_client.post("/api/judges/me/interest", json={"hackathon_id": hid, "track_id": invest}).status_code == 403
    assert judge_client.get(f"/api/judges/me/hackathons/{hid}/teams").status_code == 404

    # Organisers assign a track (a contest with tracks needs one).
    assert auth_client.post(f"/api/hackathons/{hid}/judges", json={"login": "judge1"}).status_code == 400
    assert auth_client.post(f"/api/hackathons/{hid}/judges", json={"login": "judge1", "track_id": invest}).status_code == 201
    when = datetime.utcnow() + timedelta(days=3)
    auth_client.put(f"/api/hackathons/{hid}/track-settings", json={"judging_at": _iso(when)})
    r = auth_client.put(f"/api/hackathons/{hid}/judging", json={"onboarding_note": "Dashboard demo", "onboarding_url": "https://meet.google.com/x",
                                                                 "pitch_minutes": 6})
    assert r.status_code == 200 and r.json()["brief"]["pitch_minutes"] == 6
    assert auth_client.put(f"/api/hackathons/{hid}/judging", json={"onboarding_url": "http://x"}).status_code == 422
    assert participant_client.get(f"/api/hackathons/{hid}/judging").status_code == 403

    board = judge_client.get("/api/judges/me/dashboard").json()
    cur = board["current"]
    assert (cur["track_name"], cur["teams"], cur["reports_open"], cur["winners"]) == ("Invest-Thon", 1, False, 3)
    assert board["brief"]["onboarding_note"] == "Dashboard demo" and board["brief"]["pitch_minutes"] == 6
    assert [c["id"] for c in judge_client.get("/api/judges/me/hackathons").json()] == [hid]

    # Before judging day: the count, no teams.
    listed = judge_client.get(f"/api/judges/me/hackathons/{hid}/teams").json()
    assert listed["count"] == 1 and listed["teams"] == [] and listed["reports_open"] is False
    assert judge_client.get(f"/api/judges/me/hackathons/{hid}/teams?track_id={hr}").status_code == 404
    assert judge_client.get(f"/api/judges/me/hackathons/{hid}/teams/{t1}").status_code == 403
    assert judge_client.put(f"/api/submissions/{s1}/judge-score", json={"score": 500}).status_code == 200  # old route: finalist, own track

    # Judging day.
    auth_client.put(f"/api/hackathons/{hid}/track-settings", json={"judging_at": _iso(datetime.utcnow() + timedelta(minutes=1))})
    listed = judge_client.get(f"/api/judges/me/hackathons/{hid}/teams").json()
    assert [t["name"] for t in listed["teams"]] == ["Team 1"] and listed["teams"][0]["my_score"] == 500
    assert judge_client.get(f"/api/judges/me/hackathons/{hid}/teams/{t2}").status_code == 404  # other track
    s2 = db.query(Submission).filter(Submission.team_id == t2).first()
    assert s2 is None or judge_client.put(f"/api/submissions/{s2.id}/judge-score", json={"score": 5}).status_code == 403

    team = judge_client.get(f"/api/judges/me/hackathons/{hid}/teams/{t1}").json()
    assert [c["name"] for c in team["rubric"]["criteria"]] == ["Live task", "Questions"] and team["rubric"]["custom"] is False
    assert team["team"]["members"][0]["leader"] is True and team["mine"]["score"] == 500

    url = f"/api/judges/me/hackathons/{hid}/teams/{t1}/score"
    assert judge_client.put(url, json={"marks": {"Live task": 601, "Questions": 10}}).status_code == 400
    assert judge_client.put(url, json={"marks": {"Live task": 500}}).status_code == 400
    r = judge_client.put(url, json={"marks": {"Live task": 520, "Questions": 310}, "comment": "Clear answers"})
    assert r.status_code == 200 and r.json()["score"] == 830
    assert db.query(JudgeScore).filter(JudgeScore.submission_id == s1).one().marks == {"Live task": 520, "Questions": 310}

    # A track rubric of its own (must add up to 1000), then back to the default.
    rurl = f"/api/hackathons/{hid}/judging/tracks/{invest}/rubric"
    assert auth_client.put(rurl, json={"criteria": [{"name": "Pitch", "max": 500}]}).status_code == 400
    r = auth_client.put(rurl, json={"criteria": [{"name": "Pitch", "max": 400, "bands": [{"from": 300, "to": 400, "text": "Great"}]},
                                                 {"name": "Risk answers", "max": 600}]})
    assert r.status_code == 200
    rub = judge_client.get(f"/api/judges/me/rubric?hackathon_id={hid}&track_id={invest}").json()
    assert [c["name"] for c in rub["rubric"]["criteria"]] == ["Pitch", "Risk answers"] and rub["rubric"]["custom"] is True
    assert rub["files"]["kind"] == "tech" and rub["files"]["categories"]
    assert judge_client.get("/api/judges/me/rubric").json()["track"]["name"] == "Invest-Thon"
    assert judge_client.put(url, json={"marks": {"Pitch": 300, "Risk answers": 450}}).json()["score"] == 750
    auth_client.put(rurl, json={"criteria": None})
    assert judge_client.get(f"/api/judges/me/rubric?hackathon_id={hid}").json()["rubric"]["custom"] is False

    # Finalists picked by organisers: a team left out disappears from the judge's list.
    t3 = auth_client.post("/api/teams", json={"hackathon_id": hid, "name": "Team 3"}).json()["id"]
    auth_client.put(f"/api/teams/{t3}/track", json={"track_id": invest})
    assert len(judge_client.get(f"/api/judges/me/hackathons/{hid}/teams").json()["teams"]) == 2
    auth_client.put(f"/api/hackathons/{hid}/judging", json={"finalists": [t1]})
    assert [t["name"] for t in judge_client.get(f"/api/judges/me/hackathons/{hid}/teams").json()["teams"]] == ["Team 1"]
    assert judge_client.get(f"/api/judges/me/hackathons/{hid}/teams/{t3}").status_code == 404
    assert auth_client.put(f"/api/hackathons/{hid}/judging", json={"finalists": [999999]}).status_code == 400

    # Judges see only the top six of a track; organisers can pick at most six.
    more = []
    for i in range(4, 11):
        tid = auth_client.post("/api/teams", json={"hackathon_id": hid, "name": f"A Team {i}"}).json()["id"]
        auth_client.put(f"/api/teams/{tid}/track", json={"track_id": invest})
        more.append(tid)
    db.add(Evaluation(submission_id=s1, total_score=700, percentage=70, verdict="GOOD", raw_score=700, multiplier=1.0,
                      authenticity_band="HIGH_HUMAN_INPUT", category_scores={}, category_max_points={}))
    db.commit()
    auth_client.put(f"/api/hackathons/{hid}/judging", json={"finalists": []})
    shown = [t["name"] for t in judge_client.get(f"/api/judges/me/hackathons/{hid}/teams").json()["teams"]]
    assert len(shown) == 6 and "Team 1" in shown  # the scored team ranks first, ahead of names that sort earlier
    r = auth_client.put(f"/api/hackathons/{hid}/judging", json={"finalists": [t1, t3] + more[:5]})
    assert r.status_code == 400 and "at most 6" in r.json()["detail"]
    assert auth_client.put(f"/api/hackathons/{hid}/judging", json={"finalists": [t1, t3] + more[:4]}).status_code == 200

    # The team page: work handed in, the problem statement, and the report and statement as PDFs.
    team = judge_client.get(f"/api/judges/me/hackathons/{hid}/teams/{t1}").json()
    assert team["problem_statement"]["id"] == ps and [w["judged"] for w in team["work"]] == [True]
    assert "mobile" not in team["team"]["members"][0] and "email" not in team["team"]["members"][0]
    assert team["games"] == [] and team["interviews"] == []  # no game or interview rounds in this contest
    for name in ("report", "statement"):
        r = judge_client.get(f"/api/judges/me/hackathons/{hid}/teams/{t1}/{name}.pdf")
        assert r.status_code == 200 and r.content[:4] == b"%PDF" and r.headers["content-disposition"].startswith("inline")
    assert judge_client.get(f"/api/judges/me/hackathons/{hid}/teams/{t2}/report.pdf").status_code == 404  # other track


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
    assert judge_client.get("/api/judges/me/dashboard").json()["assignments"][0]["ended"] is True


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
