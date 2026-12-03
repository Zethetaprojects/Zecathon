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
