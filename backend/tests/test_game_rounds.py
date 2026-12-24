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
    assert claims["return_url"] == f"https://www.zeckathon.com/hackathons/{hid}#round-1"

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


class _FakeEvents:
    """Stands in for a game's events API (POST create, PATCH update)."""

    def __init__(self):
        self.calls, self.fail, self.wrap = [], False, False

    def __call__(self, method, url, json=None, timeout=None, headers=None):
        import httpx
        self.calls.append((method, url, json, headers["Authorization"]))
        if self.fail:
            raise httpx.ConnectError("down")
        answer = {"eventId": "evt_abc123", **(json or {})}
        if self.wrap:  # some games answer {"success": true, "data": {"eventId": …}}
            answer = {"success": True, "data": answer}
        return httpx.Response(201 if method == "POST" else 200, json=answer, request=httpx.Request(method, url))


def test_game_with_events_api_gets_round_created_and_scores_from_facets(db, auth_client, admin_client, participant_client, monkeypatch):
    from app.services import game_events
    fake = _FakeEvents()
    monkeypatch.setattr(game_events.httpx, "request", fake)
    game, key = _launchable(db, admin_client)
    r = admin_client.put("/api/games/admin/games/escape-theta", json={
        "events_url": "https://escape-theta.example/api/events/external",
        "score_facets": ["fluidReasoning", "p2Accuracy", " ", "fluidReasoning"]})
    assert r.status_code == 200 and r.json()["score_facets"] == ["fluidReasoning", "p2Accuracy"]
    hid, ps_id, (t1,) = _setup(auth_client, participant_client)
    auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"kind": "game", "game_slugs": ["escape-theta"], "attempt_rule": "first"})
    launch = lambda: participant_client.post("/api/games/launch", json={"hackathon_id": hid, "round": 1, "game": "escape-theta"})

    # No events key yet: the player is told to try later, nothing is sent.
    r = launch()
    assert r.status_code == 503 and fake.calls == []
    ek = admin_client.post("/api/games/admin/games/escape-theta/events-key").json()["events_key"]
    assert ek.startswith("zkp_")
    listed = {g["slug"]: g for g in admin_client.get("/api/games/admin/games").json()}
    assert listed["escape-theta"]["events_key_hint"] == ek[-4:]

    r = launch()
    assert r.status_code == 200, r.text
    method, url, body, auth = fake.calls[0]
    assert (method, url, auth) == ("POST", "https://escape-theta.example/api/events/external", f"Bearer {ek}")
    assert body["externalRoundId"] == f"zk-h{hid}-r1" and body["attemptRule"] == "best"
    assert body["config"] == {"maxAttemptsPerPlayer": 1} and body["endsAt"].endswith("Z")
    token = parse_qs(urlparse(r.json()["url"]).query)["token"][0]
    claims = jose_jwt.get_unverified_claims(token)
    assert claims["event"]["id"] == "evt_abc123" and claims["event"]["external_round_id"] == f"zk-h{hid}-r1"

    # Facets give the score when the game's own score isn't final (it sends 0).
    facets = {"fluidReasoning": {"score": 0.9, "scale": "ratio"}, "p2Accuracy": {"score": 0.7, "scale": "ratio"},
              "p2MaxStreak": {"score": 9, "scale": "raw"}}
    r = participant_client.post("/api/games/round-results", headers={"Authorization": f"Bearer {key}"}, json={
        "launchId": r.json()["launch_id"], "score": 0, "maxScore": 100, "completed": True,
        "occurredAt": datetime.utcnow().isoformat(timespec="milliseconds") + "Z",
        "activity": "Escape Thea — Round 1", "data": {"game": "psychometric-ar-game", "facets": facets}})
    assert r.status_code == 201, r.text
    attempt = db.get(GameAttempt, r.json()["id"])
    assert attempt.percent == 80.0 and attempt.data["reported"] == {"score": 0, "maxScore": 100}
    assert [e["total_score"] for e in auth_client.get(f"/api/leaderboard/{hid}?round=1").json()] == [800]

    # Saving the round sends changes straight away: the new deadline, and the first-attempt limit lifted.
    r = auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"attempt_rule": "best",
                                                                  "submission_deadline": _iso(datetime.utcnow() + timedelta(days=2))})
    assert r.json()["game_sync"] == [{"slug": "escape-theta", "name": "Escape Theta", "ok": True,
                                      "message": "Round ready on Escape Theta", "event_id": "evt_abc123"}]
    method, url, body, _ = fake.calls[-1]
    assert method == "PATCH" and url.endswith("/evt_abc123") and len(fake.calls) == 2
    assert body["config"] == {"maxAttemptsPerPlayer": None} and body["endsAt"].endswith("Z")
    assert launch().status_code == 200 and len(fake.calls) == 2  # unchanged: no call
    # A game that is down: the save still works and says so; launches wait until it is back.
    fake.fail = True
    r = auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"submission_deadline": _iso(datetime.utcnow() + timedelta(days=3))})
    assert r.status_code == 200 and r.json()["game_sync"][0]["ok"] is False
    assert launch().status_code == 503


def test_round_settings_are_sent_only_as_the_game_accepts_them(db, auth_client, admin_client, participant_client, monkeypatch):
    """Prompt Wars: time per match is set per round (60-600 s), unknown fields get a 422, so
    maxAttemptsPerPlayer is never sent to it."""
    from app.services import game_events
    fake = _FakeEvents()
    monkeypatch.setattr(game_events.httpx, "request", fake)
    _launchable(db, admin_client)
    r = admin_client.put("/api/games/admin/games/escape-theta", json={
        "events_url": "https://pwg.example/api/events/external",
        "event_options": [{"key": "timeLimitSeconds", "label": "Time per match (seconds)", "min": 60, "max": 600, "default": 300}]})
    assert r.status_code == 200 and r.json()["event_options"][0]["max"] == 600
    admin_client.post("/api/games/admin/games/escape-theta/events-key")
    listed = {g["slug"]: g for g in auth_client.get("/api/games").json()}
    assert listed["escape-theta"]["round_settings"][0]["key"] == "timeLimitSeconds"
    hid, ps_id, (t1,) = _setup(auth_client, participant_client)
    put = lambda body: auth_client.put(f"/api/hackathons/{hid}/rounds/1", json=body)

    # Out of range, not a number, or a setting the game doesn't have: refused, nothing sent.
    for bad in ({"timeLimitSeconds": 30}, {"timeLimitSeconds": "long"}, {"roundCount": 3}):
        r = put({"kind": "game", "game_slugs": ["escape-theta"], "game_settings": {"escape-theta": bad}})
        assert r.status_code == 400, (bad, r.text)
    assert fake.calls == []

    # Saved with 8 minutes and first-attempt-only: created at once, with only the time limit.
    r = put({"kind": "game", "game_slugs": ["escape-theta"], "attempt_rule": "first",
             "game_settings": {"escape-theta": {"timeLimitSeconds": 480}, "not-in-round": {"x": 1}}})
    assert r.status_code == 200, r.text
    assert r.json()["game_settings"] == {"escape-theta": {"timeLimitSeconds": 480}} and r.json()["game_sync"][0]["ok"]
    assert r.json()["games"][0]["settings"][0]["default"] == 300
    method, _, body, _ = fake.calls[0]
    assert method == "POST" and body["config"] == {"timeLimitSeconds": 480}
    assert set(body) == {"externalRoundId", "name", "endsAt", "attemptRule", "config"}

    # Changed: PATCH with the new time only. Cleared: back to the game's default.
    put({"game_settings": {"escape-theta": {"timeLimitSeconds": 120}}})
    assert fake.calls[-1][0] == "PATCH" and fake.calls[-1][2] == {"config": {"timeLimitSeconds": 120}}
    put({"game_settings": {}})
    assert fake.calls[-1][2] == {"config": {"timeLimitSeconds": 300}}
    calls = len(fake.calls)
    put({"name": "Games"})  # renamed: the name goes, nothing else
    assert len(fake.calls) == calls + 1 and set(fake.calls[-1][2]) == {"name", "endsAt"}
    # Participants don't see the settings.
    pub = participant_client.get(f"/api/hackathons/public/{hid}/rounds").json()[0]
    assert pub.get("game_settings") in ({}, None) and pub["games"][0]["settings"] == []


def test_event_id_wrapped_in_data_is_accepted(db, auth_client, admin_client, participant_client, monkeypatch):
    from app.services import game_events
    fake = _FakeEvents()
    fake.wrap = True
    monkeypatch.setattr(game_events.httpx, "request", fake)
    _launchable(db, admin_client)
    admin_client.put("/api/games/admin/games/escape-theta", json={"events_url": "https://escape-theta.example/api/events/external"})
    admin_client.post("/api/games/admin/games/escape-theta/events-key")
    hid, ps_id, (t1,) = _setup(auth_client, participant_client)
    auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"kind": "game", "game_slugs": ["escape-theta"]})
    r = participant_client.post("/api/games/launch", json={"hackathon_id": hid, "round": 1, "game": "escape-theta"})
    assert r.status_code == 200, r.text
    token = parse_qs(urlparse(r.json()["url"]).query)["token"][0]
    assert jose_jwt.get_unverified_claims(token)["event"]["id"] == "evt_abc123"


def test_launched_results_are_copied_to_the_players_zetheta_account(db, auth_client, admin_client, participant_client, monkeypatch):
    import httpx
    from app.config import settings
    from app.services import zetheta_export
    sent, answer = [], {"status": 201}

    def fake_post(url, json=None, timeout=None, auth=None):
        sent.append((url, json, auth))
        if answer["status"] is None:
            raise httpx.ConnectError("down")
        return httpx.Response(answer["status"], json={}, request=httpx.Request("POST", url))

    monkeypatch.setattr(zetheta_export.httpx, "post", fake_post)
    for k, v in {"zetheta_issuer": "https://zt.example", "zetheta_client_id": "zt_zeck", "zetheta_client_secret": "zts_x"}.items():
        monkeypatch.setattr(settings, k, v)
    game, key = _launchable(db, admin_client)  # its ZeTheta client id is zt_escape
    hid, ps_id, (t1,) = _setup(auth_client, participant_client)
    auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"kind": "game", "game_slugs": ["escape-theta"]})
    lid = participant_client.post("/api/games/launch", json={"hackathon_id": hid, "round": 1, "game": "escape-theta"}).json()["launch_id"]
    rid = participant_client.post("/api/games/round-results", headers={"Authorization": f"Bearer {key}"}, json={
        "launchId": lid, "score": 6, "maxScore": 10, "durationSeconds": 200, "data": {"facets": {"x": {"score": 1, "scale": "raw"}}}}).json()["id"]
    attempt = db.get(GameAttempt, rid)

    # Not linked to ZeTheta: nothing is sent, it waits.
    assert zetheta_export.export_attempt(db, attempt) == "waiting" and sent == []
    user = db.get(User, attempt.user_id)
    user.zetheta_sub = "4f1c2d3e-0000-4000-8000-000000000001"
    db.commit()

    # ZeTheta down: kept for later.
    answer["status"] = None
    assert zetheta_export.export_pending(db, user_id=user.id) == 0 and attempt.zetheta_exported_at is None
    answer["status"] = 201
    assert zetheta_export.export_pending(db, user_id=user.id) == 1
    url, body, auth = sent[-1]
    assert url == "https://zt.example/api/v1/results/import" and auth == ("zt_zeck", "zts_x")
    assert body["sub"] == user.zetheta_sub and body["game"] == "zt_escape"
    r = body["result"]
    assert (r["score"], r["maxScore"], r["durationSeconds"], r["completed"]) == (6, 10, 200, True)
    assert r["externalId"] == attempt.zetheta_result_id and r["occurredAt"].endswith("Z")
    assert r["activity"].startswith("Escape Theta — ") and "Round 1" in r["activity"]
    comp = r["data"]["competition"]
    assert comp["platform"] == "zeckathon" and comp["round"] == 1 and comp["team"]["id"] == t1 and comp["hackathonId"] == hid
    assert r["data"]["facets"]["x"]["score"] == 1
    # Sent once only.
    assert zetheta_export.export_pending(db, user_id=user.id) == 0 and len(sent) == 2


def test_players_see_how_each_game_is_scored(db, auth_client, admin_client, participant_client):
    _game(db)
    admin_client.put("/api/games/admin/games/escape-theta", json={
        "score_facets": ["fluidReasoning", "visualSpatialMemory"], "scoring_note": "Five puzzles."})
    hid, ps_id, _ = _setup(auth_client, participant_client)
    auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"kind": "game", "game_slugs": ["escape-theta"]})
    scoring = participant_client.get(f"/api/hackathons/{hid}/rounds").json()[0]["games"][0]["scoring"]
    assert scoring == {"method": "facets", "note": "Five puzzles.", "facets": [
        {"key": "fluidReasoning", "label": "Fluid reasoning"}, {"key": "visualSpatialMemory", "label": "Visual spatial memory"}]}
    listed = {g["slug"]: g for g in participant_client.get("/api/games").json()}
    assert listed["escape-theta"]["scoring"]["method"] == "facets"
    admin_client.put("/api/games/admin/games/escape-theta", json={"score_facets": [], "scoring_note": ""})
    listed = {g["slug"]: g for g in participant_client.get("/api/games").json()}
    assert listed["escape-theta"]["scoring"] == {"method": "score", "facets": [], "note": None}


def test_practice_results_of_a_launchable_game_never_count_in_a_round(db, auth_client, admin_client, participant_client):
    game, key = _launchable(db, admin_client)  # ZeTheta client id zt_escape
    hid, ps_id, (t1,) = _setup(auth_client, participant_client)
    auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"kind": "game", "game_slugs": ["escape-theta"]})
    _link(db, "participant", "zt-sub-p")
    # Played on its own during the round (reported by ZeTheta): practice, not the competition.
    _attempt(db, "zt-sub-p", 95, datetime.utcnow())
    assert auth_client.get(f"/api/leaderboard/{hid}?round=1").json() == []
    lid = participant_client.post("/api/games/launch", json={"hackathon_id": hid, "round": 1, "game": "escape-theta"}).json()["launch_id"]
    participant_client.post("/api/games/round-results", json={"launchId": lid, "score": 4, "maxScore": 10},
                            headers={"Authorization": f"Bearer {key}"})
    assert [e["total_score"] for e in auth_client.get(f"/api/leaderboard/{hid}?round=1").json()] == [400]
