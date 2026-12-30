"""Employer sharing: asked on Zeckathon with ZeTheta's wording, recorded on ZeTheta, never assumed."""
import uuid

from app.config import settings
from app.models import User
from app.services import zetheta_consent


import pytest


class R:
    def __init__(self, code, body=None):
        self.status_code, self.text, self._body = code, "", body

    def json(self):
        return self._body


@pytest.fixture(autouse=True)
def _fresh_questions():
    zetheta_consent._CACHE.update(until=0.0, questions=None)
    yield
    zetheta_consent._CACHE.update(until=0.0, questions=None)


def test_not_answered_by_default(participant_client):
    r = participant_client.get("/api/auth/me/employer-sharing")
    assert r.status_code == 200
    body = r.json()
    assert body["answer"] is None and body["version"] == "2026-12-08"
    assert [q["key"] for q in body["questions"]] == [zetheta_consent.SHARING_KEY, zetheta_consent.ATTRIBUTION_KEY]


def test_answer_is_recorded_on_zetheta(participant_client, db, monkeypatch):
    monkeypatch.setattr(settings, "zetheta_issuer", "https://zt.test")
    monkeypatch.setattr(settings, "zetheta_client_id", "zt_x")
    monkeypatch.setattr(settings, "zetheta_client_secret", "zts_x")
    calls = []
    monkeypatch.setattr(zetheta_consent.httpx, "post", lambda url, **kw: calls.append((url, kw)) or R(200))
    monkeypatch.setattr(zetheta_consent.httpx, "get", lambda url, **kw: R(503))  # ZeTheta can't say: built-in wording
    monkeypatch.setattr(zetheta_consent, "push_in_background", lambda uid: None)  # tests share one session

    user = db.query(User).filter(User.username == "participant").first()
    r = participant_client.put("/api/auth/me/employer-sharing", json={"share": True})
    assert r.status_code == 200 and r.json()["employer_sharing"] is True
    # not linked to ZeTheta yet: nothing to send
    assert zetheta_consent.push(db, user) == "waiting" and calls == []

    user.zetheta_sub = str(uuid.uuid4())
    db.commit()
    assert zetheta_consent.push(db, user) == "sent"
    url, kw = calls[0]
    assert url == "https://zt.test/api/v1/consent/import"
    assert kw["json"]["answers"] == {zetheta_consent.SHARING_KEY: True, zetheta_consent.ATTRIBUTION_KEY: True}
    assert kw["json"]["version"] == "2026-12-08" and kw["json"]["sub"] == user.zetheta_sub
    # already recorded: not sent twice
    assert zetheta_consent.push(db, user) == "sent" and len(calls) == 1

    # changing the answer sends it again
    participant_client.put("/api/auth/me/employer-sharing", json={"share": False})
    db.refresh(user)
    assert zetheta_consent.push(db, user) == "sent"
    assert calls[1][1]["json"]["answers"][zetheta_consent.SHARING_KEY] is False


def test_new_zetheta_wording_is_shown_and_sent_per_version(participant_client, db, monkeypatch):
    """When ZeTheta changes a wording, Zeckathon shows the new sentence and records it under its version."""
    monkeypatch.setattr(settings, "zetheta_issuer", "https://zt.test")
    monkeypatch.setattr(settings, "zetheta_client_id", "zt_x")
    monkeypatch.setattr(settings, "zetheta_client_secret", "zts_x")
    new = "I consent to sharing my profile and CV with potential employers and project partners who are recruiting through Zetheta's platform or seeking talent."
    questions = [{"key": zetheta_consent.SHARING_KEY, "version": "2026-12-30", "label": new},
                 {"key": zetheta_consent.ATTRIBUTION_KEY, "version": "2026-12-08", "label": "Attribution wording"}]
    monkeypatch.setattr(zetheta_consent.httpx, "get", lambda url, **kw: R(200, {"questions": questions}))
    calls = []
    monkeypatch.setattr(zetheta_consent.httpx, "post", lambda url, **kw: calls.append(kw["json"]) or R(200))
    monkeypatch.setattr(zetheta_consent, "push_in_background", lambda uid: None)

    body = participant_client.get("/api/auth/me/employer-sharing").json()
    assert body["questions"][0]["label"] == new
    participant_client.put("/api/auth/me/employer-sharing", json={"share": True})
    user = db.query(User).filter(User.username == "participant").first()
    db.refresh(user)
    assert zetheta_consent.versions_by_key(user.employer_sharing_version) == {
        zetheta_consent.SHARING_KEY: "2026-12-30", zetheta_consent.ATTRIBUTION_KEY: "2026-12-08"}
    user.zetheta_sub = str(uuid.uuid4())
    db.commit()
    assert zetheta_consent.push(db, user) == "sent"
    assert sorted((c["version"], list(c["answers"])) for c in calls) == [
        ("2026-12-08", [zetheta_consent.ATTRIBUTION_KEY]), ("2026-12-30", [zetheta_consent.SHARING_KEY])]
    # an answer stored before (one plain version) still covers both questions
    assert zetheta_consent.versions_by_key("2026-12-08") == {k: "2026-12-08" for k in zetheta_consent.KEYS}
