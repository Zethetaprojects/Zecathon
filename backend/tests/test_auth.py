from tests.conftest import register_user


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_password_login_for_existing_accounts(client):
    r = register_user(client, {"accept_terms": True, 
        "username": "alice",
        "email": "alice@example.com",
        "password": "Secret123!"
    })
    assert r.status_code == 201
    data = r.json()
    assert data["username"] == "alice"

    r = client.post("/api/auth/login", data={
        "username": "alice",
        "password": "Secret123!"
    })
    assert r.status_code == 200
    token = r.json()["access_token"]
    assert token

    r = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200
    assert r.json()["email"] == "alice@example.com"


def test_login_wrong_password(client):
    register_user(client, {"accept_terms": True, 
        "username": "alice",
        "email": "alice@example.com",
        "password": "Secret123!"
    })
    r = client.post("/api/auth/login", data={"username": "alice", "password": "wrong"})
    assert r.status_code == 400


def test_public_registration_is_closed(client):
    """Accounts are created by signing in with ZeTheta, so there is one account everywhere."""
    for role in (None, "organizer", "admin"):
        body = {"accept_terms": True, "username": "newbie", "email": "newbie@example.com", "password": "Secret123!"}
        if role:
            body["role"] = role
        r = client.post("/api/auth/register", json=body)
        assert r.status_code == 410 and "ZeTheta" in r.json()["detail"]


def test_superadmin_can_access_stats(superadmin_client):
    r = superadmin_client.get("/api/auth/admin/stats")
    assert r.status_code == 200
    data = r.json()
    assert "users" in data
    assert "hackathons" in data


def test_admin_cannot_access_stats(admin_client):
    r = admin_client.get("/api/auth/admin/stats")
    assert r.status_code == 403


def test_superadmin_can_create_admin(superadmin_client):
    r = superadmin_client.post("/api/auth/admin/users", json={
        "username": "newadmin",
        "email": "newadmin@example.com",
        "password": "Secret123!",
        "role": "admin"
    })
    assert r.status_code == 201
    assert r.json()["role"] == "admin"


def test_admin_cannot_create_superadmin(admin_client):
    r = admin_client.post("/api/auth/admin/users", json={
        "username": "attemptedsuper",
        "email": "attemptedsuper@example.com",
        "password": "Secret123!",
        "role": "superadmin"
    })
    assert r.status_code == 403


def test_admin_cannot_promote_user_to_superadmin(admin_client, db):
    # create a participant user via regular registration
    r = register_user(admin_client, {"accept_terms": True, 
        "username": "promoteme",
        "email": "promoteme@example.com",
        "password": "Secret123!"
    })
    assert r.status_code == 201
    user_id = r.json()["id"]
    r = admin_client.put(f"/api/auth/users/{user_id}/role", json={"role": "superadmin"})
    assert r.status_code == 403


def test_superadmin_can_manage_admin_role(superadmin_client, admin_client, db):
    # admin_client is an admin user; superadmin demotes them to organizer
    r = superadmin_client.get("/api/auth/me")
    super_id = r.json()["id"]
    r = admin_client.get("/api/auth/me")
    admin_id = r.json()["id"]
    r = superadmin_client.put(f"/api/auth/users/{admin_id}/role", json={"role": "organizer"})
    assert r.status_code == 200
    assert r.json()["role"] == "organizer"


def test_admin_creates_staff_with_a_temporary_password_that_must_be_changed(admin_client, client):
    r = admin_client.post("/api/auth/admin/users", json={"username": "judge_ana", "email": "Ana@Example.com", "role": "judge"})
    assert r.status_code == 201, r.text
    body = r.json()
    temp = body["temp_password"]
    assert temp and body["must_change_password"] is True and body["email"] == "ana@example.com"

    token = client.post("/api/auth/login", data={"username": "judge_ana", "password": temp}).json()["access_token"]
    h = {"Authorization": f"Bearer {token}"}
    assert client.get("/api/auth/me", headers=h).json()["must_change_password"] is True
    # Nothing else works until the password is changed.
    assert client.get("/api/teams", params={"hackathon_id": 1}, headers=h).status_code == 403

    bad = client.put("/api/auth/me/password", headers=h, json={"current_password": "nope", "new_password": "N3w-pass!"})
    assert bad.status_code == 400
    same = client.put("/api/auth/me/password", headers=h, json={"current_password": temp, "new_password": temp})
    assert same.status_code == 400
    weak = client.put("/api/auth/me/password", headers=h, json={"current_password": temp, "new_password": "short"})
    assert weak.status_code == 422
    ok = client.put("/api/auth/me/password", headers=h, json={"current_password": temp, "new_password": "N3w-pass!"})
    assert ok.status_code == 200 and ok.json()["must_change_password"] is False
    assert client.post("/api/auth/login", data={"username": "judge_ana", "password": temp}).status_code == 400
    assert client.post("/api/auth/login", data={"username": "judge_ana", "password": "N3w-pass!"}).status_code == 200

    # A reset gives a new temporary password and asks for a change again.
    uid = body["id"]
    r = admin_client.put(f"/api/auth/admin/users/{uid}/password", json={})
    assert r.status_code == 200 and r.json()["temp_password"] and r.json()["must_change_password"] is True


def test_linked_participants_change_their_password_on_zetheta(participant_client, db):
    from app.models import User
    user = db.query(User).filter(User.username == "participant").first()
    user.zetheta_sub = "zt-sub-1"
    db.commit()
    r = participant_client.put("/api/auth/me/password", json={"current_password": "Secret123!", "new_password": "N3w-pass!"})
    assert r.status_code == 400 and "ZeTheta" in r.json()["detail"]


def test_admin_signups_counts_today_and_hides_from_participants(db, admin_client, participant_client):
    import datetime as dt
    from app.models import User
    old = User(username="old1", email="old1@example.com", hashed_password="!", created_at=dt.datetime.utcnow() - dt.timedelta(days=3))
    merged = User(username="dup1", email="dup1@example.com", hashed_password="!", merged_into_id=1)
    db.add_all([old, merged])
    db.commit()
    r = admin_client.get("/api/auth/admin/signups")
    assert r.status_code == 200, r.text
    body = r.json()
    names = [u["username"] for u in body["today_users"]]
    assert "dup1" not in names and "old1" not in names
    assert body["today"] == len(body["today_users"]) and body["today"] >= 2  # the test's own accounts
    assert body["last_7_days"] >= body["today"] + 1 and len(body["daily"]) == 14
    assert body["daily"][-1]["count"] == body["today"]
    assert participant_client.get("/api/auth/admin/signups").status_code == 403
