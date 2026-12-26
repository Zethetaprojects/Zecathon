"""Employer sharing: asked on Zeckathon with ZeTheta's wording, recorded on ZeTheta, never assumed."""
import uuid

from app.config import settings
from app.models import User
from app.services import zetheta_consent


class R:
    def __init__(self, code):
        self.status_code, self.text = code, ""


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
