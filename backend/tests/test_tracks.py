"""Tracks: each team picks one; it decides the team's track games, statements and interview bank."""
from datetime import datetime, timedelta

from app.models import InterviewAssessment
from tests.test_game_rounds import _game
from tests.test_rounds import _iso, _setup, _submit, second_participant  # noqa: F401  (fixture)


def _launchable(db, admin_client, slug):
    game = _game(db, slug, client_id=f"zt_{slug}")
    game.launch_url = f"https://{slug}.example/auth/zeckathon"
    db.commit()
    return game, admin_client.post(f"/api/games/admin/games/{slug}/api-key").json()["api_key"]


def _tracks(owner, hid, *names):
    return [owner.post(f"/api/hackathons/{hid}/tracks", json={"name": n, "label": "Tech"}).json()["id"] for n in names]


def _post(client, team_id, round_no, results):
    return [client.post("/api/games/round-results", json=r, headers={"Authorization": f"Bearer {k}"}) for k, r in results]


def test_tracks_crud_and_team_pick_with_lock(db, auth_client, admin_client, participant_client, second_participant):
    hid, _, (t1, t2) = _setup(auth_client, participant_client, second_participant)
    hr, invest = _tracks(auth_client, hid, "HR-Thon", "Invest-Thon")
    assert auth_client.post(f"/api/hackathons/{hid}/tracks", json={"name": "hr-thon"}).status_code == 400  # duplicate
    assert participant_client.post(f"/api/hackathons/{hid}/tracks", json={"name": "X"}).status_code == 403
    listed = participant_client.get(f"/api/hackathons/{hid}/tracks").json()
    assert [t["name"] for t in listed] == ["HR-Thon", "Invest-Thon"]
    assert [t["name"] for t in participant_client.get(f"/api/hackathons/public/{hid}").json()["tracks"]] == ["HR-Thon", "Invest-Thon"]

    # A member picks, another team can't pick for them, organisers can.
    assert second_participant.put(f"/api/teams/{t1}/track", json={"track_id": hr}).status_code == 403
    assert participant_client.put(f"/api/teams/{t1}/track", json={"track_id": hr}).json()["track_id"] == hr
    assert participant_client.get(f"/api/hackathons/{hid}/my-track").json()["can_change"] is True
    assert auth_client.put(f"/api/teams/{t2}/track", json={"track_id": invest}).status_code == 200
    assert auth_client.get(f"/api/hackathons/{hid}/tracks").json()[0]["team_count"] == 1

    # A track with teams can't be removed.
    assert auth_client.delete(f"/api/hackathons/{hid}/tracks/{hr}").status_code == 400

    # Playing the track game locks the team's track (organisers can still move it).
    _launchable(db, admin_client, "zone-in")
    _launchable(db, admin_client, "prompt-war-games")
    r = auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={
        "kind": "game", "game_slugs": ["prompt-war-games"], "track_games": {str(hr): ["zone-in"]}})
    assert r.status_code == 200, r.text
    assert participant_client.post("/api/games/launch", json={"hackathon_id": hid, "round": 1, "game": "prompt-war-games"}).status_code == 200
    assert participant_client.get(f"/api/hackathons/{hid}/my-track").json()["can_change"] is True  # common game: no lock
    assert participant_client.post("/api/games/launch", json={"hackathon_id": hid, "round": 1, "game": "zone-in"}).status_code == 200
    lock = participant_client.get(f"/api/hackathons/{hid}/my-track").json()
    assert lock["can_change"] is False and "track game" in lock["locked_reason"]
    assert participant_client.put(f"/api/teams/{t1}/track", json={"track_id": invest}).status_code == 409
    assert auth_client.put(f"/api/teams/{t1}/track", json={"track_id": invest}).status_code == 200

    # The picking deadline locks too.
    auth_client.put(f"/api/hackathons/{hid}/track-settings", json={"track_deadline": _iso(datetime.utcnow() - timedelta(minutes=1))})
    assert second_participant.put(f"/api/teams/{t2}/track", json={"track_id": hr}).status_code == 409


def test_track_games_scores_and_track_leaderboard(db, auth_client, admin_client, participant_client, second_participant):
    _, common_key = _launchable(db, admin_client, "prompt-war-games")
    _, hr_key = _launchable(db, admin_client, "zone-in")
    _, inv_key = _launchable(db, admin_client, "two-truths-and-ai")
    hid, _, (t1, t2) = _setup(auth_client, participant_client, second_participant)
    hr, invest = _tracks(auth_client, hid, "HR-Thon", "Invest-Thon")
    r = auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={
        "kind": "game", "game_slugs": ["prompt-war-games"],
        "track_games": {str(hr): ["zone-in"], str(invest): ["two-truths-and-ai"]}})
    assert r.status_code == 200, r.text
    games = {g["slug"]: g["track_id"] for g in r.json()["games"]}
    assert games == {"prompt-war-games": None, "zone-in": hr, "two-truths-and-ai": invest}

    launch = lambda c, g: c.post("/api/games/launch", json={"hackathon_id": hid, "round": 1, "game": g})
    # No track yet: the track game can't be played.
    r = launch(participant_client, "zone-in")
    assert r.status_code == 403 and "track" in r.json()["detail"]
    participant_client.put(f"/api/teams/{t1}/track", json={"track_id": hr})
    assert launch(participant_client, "two-truths-and-ai").status_code == 403  # another track's game

    a = launch(participant_client, "prompt-war-games").json()["launch_id"]
    b = launch(participant_client, "zone-in").json()["launch_id"]
    c = launch(second_participant, "prompt-war-games").json()["launch_id"]
    _post(participant_client, t1, 1, [
        (common_key, {"launchId": a, "score": 80, "maxScore": 100}),
        (hr_key, {"launchId": b, "score": 60, "maxScore": 100}),
        (common_key, {"launchId": c, "score": 90, "maxScore": 100}),
    ])
    board = auth_client.get(f"/api/leaderboard/{hid}?round=1").json()
    # t1: (80 + 60) / 2 = 70. t2 has no track: (90 + 0 for the track slot) / 2 = 45.
    assert [(e["team_id"], e["total_score"], e["track_id"]) for e in board] == [(t1, 700, hr), (t2, 450, None)]
    assert board[0]["track_name"] == "HR-Thon"
    only_hr = auth_client.get(f"/api/leaderboard/{hid}?round=1&track={hr}").json()
    assert [e["team_id"] for e in only_hr] == [t1]
    prog = participant_client.get(f"/api/hackathons/{hid}/rounds/1/my-game-progress").json()
    assert prog["games"] == ["prompt-war-games", "zone-in"] and prog["track_id"] == hr


def test_track_and_round_statements_and_open_rounds(db, auth_client, participant_client, second_participant):
    hid, general, (t1, t2) = _setup(auth_client, participant_client, second_participant)
    hr, invest = _tracks(auth_client, hid, "HR-Thon", "Invest-Thon")
    participant_client.put(f"/api/teams/{t1}/track", json={"track_id": hr})
    second_participant.put(f"/api/teams/{t2}/track", json={"track_id": invest})
    r = auth_client.post(f"/api/hackathons/{hid}/rounds", json={"name": "Problem statements", "open_to": "everyone"})
    assert r.status_code == 201 and r.json()["open_to"] == "everyone"
    hr_ps = auth_client.post(f"/api/hackathons/{hid}/problem-statements",
                             data={"title": "HR problem", "track_id": str(hr), "round_number": "2"}).json()
    assert hr_ps["track_id"] == hr and hr_ps["round_number"] == 2
    inv_ps = auth_client.post(f"/api/hackathons/{hid}/problem-statements",
                              data={"title": "Invest problem", "track_id": str(invest), "round_number": "2"}).json()["id"]

    titles = lambda c: [p["title"] for p in c.get(f"/api/hackathons/{hid}").json()["problem_statements"]]
    # Round 2 not open yet: only the general statement shows.
    assert titles(participant_client) == ["PS"]
    assert participant_client.get(f"/api/problem-statements/{hr_ps['id']}").status_code == 403
    assert sorted(titles(auth_client)) == ["HR problem", "Invest problem", "PS"]

    # "Everyone" rounds publish without a shortlist; then each team sees only its track's statement.
    assert auth_client.put(f"/api/hackathons/{hid}/rounds/2", json={"published": True}).status_code == 200
    assert titles(participant_client) == ["PS", "HR problem"]
    assert titles(second_participant) == ["PS", "Invest problem"]
    status = participant_client.get(f"/api/hackathons/{hid}/rounds/my-status").json()
    assert status["rounds"][0]["shortlisted"] is True

    r = _submit(participant_client, t1, inv_ps, 2)
    assert r.status_code == 400 and "another track" in r.json()["detail"]
    r = _submit(participant_client, t1, hr_ps["id"], 1)
    assert r.status_code == 400  # a round 2 statement
    assert _submit(participant_client, t1, hr_ps["id"], 2).status_code == 201
    # Submitting on a track statement locks the track.
    assert participant_client.get(f"/api/hackathons/{hid}/my-track").json()["can_change"] is False

    # Round 3 for the Invest track only.
    r = auth_client.post(f"/api/hackathons/{hid}/rounds", json={"name": "Invest extra", "open_to": "everyone", "track_ids": [invest]})
    assert r.status_code == 201 and r.json()["track_ids"] == [invest]
    auth_client.put(f"/api/hackathons/{hid}/rounds/3", json={"published": True})
    assert _submit(participant_client, t1, general, 3).status_code == 403
    assert _submit(second_participant, t2, general, 3).status_code == 201


def test_interview_bank_per_statement(db, auth_client, participant_client, second_participant):
    hid, _, (t1, t2) = _setup(auth_client, participant_client, second_participant)
    hr, invest = _tracks(auth_client, hid, "HR-Thon", "Invest-Thon")
    participant_client.put(f"/api/teams/{t1}/track", json={"track_id": hr})
    second_participant.put(f"/api/teams/{t2}/track", json={"track_id": invest})
    hr_ps = auth_client.post(f"/api/hackathons/{hid}/problem-statements", data={"title": "HR", "track_id": str(hr)}).json()["id"]
    inv_ps = auth_client.post(f"/api/hackathons/{hid}/problem-statements", data={"title": "Inv", "track_id": str(invest)}).json()["id"]
    assert _submit(participant_client, t1, hr_ps).status_code == 201
    assert _submit(second_participant, t2, inv_ps).status_code == 201
    auth_client.post(f"/api/hackathons/{hid}/rounds", json={"name": "Interview", "kind": "interview", "open_to": "everyone"})

    db.add(InterviewAssessment(hackathon_id=hid, round_number=2, zios_id="as_hr", external_ref="x1", title="HR bank",
                               problem_statement_id=hr_ps, status="drafted"))
    db.commit()
    hr_people = auth_client.get(f"/api/hackathons/{hid}/rounds/2/interview/candidates?ps={hr_ps}").json()["candidates"]
    assert [p["team_id"] for p in hr_people] == [t1]
    # Invest has no bank yet: its people fall back to the round-wide list.
    rest = auth_client.get(f"/api/hackathons/{hid}/rounds/2/interview/candidates").json()["candidates"]
    assert [p["team_id"] for p in rest] == [t2]
    inv_people = auth_client.get(f"/api/hackathons/{hid}/rounds/2/interview/candidates?ps={inv_ps}").json()["candidates"]
    assert [p["team_id"] for p in inv_people] == [t2]


def test_admins_pin_a_hackathon_to_the_top(db, auth_client, admin_client, participant_client):
    first = auth_client.post("/api/hackathons", json={"name": "Older"}).json()["id"]
    second = auth_client.post("/api/hackathons", json={"name": "Newer"}).json()["id"]
    ids = lambda c, path="/api/hackathons": [h["id"] for h in c.get(path).json() if h["id"] in (first, second)]
    assert ids(admin_client) == [second, first]
    assert auth_client.put(f"/api/hackathons/{first}/pin", json={"pinned": True}).status_code == 403  # organisers can't
    assert admin_client.put(f"/api/hackathons/{first}/pin", json={"pinned": True}).status_code == 200
    assert ids(admin_client) == [first, second] and ids(participant_client) == [first, second]
    listed = {h["id"]: h["pinned"] for h in participant_client.get("/api/hackathons/public").json()}
    assert listed[first] is True and listed[second] is False
    assert [i for i in ids(participant_client, "/api/hackathons/public")][0] == first
    admin_client.put(f"/api/hackathons/{first}/pin", json={"pinned": False})
    assert ids(admin_client) == [second, first]


def test_registration_picks_the_track_and_organisers_see_track_stats(db, auth_client, participant_client, second_participant):
    hid, _, _ = _setup(auth_client)
    hr, invest = _tracks(auth_client, hid, "HR-Thon", "Invest-Thon")
    other_hid, _, _ = _setup(auth_client)
    (foreign,) = _tracks(auth_client, other_hid, "Elsewhere")

    # Participants must pick one of this hackathon's tracks when they register (create their team).
    assert participant_client.post("/api/teams", json={"hackathon_id": hid, "name": "No Track"}).status_code == 400
    assert participant_client.post("/api/teams", json={"hackathon_id": hid, "name": "Wrong", "track_id": foreign}).status_code == 400
    r = participant_client.post("/api/teams", json={"hackathon_id": hid, "name": "HR Team", "track_id": hr})
    assert r.status_code == 201, r.text
    assert r.json()["track_id"] == hr
    # Organisers may still create a team without a track.
    assert auth_client.post("/api/teams", json={"hackathon_id": hid, "name": "Staff"}).status_code == 201
    second_participant.post("/api/teams", json={"hackathon_id": hid, "name": "Inv Team", "track_id": invest})

    assert participant_client.get(f"/api/hackathons/{hid}/track-stats").status_code == 403
    stats = auth_client.get(f"/api/hackathons/{hid}/track-stats?days=7").json()
    assert stats["total_teams"] == 3 and stats["total_participants"] == 3 and len(stats["days"]) == 7
    by = {t["name"]: t for t in stats["tracks"]}
    assert by["HR-Thon"]["teams"] == 1 and by["HR-Thon"]["participants"] == 1 and by["HR-Thon"]["daily"][-1] == 1
    assert by["Invest-Thon"]["new_7d"] == 1
    assert stats["no_track"]["teams"] == 1 and stats["no_track"]["daily"] == [0] * 7


def test_only_the_team_leader_picks_the_track(db, auth_client, participant_client, second_participant):
    hid, _, _ = _setup(auth_client)
    hr, invest = _tracks(auth_client, hid, "HR-Thon", "Invest-Thon")
    team = participant_client.post("/api/teams", json={"hackathon_id": hid, "name": "Leads", "track_id": hr}).json()
    assert second_participant.post("/api/teams/join-by-code", json={"code": team["join_code"]}).status_code in (200, 201)

    member = second_participant.get(f"/api/hackathons/{hid}/my-track").json()
    assert member["is_leader"] is False and member["leader_name"]
    r = second_participant.put(f"/api/teams/{team['id']}/track", json={"track_id": invest})
    assert r.status_code == 403 and "leader" in r.json()["detail"]
    assert participant_client.get(f"/api/hackathons/{hid}/my-track").json()["is_leader"] is True
    assert participant_client.put(f"/api/teams/{team['id']}/track", json={"track_id": invest}).json()["track_id"] == invest
    assert auth_client.put(f"/api/teams/{team['id']}/track", json={"track_id": hr}).status_code == 200  # organisers still can
