"""Game rounds: a round scored from the assessment games its teams' members play."""
from datetime import datetime, timedelta

from app.models import Game, GameAttempt, User
from tests.test_rounds import _iso, _setup, _submit, second_participant  # noqa: F401  (fixture)


def _game(db, slug="escape-theta", client_id="zt_escape"):
    game = db.query(Game).filter(Game.slug == slug).first()
    if not game:
        game = Game(slug=slug, name=slug.replace("-", " ").title())
        db.add(game)
    game.zetheta_client_id = client_id
    game.play_url = f"https://{slug}.example"
    db.commit()
    return game


def _link(db, username, sub):
    user = db.query(User).filter(User.username == username).first()
    user.zetheta_sub = sub
    db.commit()


def _attempt(db, sub, score, when, client_id="zt_escape", rid=None):
    db.add(GameAttempt(zetheta_result_id=rid or f"r-{sub}-{score}-{when.timestamp()}", zetheta_sub=sub, client_id=client_id,
                       activity="Escape Theta", score=score, max_score=100, completed=True, occurred_at=when))
    db.commit()


def test_round_one_as_game_round_ranks_teams_and_blocks_submissions(db, auth_client, participant_client, second_participant):
    _game(db)
    hid, ps_id, (t1, t2) = _setup(auth_client, participant_client, second_participant)

    r = auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"kind": "game", "game_slugs": []})
    assert r.status_code == 400  # a game round needs a game
    r = auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"kind": "game", "game_slugs": ["nope"]})
    assert r.status_code == 400
    r = auth_client.put(f"/api/hackathons/{hid}/rounds/1",
                        json={"kind": "game", "game_slugs": ["escape-theta"], "attempt_rule": "best"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["kind"] == "game" and body["games"][0]["slug"] == "escape-theta" and body["games"][0]["available"]
    assert body["window_start"]  # the hackathon's start

    # Nothing to submit in a game round.
    r = _submit(participant_client, t1, ps_id)
    assert r.status_code == 400 and "game round" in r.json()["detail"]

    _link(db, "participant", "sub-p1")
    _link(db, "participant2", "sub-p2")
    now = datetime.utcnow()
    _attempt(db, "sub-p1", 40, now - timedelta(minutes=30))
    _attempt(db, "sub-p1", 90, now - timedelta(minutes=10))  # best counts
    _attempt(db, "sub-p2", 70, now - timedelta(minutes=20))
    _attempt(db, "sub-p2", 100, now - timedelta(days=3))  # before the hackathon started: ignored

    board = auth_client.get(f"/api/leaderboard/{hid}?round=1").json()
    assert [(e["team_id"], e["total_score"], e["kind"]) for e in board] == [(t1, 900, "game"), (t2, 700, "game")]
    assert board[0]["members_played"] == 1 and board[0]["submission_id"] is None

    # Teams don't see unpublished results; the member breakdown is staff-only.
    assert participant_client.get(f"/api/leaderboard/{hid}?round=1").json() == []
    assert participant_client.get(f"/api/hackathons/{hid}/rounds/1/game-scores").status_code == 403
    detail = auth_client.get(f"/api/hackathons/{hid}/rounds/1/game-scores").json()
    assert detail["teams"][0]["members"][0]["best_percent"] == {"escape-theta": 90.0}

    # "first" attempt rule: replays don't help.
    auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"attempt_rule": "first"})
    board = auth_client.get(f"/api/leaderboard/{hid}?round=1").json()
    assert [(e["team_id"], e["total_score"]) for e in board] == [(t2, 700), (t1, 400)]


def test_later_game_round_counts_only_shortlisted_teams_after_opening(db, auth_client, participant_client, second_participant):
    _game(db)
    hid, ps_id, (t1, t2) = _setup(auth_client, participant_client, second_participant)
    assert _submit(participant_client, t1, ps_id).status_code == 201

    r = auth_client.post(f"/api/hackathons/{hid}/rounds", json={"name": "Game finals", "kind": "game", "game_slugs": ["escape-theta"]})
    assert r.status_code == 201, r.text
    assert r.json()["kind"] == "game"
    auth_client.put(f"/api/hackathons/{hid}/rounds/2/shortlist", json={"team_ids": [t2]})
    opened = datetime.utcnow()
    r = auth_client.put(f"/api/hackathons/{hid}/rounds/2", json={"published": True})
    assert r.status_code == 200 and r.json()["window_start"]

    _link(db, "participant", "sub-a")
    _link(db, "participant2", "sub-b")
    _attempt(db, "sub-a", 99, opened + timedelta(seconds=5))  # not shortlisted
    _attempt(db, "sub-b", 30, opened - timedelta(hours=1))   # before the round opened
    _attempt(db, "sub-b", 60, opened + timedelta(seconds=5))

    board = auth_client.get(f"/api/leaderboard/{hid}?round=2").json()
    assert [(e["team_id"], e["total_score"]) for e in board] == [(t2, 600)]

    status = participant_client.get(f"/api/hackathons/{hid}/rounds/my-status").json()
    assert status["rounds"][0]["kind"] == "game"


def test_round_with_submissions_cannot_become_a_game_round(db, auth_client, participant_client):
    _game(db)
    hid, ps_id, (t1,) = _setup(auth_client, participant_client)
    assert _submit(participant_client, t1, ps_id).status_code == 201
    r = auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"kind": "game", "game_slugs": ["escape-theta"]})
    assert r.status_code == 400 and "already submitted" in r.json()["detail"]


def test_round_one_game_window_status_progress_and_ties(db, auth_client, participant_client, second_participant):
    _game(db)
    hid, ps_id, (t1, t2) = _setup(auth_client, participant_client, second_participant)
    now = datetime.utcnow()
    closes = now + timedelta(hours=2)
    r = auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={
        "kind": "game", "game_slugs": ["escape-theta"], "submission_deadline": _iso(closes)})
    body = r.json()
    assert r.status_code == 200 and body["game_status"] == "live"
    assert body["window_end"].startswith(closes.strftime("%Y-%m-%dT%H:%M"))
    # Opening after closing is refused.
    r = auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"opens_at": _iso(closes + timedelta(hours=1))})
    assert r.status_code == 400

    _link(db, "participant", "sub-x")
    _link(db, "participant2", "sub-y")
    _attempt(db, "sub-x", 80, now - timedelta(minutes=5))    # finished later
    _attempt(db, "sub-y", 80, now - timedelta(minutes=20))   # same score, finished earlier
    _attempt(db, "sub-y", 100, closes + timedelta(minutes=1))  # after closing: ignored
    board = auth_client.get(f"/api/leaderboard/{hid}?round=1").json()
    assert [e["team_id"] for e in board] == [t2, t1]

    prog = participant_client.get(f"/api/hackathons/{hid}/rounds/1/my-game-progress").json()
    assert prog["taking_part"] and prog["status"] == "live" and prog["team_score"] is None
    me = prog["members"][0]
    assert me["you"] and me["played"] == {"escape-theta": True} and me["percent"] == {"escape-theta": 80.0}

    auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"results_published": True})
    prog = participant_client.get(f"/api/hackathons/{hid}/rounds/1/my-game-progress").json()
    assert prog["team_score"] == 80.0

    # Closed once the window ends.
    auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"submission_deadline": _iso(now - timedelta(minutes=1))})
    assert auth_client.get(f"/api/hackathons/{hid}/rounds").json()[0]["game_status"] == "closed"


# ---------- launch tokens: playing without a separate game login ----------

from urllib.parse import parse_qs, urlparse  # noqa: E402

from jose import jwt as jose_jwt  # noqa: E402


def _launchable(db, admin_client, slug="escape-theta"):
    game = _game(db, slug)
    game.launch_url = f"https://{slug}.example/auth/login?mode=zeckathon"
    db.commit()
    key = admin_client.post(f"/api/games/admin/games/{slug}/api-key").json()["api_key"]
    return game, key


def test_launch_token_and_round_results(db, auth_client, admin_client, participant_client, second_participant):
    game, key = _launchable(db, admin_client)
    hid, ps_id, (t1, t2) = _setup(auth_client, participant_client, second_participant)
    auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"kind": "game", "game_slugs": ["escape-theta"]})
    assert auth_client.get(f"/api/hackathons/{hid}/rounds").json()[0]["games"][0]["launch"] is True

    # Organisers aren't in a team; players are.
    assert auth_client.post("/api/games/launch", json={"hackathon_id": hid, "round": 1, "game": "escape-theta"}).status_code == 403
    r = participant_client.post("/api/games/launch", json={"hackathon_id": hid, "round": 1, "game": "escape-theta"})
    assert r.status_code == 200, r.text
    url = urlparse(r.json()["url"])
    assert url.netloc == "escape-theta.example" and parse_qs(url.query)["mode"] == ["zeckathon"]
    token = parse_qs(url.query)["token"][0]

    # Verify like a game would: JWKS, issuer, audience.
    jwks = participant_client.get("/api/games/launch/jwks.json").json()
    claims = jose_jwt.decode(token, jwks, algorithms=["RS256"], audience="escape-theta", issuer="https://www.zeckathon.com")
    launch_id = r.json()["launch_id"]
    assert claims["jti"] == launch_id and claims["sub"].startswith("zk:")
    assert claims["event"]["id"] == f"zk-h{hid}-r1" and claims["team"]["id"] == t1
    assert claims["results_url"].endswith("/api/games/round-results")

    post = lambda body, k=key: participant_client.post("/api/games/round-results", json=body, headers={"Authorization": f"Bearer {k}"})
    assert post({"launchId": launch_id, "score": 7, "maxScore": 10}, k="zkg_wrong").status_code == 401
    assert post({"launchId": "nope", "score": 7, "maxScore": 10}).status_code == 404
    assert post({"launchId": launch_id, "score": 11, "maxScore": 10}).status_code == 400
    assert post({"launchId": launch_id, "score": 7, "maxScore": 10, "typo": 1}).status_code == 422
    r = post({"launchId": launch_id, "score": 7, "maxScore": 10, "durationSeconds": 300})
    assert r.status_code == 201 and r.json()["status"] == "recorded"
    assert post({"launchId": launch_id, "score": 7, "maxScore": 10}).json()["status"] == "duplicate"

    board = auth_client.get(f"/api/leaderboard/{hid}?round=1").json()
    assert [(e["team_id"], e["total_score"]) for e in board] == [(t1, 700)]
    prog = participant_client.get(f"/api/hackathons/{hid}/rounds/1/my-game-progress").json()
    assert prog["members"][0]["percent"] == {"escape-theta": 70.0}
    # It also shows on the player's own game profile.
    mine = participant_client.get("/api/games/me").json()
    assert next(g for g in mine["games"] if g["slug"] == "escape-theta")["best"]["percent"] == 70.0

    # "First attempt" rounds refuse a second launch once a result is in.
    auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"attempt_rule": "first"})
    r = participant_client.post("/api/games/launch", json={"hackathon_id": hid, "round": 1, "game": "escape-theta"})
    assert r.status_code == 409


def test_launched_result_counts_only_in_its_round_and_closed_rounds_refuse(db, auth_client, admin_client, participant_client):
    game, key = _launchable(db, admin_client)
    hid, ps_id, (t1,) = _setup(auth_client, participant_client)
    auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"kind": "game", "game_slugs": ["escape-theta"]})
    auth_client.post(f"/api/hackathons/{hid}/rounds", json={"kind": "game", "game_slugs": ["escape-theta"]})
    auth_client.put(f"/api/hackathons/{hid}/rounds/2/shortlist", json={"team_ids": [t1]})
    auth_client.put(f"/api/hackathons/{hid}/rounds/2", json={"published": True})

    lid = participant_client.post("/api/games/launch", json={"hackathon_id": hid, "round": 1, "game": "escape-theta"}).json()["launch_id"]
    participant_client.post("/api/games/round-results", json={"launchId": lid, "score": 9, "maxScore": 10},
                            headers={"Authorization": f"Bearer {key}"})
    assert [e["total_score"] for e in auth_client.get(f"/api/leaderboard/{hid}?round=1").json()] == [900]
    assert auth_client.get(f"/api/leaderboard/{hid}?round=2").json() == []

    past = datetime.utcnow() - timedelta(minutes=1)
    auth_client.put(f"/api/hackathons/{hid}/rounds/2", json={"submission_deadline": _iso(past)})
    r = participant_client.post("/api/games/launch", json={"hackathon_id": hid, "round": 2, "game": "escape-theta"})
    assert r.status_code == 403 and "closed" in r.json()["detail"]
    # Non-staff can't issue API keys.
    assert auth_client.post("/api/games/admin/games/escape-theta/api-key").status_code == 403
