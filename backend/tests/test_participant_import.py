"""Bulk upload of Unstop / Devfolio registrations: accounts, teams and the welcome email."""
import io
import re

import pytest
from openpyxl import Workbook

from app.models import ParticipantImportRow, Team, TeamMember, User
from app.services import mailer
from app.services import participant_import as pi
from tests.test_rounds import _setup


class FakeMailer:
    def __init__(self):
        self.sent = []

    def send(self, to, subject, body):
        self.sent.append((to, subject, body))

    def close(self):
        pass


@pytest.fixture
def outbox(monkeypatch):
    monkeypatch.setattr(pi, "kick", lambda: None)
    monkeypatch.setattr(mailer, "enabled", lambda: True)
    monkeypatch.setattr(pi.settings, "mail_send_interval", 0)
    return FakeMailer()


def _drain(db, m):
    while pi.process_next(db, m):
        pass


def _unstop_xlsx():
    wb = Workbook()
    ws = wb.active
    ws.append(["Team ID", "Team Name", "Candidate role", "Candidate's Name", "Candidate's Email",
               "Candidate's Mobile", "Candidate's Organisation", "Passout Year"])
    ws.append(["U1", "Byte Force", "Member", "Bina Rao", "bina@college.edu", "9000000002", "IIT X", "2027"])
    ws.append(["U1", "Byte Force", "Team Leader", "Asha Iyer", "Asha@College.edu", "9000000001", "IIT X", "2026"])
    ws.append(["U2", "Solo Star", "Team Leader", "Old Hand", "participant@example.com", "", "", ""])
    ws.append(["", "", "", "Chitra", "chitra@college.edu", "", "NIT Y", "Batch of 2025"])
    ws.append(["U3", "Bad", "Team Leader", "No Mail", "not-an-email", "", "", ""])
    ws.append(["U1", "Byte Force", "Member", "Asha again", "asha@college.edu", "", "", ""])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_unstop_upload_creates_accounts_teams_and_sends_logins(db, auth_client, participant_client, outbox, client):
    hid, _, _ = _setup(auth_client)
    files = lambda: {"file": ("unstop.xlsx", _unstop_xlsx(), "application/octet-stream")}  # noqa: E731

    # Only organisers may upload.
    assert participant_client.post(f"/api/hackathons/{hid}/imports/preview", data={"source": "unstop"}, files=files()).status_code == 403

    # Preview: nothing is written.
    users_before = db.query(User).count()
    r = auth_client.post(f"/api/hackathons/{hid}/imports/preview", data={"source": "unstop"}, files=files())
    assert r.status_code == 200, r.text
    prev = r.json()
    assert prev["columns"]["email"] == "Candidate's Email" and prev["columns"]["team_id"] == "Team ID"
    assert prev["summary"] == {**prev["summary"], "created": 3, "added": 1, "errors": 2, "teams": 3}
    assert db.query(User).count() == users_before
    assert db.query(Team).filter(Team.hackathon_id == hid).count() == 0

    # The email must carry the password.
    assert auth_client.post(f"/api/hackathons/{hid}/imports", data={"source": "unstop", "body": "Hi"}, files=files()).status_code == 400

    r = auth_client.post(f"/api/hackathons/{hid}/imports", data={"source": "unstop"}, files=files())
    assert r.status_code == 200, r.text
    imp_id = r.json()["id"]
    teams = {t.name: t for t in db.query(Team).filter(Team.hackathon_id == hid)}
    assert set(teams) == {"Byte Force", "Solo Star", "Chitra's team"}
    bf = teams["Byte Force"]
    roles = {db.get(User, m.user_id).email: m.role for m in bf.members}
    assert roles == {"asha@college.edu": "leader", "bina@college.edu": "member"}  # the file's leader leads
    asha = db.query(User).filter(User.email == "asha@college.edu").one()
    assert asha.must_change_password and not asha.has_password and asha.username == "asha"
    assert bf.track_id is None

    # Emails: new accounts get a temporary password, the existing account keeps its own.
    _drain(db, outbox)
    by_to = {to: body for to, _, body in outbox.sent}
    assert set(by_to) == {"asha@college.edu", "bina@college.edu", "chitra@college.edu", "participant@example.com"}
    assert "through Unstop" in by_to["asha@college.edu"] and f"/hackathons/{hid}/choose-track" in by_to["asha@college.edu"]
    assert "Use your existing Zeckathon password" in by_to["participant@example.com"]
    password = re.search(r"\*Password:\* (\S+) \(", by_to["asha@college.edu"]).group(1)

    # They log in with their email and that password, and must then choose their own.
    r = client.post("/api/auth/login", data={"username": "Asha@College.edu", "password": password})
    assert r.status_code == 200, r.text
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {r.json()['access_token']}"}).json()
    assert me["must_change_password"] is True

    detail = auth_client.get(f"/api/hackathons/{hid}/imports/{imp_id}").json()
    assert detail["summary"]["email_sent"] == 4 and detail["summary"]["email_pending"] == 0
    assert any(row["outcome"] == "error" and "earlier in the file" in row["message"] for row in detail["rows"])

    # Uploading the same file again changes nothing and emails no one.
    r = auth_client.post(f"/api/hackathons/{hid}/imports", data={"source": "unstop"}, files=files()).json()
    assert r["summary"]["already"] == 4 and r["summary"]["created"] == 0 and r["summary"]["email_pending"] == 0
    assert db.query(TeamMember).join(Team).filter(Team.hackathon_id == hid).count() == 4


def test_devfolio_csv_with_split_names_and_failed_resend(db, auth_client, outbox, monkeypatch):
    hid, _, _ = _setup(auth_client)
    csv = ("First Name,Last Name,Email,Phone Number,Team Name,College\n"
           "Dev,One,dev1@uni.in,1,Folio Team,Uni\n"
           "Dev,Two,dev2@uni.in,2,Folio Team,Uni\n").encode()
    r = auth_client.post(f"/api/hackathons/{hid}/imports", data={"source": "devfolio"},
                         files={"file": ("devfolio.csv", csv, "text/csv")})
    assert r.status_code == 200, r.text
    imp_id = r.json()["id"]
    assert r.json()["summary"]["created"] == 2 and r.json()["summary"]["teams"] == 1
    assert db.query(User).filter(User.email == "dev1@uni.in").one().username == "dev1"

    class Broken(FakeMailer):
        def send(self, to, subject, body):
            raise OSError("smtp down")

    _drain(db, Broken())
    assert db.query(ParticipantImportRow).filter_by(import_id=imp_id, email_status="failed").count() == 2
    assert auth_client.post(f"/api/hackathons/{hid}/imports/{imp_id}/resend-failed").json() == {"queued": 2}
    _drain(db, outbox)
    assert len(outbox.sent) == 2 and "through Devfolio" in outbox.sent[0][2]
    listed = auth_client.get(f"/api/hackathons/{hid}/imports").json()
    assert listed[0]["summary"]["email_sent"] == 2 and listed[0]["source_label"] == "Devfolio"


def test_render_bold_and_links():
    text, page = mailer.render("Hi *there*\nsee https://www.zeckathon.com/x.\n\nBye")
    assert text.startswith("Hi there") and "<b>there</b>" in page
    assert '<a href="https://www.zeckathon.com/x">' in page and page.count("<p>") == 2
