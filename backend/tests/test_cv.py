"""Participants' CVs: private files, given only to the right people."""
import pytest

from app.config import settings
from app.models import UserRole
from tests.conftest import _make_authenticated_client
from tests.test_rounds import _setup, second_participant  # noqa: F401  (fixture)

PDF = b"%PDF-1.4\n% a tiny pdf\n%%EOF\n"


@pytest.fixture(autouse=True)
def private_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "upload_dir", str(tmp_path))
    return tmp_path


def _upload(client, data=PDF, name="Asha CV.pdf"):
    return client.put("/api/me/cv", files={"file": (name, data, "application/pdf")})


def test_upload_replace_download_delete(participant_client, private_dir):
    r = _upload(participant_client)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["has_cv"] is True and body["cv_filename"] == "Asha CV.pdf"
    me = participant_client.get("/api/auth/me").json()
    assert me["has_cv"] is True
    stored = list((private_dir / "private" / "cv").iterdir())
    assert len(stored) == 1

    r = participant_client.get(f"/api/users/{me['id']}/cv")
    assert r.status_code == 200 and r.content == PDF and "no-store" in r.headers["cache-control"]

    # Replacing keeps one file.
    assert _upload(participant_client, name="new.pdf").status_code == 200
    assert len(list((private_dir / "private" / "cv").iterdir())) == 1

    # Never served from the public uploads URL.
    assert participant_client.get(f"/uploads/private/cv/{stored[0].name}").status_code == 404

    r = participant_client.delete("/api/me/cv")
    assert r.status_code == 200 and r.json()["has_cv"] is False
    assert list((private_dir / "private" / "cv").iterdir()) == []


def test_rejects_wrong_files(participant_client):
    assert _upload(participant_client, name="cv.png").status_code == 400
    assert _upload(participant_client, data=b"<html>not a pdf", name="cv.pdf").status_code == 400
    assert _upload(participant_client, data=b"%PDF" + b"x" * (5 * 1024 * 1024), name="cv.pdf").status_code == 413


def test_who_may_open_a_cv(db, auth_client, participant_client, second_participant):
    hid, _, _ = _setup(auth_client, participant_client, second_participant)
    owner_id = participant_client.get("/api/auth/me").json()["id"]
    assert _upload(participant_client).status_code == 200

    # The contest's organiser sees it in the team list and can open it.
    teams = auth_client.get(f"/api/teams?hackathon_id={hid}").json()
    assert [m["has_cv"] for t in teams for m in t["members"]].count(True) == 1
    assert auth_client.get(f"/api/users/{owner_id}/cv").status_code == 200
    # Another participant can't; nor can an organiser of a different contest.
    assert second_participant.get(f"/api/users/{owner_id}/cv").status_code == 404
    other = _make_authenticated_client(db, "org2", "org2@example.com", UserRole.organizer)
    assert other.get(f"/api/users/{owner_id}/cv").status_code == 404
    judge = _make_authenticated_client(db, "judge9", "judge9@example.com", UserRole.judge)
    assert judge.get(f"/api/users/{owner_id}/cv").status_code == 200
