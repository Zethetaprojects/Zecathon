"""The data consent form: every required item, optional marketing and cookies, one record per answer."""
from app.models import ConsentRecord, User
from app.services import consent

ALL_REQUIRED = list(consent.REQUIRED_KEYS)


def test_participant_needs_the_form_until_answered(participant_client):
    me = participant_client.get("/api/auth/me").json()
    assert me["consent_needed"] is True and me["consent_version"] is None


def test_staff_do_not_need_the_form(admin_client):
    assert admin_client.get("/api/auth/me").json()["consent_needed"] is False


def test_every_required_item_must_be_ticked(participant_client):
    r = participant_client.post("/api/auth/me/consent", json={"version": consent.CURRENT_VERSION, "accepted": ALL_REQUIRED[:-1]})
    assert r.status_code == 400
    assert participant_client.get("/api/auth/me").json()["consent_needed"] is True


def test_old_version_is_refused(participant_client):
    r = participant_client.post("/api/auth/me/consent", json={"version": "2020-01-01", "accepted": ALL_REQUIRED})
    assert r.status_code == 409


def test_consent_is_recorded_with_optional_choices(participant_client, db):
    r = participant_client.post("/api/auth/me/consent", json={"version": consent.CURRENT_VERSION, "accepted": ALL_REQUIRED + ["cookies"]})
    assert r.status_code == 200, r.text
    me = r.json()
    assert me["consent_needed"] is False and me["consent_version"] == consent.CURRENT_VERSION
    assert me["consent_cookies"] is True and me["consent_marketing"] is False
    assert me["accepted_terms_at"]
    user = db.query(User).filter(User.id == me["id"]).one()
    rec = db.query(ConsentRecord).filter(ConsentRecord.user_id == user.id).one()
    assert rec.items["marketing"] is False and rec.items["cookies"] is True
    assert all(rec.items[k] for k in ALL_REQUIRED)

    # Changing the optional answers later sends the form again and adds a record.
    r = participant_client.post("/api/auth/me/consent", json={"version": consent.CURRENT_VERSION, "accepted": ALL_REQUIRED + ["marketing"]})
    assert r.json()["consent_marketing"] is True and r.json()["consent_cookies"] is False
    assert db.query(ConsentRecord).filter(ConsentRecord.user_id == user.id).count() == 2


def test_a_new_version_asks_again(participant_client, monkeypatch):
    participant_client.post("/api/auth/me/consent", json={"version": consent.CURRENT_VERSION, "accepted": ALL_REQUIRED})
    monkeypatch.setattr(consent, "CURRENT_VERSION", "2099-01-01")
    assert participant_client.get("/api/auth/me").json()["consent_needed"] is True
