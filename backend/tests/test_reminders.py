"""Registration reminders: who gets them, no doubles, registered people skipped, switches, unsubscribe."""
import datetime as dt

import pytest

from app.config import settings
from app.models import Hackathon, ReminderSend, SignupLink, Team, TeamMember, User, UserRole
from app.services import mailer, reminders


class FakeMailer:
    def __init__(self):
        self.sent = []

    def send(self, to, subject, body, headers=None):
        self.sent.append({"to": to, "subject": subject, "body": body, "headers": headers or {}})

    def close(self):
        pass


def _user(db, name, **kw):
    u = User(username=name, email=f"{name}@example.com", hashed_password="!", role=kw.pop("role", UserRole.participant), **kw)
    db.add(u)
    db.commit()
    return u


@pytest.fixture
def contest(db, monkeypatch):
    owner = _user(db, "rem-owner", role=UserRole.admin)
    h = Hackathon(name="Reminder contest", description="d", start_date=dt.datetime(2027, 1, 14, 18, 30),
                  end_date=dt.datetime(2027, 1, 15, 11, 30), created_by=owner.id)
    db.add(h)
    db.commit()
    monkeypatch.setattr(settings, "reminders_hackathon_id", h.id)
    monkeypatch.setattr(mailer, "enabled", lambda: True)
    return h


def _team(db, h, name, leader, members=(), track=None):
    t = Team(hackathon_id=h.id, name=name, track_id=track)
    db.add(t)
    db.commit()
    db.add(TeamMember(team_id=t.id, user_id=leader.id, role="leader"))
    for m in members:
        db.add(TeamMember(team_id=t.id, user_id=m.id, role="member"))
    db.commit()
    return t


def _track(db, h):
    from app.models import Track
    tr = Track(hackathon_id=h.id, name="HR-Thon", sort_order=1)
    db.add(tr)
    db.commit()
    return tr


def test_audience_and_exclusions(db, contest):
    loner = _user(db, "loner")
    lead = _user(db, "lead")
    member = _user(db, "member")
    done = _user(db, "done")
    _user(db, "nomarketing", consent_marketing=False)
    _user(db, "unsub", reminders_unsubscribed_at=dt.datetime.utcnow())
    _user(db, "judgey", role=UserRole.judge)
    _user(db, "gone", is_active=False)
    tr = _track(db, contest)
    _team(db, contest, "No track", lead, [member])
    _team(db, contest, "Registered", done, track=tr.id)

    got = reminders.audience(db, contest.id)
    mine = {u: s for u, s in got.items() if u in {loner.id, lead.id, member.id, done.id}}
    assert mine == {loner.id: "no_team", lead.id: "no_track", member.id: "no_track"}
    names = {db.get(User, u).username for u in got}
    assert not names & {"nomarketing", "unsub", "judgey", "gone", "done", "rem-owner"}


def test_send_once_each_with_the_right_wording(db, contest):
    loner = _user(db, "s-loner", display_name="Riya Shah")
    lead = _user(db, "s-lead", display_name="Kabir")
    member = _user(db, "s-member")
    _team(db, contest, "T", lead, [member])
    m = FakeMailer()
    while reminders.send_next(db, m, "reminder-1"):
        pass
    by = {e["to"]: e for e in m.sent}
    assert {"s-loner@example.com", "s-lead@example.com", "s-member@example.com"} <= set(by)
    assert by["s-loner@example.com"]["body"].startswith("Hi Riya,")
    assert "create or join a team" in by["s-loner@example.com"]["body"]
    assert "As team leader" in by["s-lead@example.com"]["body"]
    assert "(Kabir)" in by["s-member@example.com"]["body"]
    assert by["s-lead@example.com"]["subject"] == "One step left: pick your Zeckathon track"
    e = by["s-loner@example.com"]
    assert "/join/zk-reminder-1?to=tracks" in e["body"] and "/api/reminders/unsubscribe?t=" in e["body"]
    assert e["headers"]["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    link = db.query(SignupLink).filter(SignupLink.slug == "zk-reminder-1").one()
    assert link.hackathon_id == contest.id and link.utm_medium == "email"

    # Nobody gets the same reminder twice.
    before = len(m.sent)
    assert reminders.send_next(db, m, "reminder-1") is False
    assert len(m.sent) == before
    assert db.query(ReminderSend).filter(ReminderSend.user_id == loner.id).one().status == "sent"


def test_people_who_register_in_the_meantime_are_skipped(db, contest, monkeypatch):
    a = _user(db, "k-a")
    tr = _track(db, contest)
    _team(db, contest, "Quick", a, track=tr.id)
    # Audience was read before they registered: the per-person check still skips them.
    monkeypatch.setattr(reminders, "audience", lambda _db, _cid: {a.id: "no_team"})
    m = FakeMailer()
    assert reminders.send_next(db, m, "reminder-2") is False
    assert m.sent == []


def test_due_step_needs_switch_and_window(db, contest):
    at = reminders.STEPS[0]["send_at"] + dt.timedelta(hours=1)
    assert reminders.due_step(db, at) is None  # off by default
    reminders.set_enabled(db, "reminder-1", True, None)
    assert reminders.due_step(db, at) == "reminder-1"
    assert reminders.due_step(db, reminders.STEPS[0]["send_at"] - dt.timedelta(minutes=1)) is None
    # Once reminder 2's time comes, reminder 1 stops (and 2 is still off).
    assert reminders.due_step(db, reminders.STEPS[1]["send_at"] + dt.timedelta(minutes=1)) is None
    # The last one stops at registration close.
    reminders.set_enabled(db, "reminder-4", True, None)
    assert reminders.due_step(db, dt.datetime(2027, 1, 15, 5)) == "reminder-4"
    assert reminders.due_step(db, contest.end_date + dt.timedelta(minutes=1)) is None


def test_unsubscribe(client, db, contest):
    u = _user(db, "bye")
    t = reminders.unsubscribe_token(u.id)
    page = client.get(f"/api/reminders/unsubscribe?t={t}")
    assert page.status_code == 200 and "Stop registration reminders?" in page.text
    db.refresh(u)
    assert u.reminders_unsubscribed_at is None  # looking at the page changes nothing
    r = client.post(f"/api/reminders/unsubscribe?t={t}")
    assert "unsubscribed" in r.text
    db.refresh(u)
    assert u.reminders_unsubscribed_at is not None
    assert u.id not in reminders.audience(db, contest.id)
    assert "not valid" in client.post("/api/reminders/unsubscribe?t=junk").text


def test_admin_page_endpoints(admin_client, participant_client, db, contest, monkeypatch):
    _user(db, "a-loner")
    r = admin_client.get("/api/reminders")
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["contest"]["id"] == contest.id and data["audience"]["no_team"] >= 1
    assert [s["key"] for s in data["steps"]] == reminders.STEP_KEYS and not any(s["enabled"] for s in data["steps"])

    p = admin_client.get("/api/reminders/reminder-3/preview", params={"segment": "no_track_member"}).json()
    assert p["subject"].startswith("Tomorrow 5 PM") and "Priya" in p["body"] and "<p>" in p["html"]

    assert admin_client.put("/api/reminders/reminder-2", json={"enabled": True}).json()["enabled"] is True
    assert next(s for s in admin_client.get("/api/reminders").json()["steps"] if s["key"] == "reminder-2")["enabled"]
    assert admin_client.put("/api/reminders/nope", json={"enabled": True}).status_code == 404

    sent = []
    monkeypatch.setattr(mailer, "Mailer", lambda: type("M", (), {
        "send": lambda self, to, subject, body, headers=None: sent.append((to, subject)), "close": lambda self: None})())
    r = admin_client.post("/api/reminders/reminder-1/test", json={"segment": "no_team"})
    assert r.status_code == 200 and sent == [("admin@example.com", "[Test] You're one step away: join Zeckathon")]

    assert participant_client.get("/api/reminders").status_code == 403
    assert participant_client.put("/api/reminders/reminder-2", json={"enabled": False}).status_code == 403
