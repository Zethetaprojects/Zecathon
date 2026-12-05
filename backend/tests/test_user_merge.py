from datetime import datetime, timedelta

import pytest

from app.models import GameAttempt, GameLaunch, Game, Hackathon, Team, TeamMember, User, UserRole
from app.routers.zetheta_auth import ZethetaError, _resolve_user
from app.services.user_merge import normalized_email


def _user(db, username, email, name=None, sub=None):
    u = User(username=username, email=email, hashed_password="!x", role=UserRole.participant,
             display_name=name, zetheta_sub=sub, zetheta_issuer="https://zetheta.online" if sub else None)
    db.add(u)
    db.commit()
    return u


def _hackathon(db, owner, name):
    h = Hackathon(name=name, description="d", start_date=datetime.utcnow(),
                  end_date=datetime.utcnow() + timedelta(days=3), created_by=owner.id)
    db.add(h)
    db.commit()
    return h


def _team(db, hackathon, *members):
    t = Team(hackathon_id=hackathon.id, name=f"T{hackathon.id}-{members[0].id}")
    db.add(t)
    db.commit()
    for i, m in enumerate(members):
        db.add(TeamMember(team_id=t.id, user_id=m.id, role="leader" if i == 0 else "member"))
    db.commit()
    return t


def _attempt(db, sub, rid, user=None):
    db.add(GameAttempt(zetheta_result_id=rid, zetheta_sub=sub, client_id="c", activity="a", score=5, max_score=10,
                       occurred_at=datetime.utcnow(), user_id=user.id if user else None))
    db.commit()


def test_normalized_email():
    assert normalized_email(" Rahul.S+test@GoogleMail.com ") == "rahuls@gmail.com"
    assert normalized_email("rahul.s@iitp.ac.in") == "rahul.s@iitp.ac.in"


def test_duplicates_are_listed(db, admin_client, participant_client):
    _user(db, "rahul_s", "rahul.s@gmail.com", "Rahul Sharma")
    _user(db, "rahuls", "RahulS+x@gmail.com")
    _user(db, "rahul_sharma", "rahul.sharma@iitp.ac.in", "rahul  sharma")
    assert participant_client.get("/api/auth/admin/users/duplicates").status_code == 403
    groups = admin_client.get("/api/auth/admin/users/duplicates").json()
    by_reason = {g["reason"]: sorted(u["username"] for u in g["users"]) for g in groups}
    assert by_reason["Same inbox (Gmail dots, +tags or capitals)"] == ["rahul_s", "rahuls"]
    assert by_reason["Same name"] == ["rahul_s", "rahul_sharma"]


def test_merge_moves_everything_and_points_logins_to_the_kept_account(db, admin_client):
    keep = _user(db, "keep", "rahul@iitp.ac.in", "Rahul", sub="sub-keep")
    gone = _user(db, "gone", "rahul.s@gmail.com", sub="sub-gone")
    owner = _user(db, "org", "org@example.com")
    h1, h2 = _hackathon(db, owner, "H1"), _hackathon(db, owner, "H2")
    t1 = _team(db, h1, gone, keep)          # both in the same team
    t2 = _team(db, h2, gone)                # only the removed account
    _attempt(db, "sub-gone", "practice-1")
    _attempt(db, f"zk:{gone.id}", "launched-1", user=gone)
    game = Game(slug="g", name="G")
    db.add(game)
    db.commit()
    db.add(GameLaunch(id="L1", game_id=game.id, user_id=gone.id, hackathon_id=h2.id, round_number=1,
                      expires_at=datetime.utcnow()))
    db.commit()

    r = admin_client.post("/api/auth/admin/users/merge", json={"keep_id": keep.id, "remove_id": gone.id})
    assert r.status_code == 200, r.text
    db.expire_all()
    assert not db.get(User, gone.id).is_active and db.get(User, gone.id).merged_into_id == keep.id
    assert {(m.team_id, m.role) for m in db.query(TeamMember).filter_by(user_id=keep.id)} == {(t1.id, "leader"), (t2.id, "leader")}
    assert db.query(TeamMember).filter_by(user_id=gone.id).count() == 0
    assert {a.zetheta_sub for a in db.query(GameAttempt)} == {"sub-keep", f"zk:{keep.id}"}
    assert db.get(GameLaunch, "L1").user_id == keep.id

    # Signing in with the removed account's ZeTheta id is refused with a pointer to the kept one.
    with pytest.raises(ZethetaError, match=r"ra\*\*\*@iitp\.ac\.in"):
        _resolve_user(db, {"sub": "sub-gone", "email": "rahul.s@gmail.com", "email_verified": True}, None)
    assert _resolve_user(db, {"sub": "sub-keep", "email": "rahul@iitp.ac.in"}, None).id == keep.id


def test_kept_account_takes_over_the_zetheta_link(db, admin_client):
    keep = _user(db, "pw_user", "pw@example.com")
    gone = _user(db, "zt_user", "zt@example.com", sub="sub-zt")
    assert admin_client.post("/api/auth/admin/users/merge", json={"keep_id": keep.id, "remove_id": gone.id}).status_code == 200
    db.expire_all()
    assert db.get(User, keep.id).zetheta_sub == "sub-zt"
    assert _resolve_user(db, {"sub": "sub-zt", "email": "zt@example.com"}, None).id == keep.id


def test_merge_refuses_different_teams_in_one_hackathon(db, admin_client):
    keep, gone, owner = _user(db, "a1", "a1@example.com"), _user(db, "a2", "a2@example.com"), _user(db, "o", "o@example.com")
    h = _hackathon(db, owner, "Big Contest")
    _team(db, h, keep)
    _team(db, h, gone)
    r = admin_client.post("/api/auth/admin/users/merge", json={"keep_id": keep.id, "remove_id": gone.id})
    assert r.status_code == 409 and "Big Contest" in r.json()["detail"]
    db.expire_all()
    assert db.get(User, gone.id).is_active and db.query(TeamMember).filter_by(user_id=gone.id).count() == 1
