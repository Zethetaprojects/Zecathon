"""AI interview rounds (ZIOS assessment mode), against a fake ZIOS."""
import hashlib
import hmac
import json
import time

import httpx
import pytest

from app.config import settings
from app.models import InterviewInvite
from tests.test_rounds import _setup, _submit, second_participant  # noqa: F401  (fixture)

PS = "Build a marketplace where small farmers sell produce to restaurants, with reservations and delivery slots."


class FakeZios:
    """Just enough of the ZIOS partner API, recording every call."""

    def __init__(self):
        self.calls = []
        self.assessments = {}
        self.interviews = {}
        self.n = 0

    def _id(self, prefix):
        self.n += 1
        return f"{prefix}-{self.n}"

    def request(self, method, url, json=None, params=None, timeout=None, headers=None):
        path = url.split("://", 1)[1].split("/", 1)[1]
        path = "/" + path
        self.calls.append((method, path, json, params, headers))
        assert headers["Authorization"] == "Bearer zios_test_abc"
        body, status = self.route(method, path, json or {}, params or {})
        return httpx.Response(status, json=body) if body is not None else httpx.Response(status)

    def route(self, method, path, body, params):
        parts = path.strip("/").split("/")[1:]  # drop v1
        if method == "POST" and parts == ["assessments"]:
            for a in self.assessments.values():
                if a["info"]["external_ref"] == body["external_ref"]:
                    return {"assessment": a["info"]}, 200
            aid = self._id("asm")
            info = {"id": aid, "external_ref": body["external_ref"], "status": "generating", "test_mode": True,
                    "config": {"set_count": body["set_count"], "questions_per_set": body["questions_per_set"],
                               "time_limit_min": body["time_limit_min"], "points_per_question": 25}}
            self.assessments[aid] = {"info": info, "sets": []}
            return {"assessment": info}, 202
        if parts[0] == "assessments" and len(parts) >= 2:
            a = self.assessments.get(parts[1])
            if not a:
                return {"statusCode": 404, "code": "ASSESSMENT_NOT_FOUND", "message": "nope"}, 404
            if method == "GET" and len(parts) == 2:
                return {"assessment": a["info"], "sets": a["sets"]}, 200
            if parts[2:] == ["publish"]:
                bad = [s for s in a["sets"] if sum(r["points"] for q in s["questions"] for r in q["rubric"]) % 25]
                if bad:
                    return {"statusCode": 422, "code": "PUBLISH_VALIDATION_FAILED", "message": "x",
                            "sets": [{"kitId": bad[0]["kit_id"], "setLabel": bad[0]["set_label"], "errors": ["q1: 20 of 25"]}]}, 422
                for s in a["sets"]:
                    s["status"], s["latest_version"] = "published", 1
                return {"assessment": a["info"], "sets": a["sets"]}, 200
            if parts[2:] == ["results"]:
                rows = [{"interview_id": i, "external_ref": v["ref"], "total": v.get("total"), "max_total": 100,
                         "scoring_status": v.get("scoring", "not_requested"), "flag_count": 1}
                        for i, v in self.interviews.items()]
                return {"data": rows, "next_cursor": None}, 200
        if parts[0] == "kits":
            kit = parts[1]
            if method == "PATCH" and parts[2] == "questions":
                return {"question": {"id": parts[3], **body}}, 200
            return {"ok": kit}, 200
        if method == "POST" and parts == ["interviews"]:
            for iid, v in self.interviews.items():
                if v["ref"] == body["candidate"]["external_ref"] and v["kit"] == body["kit_id"]:
                    return {"interview_id": iid, "invite_link": None, "idempotent_replay": True}, 201
            iid = self._id("int")
            self.interviews[iid] = {"ref": body["candidate"]["external_ref"], "kit": body["kit_id"], "status": "invited",
                                    "body": body}
            return {"interview_id": iid, "invite_link": f"https://interview.example/?token={iid}", "status": "invited",
                    "expires_at": "2030-01-01T00:00:00.000Z"}, 201
        if parts[0] == "interviews" and method == "GET" and len(parts) == 1:
            rows = [{"id": i, "status": v["status"], "completed_at": None, "created_at": "2026-12-01T00:00:00Z"}
                    for i, v in self.interviews.items()]
            return {"data": rows, "next_cursor": None}, 200
        if parts[0] == "interviews" and parts[2:] == ["reissue"]:
            return {"invite_link": f"https://interview.example/?token={parts[1]}-again", "expires_at": "2030-02-01T00:00:00Z"}, 200
        if parts[0] == "interviews" and parts[2:] == ["result"]:
            return {"interview_id": parts[1], "total": 81, "max_total": 100, "stages": {"scoring": "completed"},
                    "integrity": {"counts": {"total": 2}}, "questions": []}, 200
        if parts[0] == "interviews" and parts[2:] == ["evaluation"]:
            return {"interview_id": parts[1], "stages": {"scoring": "completed"}, "runs": []}, 200
        if method == "POST" and parts == ["evaluations"]:
            ids = body.get("interview_ids") or [i for i, v in self.interviews.items() if v["status"] == "completed"]
            return {"evaluation_id": "ev-1", "runs": [{"interview_id": i, "run_id": f"r-{i}", "status": "queued"} for i in ids],
                    "skipped": [], "credits_charged": 0}, 202
        if method == "GET" and parts == ["credits"]:
            return {"balance": 100, "prices": {"eval_scoring": 1, "eval_transcription": 1, "eval_behaviour": 1}}, 200
        return {"statusCode": 404, "code": "NOT_FOUND", "message": path}, 404

    def draft(self, aid, sets=2):
        a = self.assessments[aid]
        a["info"]["status"] = "drafted"
        a["sets"] = [{"kit_id": f"kit-{aid}-{i}", "set_label": f"Set {'AB'[i]}", "status": "draft",
                      "questions": [{"id": f"q{i}", "prompt": "Why?", "rubric": [{"id": "r1", "text": "Says why", "points": 25}]}]}
                     for i in range(sets)]


@pytest.fixture
def fake_zios(monkeypatch):
    fake = FakeZios()
    monkeypatch.setattr(settings, "zios_api", "https://zios.example")
    monkeypatch.setattr(settings, "zios_key", "zios_test_abc")
    monkeypatch.setattr(settings, "zios_webhook_secret", "whsec_test")
    monkeypatch.setattr("app.services.zios.httpx.request", fake.request)
    return fake


def _sign(body: bytes, secret="whsec_test", t=None):
    t = t or int(time.time())
    sig = hmac.new(secret.encode(), f"{t}.".encode() + body, hashlib.sha256).hexdigest()
    return {"x-zios-signature": f"t={t},v1={sig}", "content-type": "application/json"}


def _hook(client, event, data, delivery):
    raw = json.dumps({"id": delivery, "event": event, "test": True, "data": data}).encode()
    return client.post("/api/zios/webhook", content=raw, headers=_sign(raw))


def _interview_round(owner, participant, second):
    hid, ps_id, teams = _setup(owner, participant, second)
    r = owner.put(f"/api/hackathons/{hid}/rounds/1", json={"kind": "interview"})
    assert r.status_code == 200, r.text
    assert r.json()["kind"] == "interview" and r.json()["interview"] is None and r.json()["game_status"] == "live"
    return hid, ps_id, teams


def test_off_without_settings(auth_client, participant_client, second_participant, monkeypatch):
    monkeypatch.setattr(settings, "zios_api", "")
    hid, _, _ = _interview_round(auth_client, participant_client, second_participant)
    state = auth_client.get(f"/api/hackathons/{hid}/rounds/1/interview").json()
    assert state["configured"] is False and state["assessment"] is None
    r = auth_client.post(f"/api/hackathons/{hid}/rounds/1/interview", json={"title": "T", "problem_statement": PS})
    assert r.status_code == 503
    me = participant_client.get(f"/api/hackathons/{hid}/rounds/1/interview/me").json()
    assert me["can_start"] is False and "preparing" in me["reason"]


def test_full_journey(db, auth_client, participant_client, second_participant, fake_zios):
    hid, ps_id, (t1, t2) = _interview_round(auth_client, participant_client, second_participant)

    # Nothing to submit in an interview round.
    r = _submit(participant_client, t1, ps_id)
    assert r.status_code == 400 and "interview round" in r.json()["detail"]

    # Participants can't author, and can't start before the questions are published.
    assert participant_client.post(f"/api/hackathons/{hid}/rounds/1/interview",
                                   json={"title": "T", "problem_statement": PS}).status_code == 403
    assert participant_client.post(f"/api/hackathons/{hid}/rounds/1/interview/me/start").status_code == 409

    r = auth_client.post(f"/api/hackathons/{hid}/rounds/1/interview",
                         json={"title": "Farm market", "problem_statement": PS, "set_count": 2, "time_limit_min": 20})
    assert r.status_code == 201, r.text
    aid = r.json()["zios_id"]
    sent = fake_zios.calls[-1][2]
    assert sent["external_ref"] == f"zk-h{hid}-r1" and sent["event_ref"] == f"zk-h{hid}" and "instructions" not in sent
    assert auth_client.post(f"/api/hackathons/{hid}/rounds/1/interview",
                            json={"title": "Again", "problem_statement": PS}).status_code == 409

    # Drafted: the webhook moves our copy, and the state shows the sets.
    fake_zios.draft(aid)
    assert _hook(auth_client, "assessment.ready", {"assessment_id": aid, "status": "drafted"}, "d-1").status_code == 204
    state = auth_client.get(f"/api/hackathons/{hid}/rounds/1/interview").json()
    assert state["assessment"]["status"] == "drafted" and [s["set_label"] for s in state["sets"]] == ["Set A", "Set B"]

    # Edits only reach sets of this round's assessment.
    kit = state["sets"][0]["kit_id"]
    r = auth_client.patch(f"/api/hackathons/{hid}/rounds/1/interview/kits/{kit}/questions/q0",
                          json={"prompt": "How?", "rubric": [{"id": "r1", "text": "Says how", "points": 25}]})
    assert r.status_code == 200, r.text
    assert fake_zios.calls[-1][2]["rubric"] == [{"text": "Says how", "points": 25, "id": "r1"}]
    assert auth_client.patch(f"/api/hackathons/{hid}/rounds/1/interview/kits/other-kit/questions/q0",
                             json={"prompt": "x"}).status_code == 404
    assert auth_client.patch(f"/api/hackathons/{hid}/rounds/1/interview/kits/{kit}/questions/q0",
                             json={"surprise": 1}).status_code == 422

    r = auth_client.post(f"/api/hackathons/{hid}/rounds/1/interview/publish")
    assert r.status_code == 200 and r.json()["assessment"]["published"] is True
    rounds = participant_client.get(f"/api/hackathons/{hid}/rounds").json()
    assert rounds[0]["interview"]["published"] is True and rounds[0]["interview"]["time_limit_min"] == 20

    # The participant's link is made on first Start, with our return and callback addresses.
    me = participant_client.get(f"/api/hackathons/{hid}/rounds/1/interview/me").json()
    assert me["can_start"] and me["status"] == "not_started" and me["time_limit_min"] == 20
    r = participant_client.post(f"/api/hackathons/{hid}/rounds/1/interview/me/start")
    assert r.status_code == 200, r.text
    url = r.json()["url"]
    created = fake_zios.calls[-1][2]
    assert created["send_invite"] is False and created["candidate"]["external_ref"].startswith("zk-u")
    assert created["return_url"] == f"https://www.zeckathon.com/hackathons/{hid}#round-1"
    assert created["callback_url"] == "https://www.zeckathon.com/api/zios/webhook"
    assert created["metadata"]["team_id"] == t1
    # Pressing Start again gives the same link, without a second interview.
    assert participant_client.post(f"/api/hackathons/{hid}/rounds/1/interview/me/start").json()["url"] == url
    assert len(fake_zios.interviews) == 1

    # The organiser makes links for everyone else; sets are spread out.
    r = auth_client.post(f"/api/hackathons/{hid}/rounds/1/interview/invite", json={})
    assert r.json() == {"created": 1, "errors": []}
    invites = db.query(InterviewInvite).all()
    assert sorted(i.set_label for i in invites) == ["Set A", "Set B"]

    # Webhooks: bad signatures are refused, deliveries are handled once.
    mine = next(i for i in invites if i.team_id == t1)
    raw = json.dumps({"id": "x", "event": "interview.completed", "data": {"interview_id": mine.zios_interview_id}}).encode()
    assert auth_client.post("/api/zios/webhook", content=raw, headers=_sign(raw, secret="wrong")).status_code == 401
    old = _sign(raw, t=int(time.time()) - 3600)
    assert auth_client.post("/api/zios/webhook", content=raw, headers=old).status_code == 401
    assert _hook(auth_client, "interview.started", {"interview_id": mine.zios_interview_id}, "d-2").status_code == 204
    assert _hook(auth_client, "interview.completed", {"interview_id": mine.zios_interview_id, "reason": "time_expired"},
                 "d-3").status_code == 204
    assert _hook(auth_client, "interview.completed", {"interview_id": mine.zios_interview_id}, "d-3").status_code == 204
    db.refresh(mine)
    assert mine.status == "completed" and mine.time_expired and mine.invite_link is None

    me = participant_client.get(f"/api/hackathons/{hid}/rounds/1/interview/me").json()
    assert me["status"] == "completed" and me["can_start"] is False
    assert participant_client.post(f"/api/hackathons/{hid}/rounds/1/interview/me/start").status_code == 409

    # Evaluate the round, then marks arrive.
    fake_zios.interviews[mine.zios_interview_id]["status"] = "completed"
    r = auth_client.post(f"/api/hackathons/{hid}/rounds/1/interview/evaluate", json={"stages": ["scoring"]})
    assert r.status_code == 202 and r.json()["queued"] == 1
    sent = fake_zios.calls[-1][2]
    assert sent["assessment_id"] == aid and sent["idempotency_key"].startswith("zk-")
    assert auth_client.post(f"/api/hackathons/{hid}/rounds/1/interview/evaluate", json={"stages": ["vibes"]}).status_code == 400
    _hook(auth_client, "evaluation.completed", {"interview_id": mine.zios_interview_id, "stages": {"scoring": "completed"},
                                                "total": 81, "max_total": 100}, "d-4")
    people = auth_client.get(f"/api/hackathons/{hid}/rounds/1/interview/candidates").json()["candidates"]
    done = next(p for p in people if p["team_id"] == t1)
    assert done["total"] == 81 and done["scoring_status"] == "completed"

    # Reconcile from ZIOS (status of the other interview, flags from the ranking).
    fake_zios.interviews[mine.zios_interview_id]["total"] = 81
    people = auth_client.get(f"/api/hackathons/{hid}/rounds/1/interview/candidates?sync=true").json()["candidates"]
    assert next(p for p in people if p["team_id"] == t1)["flag_count"] == 1

    r = auth_client.get(f"/api/hackathons/{hid}/rounds/1/interview/invites/{done['id']}/result")
    assert r.status_code == 200 and r.json()["result"]["total"] == 81
    # Participants never see others' results or links.
    assert participant_client.get(f"/api/hackathons/{hid}/rounds/1/interview/candidates").status_code == 403
    assert participant_client.get(f"/api/hackathons/{hid}/rounds/1/interview/invites/{done['id']}/result").status_code == 403

    # The round can't change type or be removed once people have interviews.
    assert auth_client.put(f"/api/hackathons/{hid}/rounds/1", json={"kind": "submission"}).status_code == 400


def test_publish_errors_are_listed(auth_client, participant_client, second_participant, fake_zios):
    hid, _, _ = _interview_round(auth_client, participant_client, second_participant)
    aid = auth_client.post(f"/api/hackathons/{hid}/rounds/1/interview",
                           json={"title": "T", "problem_statement": PS}).json()["zios_id"]
    fake_zios.draft(aid)
    fake_zios.assessments[aid]["sets"][1]["questions"][0]["rubric"][0]["points"] = 20
    r = auth_client.post(f"/api/hackathons/{hid}/rounds/1/interview/publish")
    assert r.status_code == 422 and r.json()["detail"]["sets"][0]["setLabel"] == "Set B"


def test_failed_draft_can_be_retried(db, auth_client, participant_client, second_participant, fake_zios):
    hid, _, _ = _interview_round(auth_client, participant_client, second_participant)
    aid = auth_client.post(f"/api/hackathons/{hid}/rounds/1/interview",
                           json={"title": "T", "problem_statement": PS}).json()["zios_id"]
    fake_zios.assessments[aid]["info"]["status"] = "failed"
    _hook(auth_client, "assessment.failed", {"assessment_id": aid, "status": "failed", "error": "too vague"}, "f-1")
    r = auth_client.post(f"/api/hackathons/{hid}/rounds/1/interview", json={"title": "T2", "problem_statement": PS})
    assert r.status_code == 201 and r.json()["zios_id"] != aid
    assert fake_zios.calls[-1][2]["external_ref"] == f"zk-h{hid}-r1-2"
