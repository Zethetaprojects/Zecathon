"""ZeTheta WorkLens: one official report per team submission, copied to members' ZeTheta accounts."""
import uuid

import httpx
import pytest

from app.config import settings
from app.models import Submission, User, WorklensReport
from app.services import worklens


class FakeResponse:
    def __init__(self, status, data):
        self.status_code, self._data = status, data
        self.headers = {"content-type": "application/json"}
        self.text = str(data)

    def json(self):
        return self._data


@pytest.fixture
def setup(auth_client, participant_client, db, monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "worklens_url", "https://worklens.test")
    monkeypatch.setattr(settings, "worklens_api_key", "k-test")
    monkeypatch.setattr(settings, "upload_dir", str(tmp_path))
    monkeypatch.setattr(settings, "zetheta_issuer", "https://zt.test")
    monkeypatch.setattr(settings, "zetheta_client_id", "zt_x")
    monkeypatch.setattr(settings, "zetheta_client_secret", "zts_x")
    h = auth_client.post("/api/hackathons", json={"name": "WL Hack", "description": "x"}).json()["id"]
    ps = auth_client.post(f"/api/hackathons/{h}/problem-statements",
                          data={"title": "CV screener", "description": "Rank CVs — and explain why."}).json()["id"]
    team = participant_client.post("/api/teams", json={"hackathon_id": h, "name": "Team WL"}).json()["id"]
    r = participant_client.post("/api/submissions", data={
        "team_id": team, "problem_statement_id": ps, "type": "tech", "submission_url": "https://github.com/acme/screener"})
    assert r.status_code == 201
    sid = r.json()["id"]
    leader = db.query(User).filter(User.username == "participant").first()
    leader.zetheta_sub = str(uuid.uuid4())
    db.commit()
    return {"h": h, "ps": ps, "team": team, "sid": sid, "leader": leader}


def test_run_scores_and_copies_to_zetheta(setup, db, monkeypatch, tmp_path):
    calls = []

    def fake_post(url, json=None, timeout=None, headers=None, auth=None):
        calls.append({"url": url, "json": json, "headers": headers, "auth": auth})
        if url.startswith("https://worklens.test"):
            return FakeResponse(200, {"success": True, "report_pdf": "https://s3.test/r.pdf", "analysis_summary": {
                "percentage": 61.5, "verdict": "GOOD", "category_scores": {"design": {"score": 6, "max_score": 10}}}})
        return FakeResponse(201, {"report": {"id": "x"}})

    monkeypatch.setattr(worklens.httpx, "post", fake_post)
    report = worklens.run(db, setup["sid"])
    assert report.status == "done" and report.score == 61.5 and report.verdict == "GOOD"
    assert report.report_url == "https://s3.test/r.pdf"

    wl = calls[0]
    assert wl["url"] == "https://worklens.test/api/zetheta/analyze"
    assert wl["headers"] == {"X-API-Key": "k-test"}
    assert wl["json"]["repo_url"] == "https://github.com/acme/screener"
    assert wl["json"]["user_id"] == f"zeckathon-team-{setup['team']}"
    pdf_url = wl["json"]["tasks"][0]["url"]
    assert pdf_url.startswith(settings.site_url + "/uploads/ws-ps") and pdf_url.endswith(".pdf")
    assert (tmp_path / pdf_url.rsplit("/", 1)[1]).exists()

    zt = calls[1]
    assert zt["url"] == "https://zt.test/api/v1/reports/import"
    assert zt["auth"] == ("zt_x", "zts_x")
    body = zt["json"]
    assert body["sub"] == setup["leader"].zetheta_sub
    assert body["report"]["externalId"] == f"zeckathon-worklens-sub{setup['sid']}-user{setup['leader'].id}"
    assert body["report"]["score"] == 61.5 and body["report"]["reportUrl"] == "https://s3.test/r.pdf"
    assert body["report"]["submission"]["repoUrl"] == "https://github.com/acme/screener"
    assert body["report"]["competition"]["team"]["name"] == "Team WL"
    # what ZeTheta needs to make the submission a Two-Day Sprint
    r = body["report"]
    assert r["kind"] == "TECHNICAL" and isinstance(r["problemStatementId"], int)
    assert r["submittedAt"].endswith("Z") and "+" not in r["submittedAt"]
    assert r["categories"] == {"design": {"score": 6, "maxScore": 10}}
    assert report.zetheta_user_ids == [setup["leader"].id]

    # A second export sends nothing new
    calls.clear()
    assert worklens.export(db, report) == "sent" and calls == []


def test_failed_run_is_recorded_and_not_exported(setup, db, monkeypatch):
    calls = []

    def fake_post(url, **kw):
        calls.append(url)
        return FakeResponse(401, {"detail": "A valid API key is required"})

    monkeypatch.setattr(worklens.httpx, "post", fake_post)
    report = worklens.run(db, setup["sid"])
    assert report.status == "error" and "401" in report.error
    assert len(calls) == 1


def test_timeout_is_recorded(setup, db, monkeypatch):
    def fake_post(url, **kw):
        raise httpx.ReadTimeout("slow")

    monkeypatch.setattr(worklens.httpx, "post", fake_post)
    assert worklens.run(db, setup["sid"]).error == "WorkLens timed out."


def test_endpoints_permissions_and_visibility(setup, auth_client, participant_client, db, monkeypatch):
    started = []
    monkeypatch.setattr(worklens, "start", lambda ids: started.extend(ids))
    sid = setup["sid"]
    assert participant_client.post(f"/api/submissions/{sid}/worklens").status_code == 403
    r = auth_client.post(f"/api/submissions/{sid}/worklens")
    assert r.status_code == 202 and started == [sid]
    assert auth_client.post(f"/api/submissions/{sid}/worklens").status_code == 409  # already queued

    # Finished report: staff see the PDF; the team sees nothing before results are published
    report = db.query(WorklensReport).filter_by(submission_id=sid).one()
    report.status, report.score, report.verdict, report.report_url = "done", 70.0, "GOOD", "https://s3.test/r.pdf"
    db.commit()
    staff = auth_client.get(f"/api/submissions/hackathon/{setup['h']}").json()
    assert staff[0]["worklens"]["report_url"] == "https://s3.test/r.pdf"
    team_view = participant_client.get(f"/api/submissions/{sid}").json()
    assert team_view["worklens"] is None

    # Bulk run skips finished reports by default
    started.clear()
    r = auth_client.post(f"/api/submissions/hackathon/{setup['h']}/worklens")
    assert r.status_code == 202 and r.json()["queued"] == [] and started == []


def test_off_without_settings(setup, auth_client, monkeypatch):
    monkeypatch.setattr(settings, "worklens_api_key", "")
    assert auth_client.post(f"/api/submissions/{setup['sid']}/worklens").status_code == 503


def test_document_submission_goes_to_document_endpoint(setup, db):
    sub = db.get(Submission, setup["sid"])
    sub.type = type(sub.type)("non_tech")
    sub.submission_url, sub.ppt_url = "/uploads/abc.pdf", "/uploads/deck.pptx"
    db.commit()
    mode, url, body = worklens.build_request(db, sub)
    assert mode == "document" and url.endswith("/api/v2/zetheta/analyze/document")
    assert body["attachments"] == [settings.site_url + "/uploads/abc.pdf", settings.site_url + "/uploads/deck.pptx"]
    assert body["problem_statement_text"].startswith("CV screener")
