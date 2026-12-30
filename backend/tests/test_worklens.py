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


def publish(auth_client, h, on=True):
    r = auth_client.put(f"/api/hackathons/{h}/rounds/1", json={"results_published": on})
    assert r.status_code == 200, r.text


@pytest.fixture
def zt_calls(monkeypatch):
    """WorkLens scores everything 61.5; ZeTheta takes every import. Returns ZeTheta's calls."""
    calls = []

    def fake_post(url, json=None, timeout=None, headers=None, auth=None):
        if url.startswith("https://worklens.test"):
            return FakeResponse(200, {"success": True, "report_pdf": "https://s3.test/r.pdf",
                                      "analysis_summary": {"percentage": 61.5, "verdict": "GOOD"}})
        calls.append(json)
        return FakeResponse(201, {"report": {"id": "x"}})

    monkeypatch.setattr(worklens.httpx, "post", fake_post)
    return calls


def test_scores_are_held_until_results_are_published(setup, auth_client, db, monkeypatch, zt_calls):
    published = []
    monkeypatch.setattr(worklens, "export_round_in_background", lambda h, n: published.append((h, n)))
    report = worklens.run(db, setup["sid"])
    assert report.status == "done" and zt_calls == []
    assert worklens.export(db, report) == "held"
    # neither linking ZeTheta nor "send again" gets round it
    worklens.export_for_user(db, setup["leader"].id)
    r = auth_client.post(f"/api/submissions/{setup['sid']}/worklens/zetheta")
    assert r.status_code == 400 and "Publish" in r.json()["detail"]
    assert zt_calls == []

    # other changes to the round, and hiding, send nothing
    auth_client.put(f"/api/hackathons/{setup['h']}/rounds/1", json={"name": "Final"})
    publish(auth_client, setup["h"], False)
    assert published == []

    publish(auth_client, setup["h"])
    assert published == [(setup["h"], 1)]
    assert worklens.export_round(db, setup["h"], 2) == "sent" and zt_calls == []  # another round
    assert worklens.export_round(db, setup["h"], 1) == "sent"
    assert [c["sub"] for c in zt_calls] == [setup["leader"].zetheta_sub]
    # sent once: publishing again has nothing left to send
    assert worklens.export_round(db, setup["h"], 1) == "sent" and len(zt_calls) == 1


def test_linking_after_publication_sends_the_report(setup, auth_client, db, monkeypatch, zt_calls):
    monkeypatch.setattr(worklens, "export_round_in_background", lambda h, n: None)
    sub, setup["leader"].zetheta_sub = setup["leader"].zetheta_sub, None
    db.commit()
    publish(auth_client, setup["h"])
    worklens.run(db, setup["sid"])
    assert zt_calls == []
    setup["leader"].zetheta_sub = sub
    db.commit()
    worklens.export_for_user(db, setup["leader"].id)
    assert len(zt_calls) == 1


def test_a_round_sent_while_zetheta_is_down_carries_on_later(setup, auth_client, db, monkeypatch, zt_calls):
    monkeypatch.setattr(worklens, "export_round_in_background", lambda h, n: None)
    worklens.run(db, setup["sid"])
    publish(auth_client, setup["h"])
    working = worklens.httpx.post
    monkeypatch.setattr(worklens.httpx, "post", lambda url, **kw: FakeResponse(503, {}))
    assert worklens.export_round(db, setup["h"], 1) == "down" and zt_calls == []
    monkeypatch.setattr(worklens.httpx, "post", working)
    assert worklens.export_round(db, setup["h"], 1) == "sent" and len(zt_calls) == 1


def test_run_scores_and_copies_to_zetheta(setup, auth_client, db, monkeypatch, tmp_path):
    monkeypatch.setattr(worklens, "export_round_in_background", lambda h, n: None)
    publish(auth_client, setup["h"])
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


# ---- marking on the statement's own rubric ----------------------------------------------------

RUBRIC = {"Working system": 600, "Proof that it works": 400}
GUIDE = {"tech": {"categories": {"Working system": {"full_marks": "It ranks CVs", "low_marks": "A plan only", "where": "Main code"}},
                  "rules": ["No tests limits Proof that it works to 100", "  "]}}


@pytest.fixture
def rubric_setup(setup, db):
    from app.models import ProblemStatement
    ps = db.get(ProblemStatement, setup["ps"])
    ps.rubric, ps.worklens_guide = {"tech": RUBRIC}, GUIDE
    db.commit()
    return setup


def _answer(categories, **extra):
    return FakeResponse(200, {"success": True, "report_pdf": "https://s3.test/r.pdf", **extra, "analysis_summary": {
        "percentage": 70.0, "verdict": "EXCELLENT", "category_scores": categories}})


def test_rubric_is_sent_only_when_turned_on(setup, db):
    from app.models import ProblemStatement
    sub, ps = db.get(Submission, setup["sid"]), db.get(ProblemStatement, setup["ps"])
    ps.rubric = {"tech": RUBRIC}
    db.commit()
    assert "rubric" not in worklens.build_request(db, sub)[2]  # a custom rubric alone changes nothing
    ps.worklens_guide = {"non_tech": {"categories": {}, "rules": []}}
    db.commit()
    assert "rubric" not in worklens.build_request(db, sub)[2]  # on for the other type only
    ps.worklens_guide = GUIDE
    db.commit()
    assert worklens.build_request(db, sub)[2]["rubric"] == {
        "categories": [{"name": "Working system", "points": 600, "full_marks": "It ranks CVs", "low_marks": "A plan only",
                        "where": "Main code"}, {"name": "Proof that it works", "points": 400}],
        "rules": GUIDE["tech"]["rules"]}


def test_rubric_scores_and_review_reasons_are_saved(rubric_setup, db, monkeypatch):
    cats = {"Working system": {"score": 450, "max_score": 600}, "Proof that it works": {"score": 250, "max_score": 400}}
    monkeypatch.setattr(worklens.httpx, "post", lambda url, **kw: _answer(cats, review_reasons=["Check the proof"])
                        if "worklens" in url else FakeResponse(201, {}))
    report = worklens.run(db, rubric_setup["sid"])
    assert (report.status, report.score, report.categories, report.review_reasons) == ("done", 70.0, cats, ["Check the proof"])


def test_a_worklens_that_ignores_the_rubric_is_an_error(rubric_setup, db, monkeypatch):
    sent = []
    old = {"gamification_design": {"score": 100, "max_score": 200}}
    for cats in (old, None, {"Working system": {"score": 1, "max_score": 500}, "Proof that it works": {"score": 1, "max_score": 500}}):
        monkeypatch.setattr(worklens.httpx, "post", lambda url, **kw: sent.append(url) or _answer(cats))
        report = worklens.run(db, rubric_setup["sid"])
        assert report.status == "error" and "rubric" in report.error and report.score is None
    assert len(sent) == 3  # never copied to ZeTheta


def test_document_with_the_brief_only_in_a_pdf(rubric_setup, db):
    from app.models import ProblemStatement, SubmissionType
    sub, ps = db.get(Submission, rubric_setup["sid"]), db.get(ProblemStatement, rubric_setup["ps"])
    sub.type, sub.submission_url = SubmissionType.non_tech, "/uploads/a.pdf"
    ps.rubric, ps.worklens_guide = {"non_tech": RUBRIC}, {"non_tech": {"categories": {}, "rules": []}}
    db.commit()
    mode, _, body = worklens.build_request(db, sub)
    assert mode == "document" and body["problem_statement_text"].startswith("CV screener") and body["rubric"]
    ps.description, ps.file_path = None, "/uploads/brief.pdf"
    db.commit()
    body = worklens.build_request(db, sub)[2]
    assert "problem_statement_text" not in body and body["tasks"][0]["url"].endswith("/uploads/brief.pdf")


def test_guide_endpoint_is_for_organisers_and_locks(setup, auth_client, participant_client, db):
    h = auth_client.post("/api/hackathons", json={"name": "Guide Hack", "description": "x"}).json()["id"]
    ps = auth_client.post(f"/api/hackathons/{h}/problem-statements",
                          data={"title": "S", "description": "d", "rubric": '{"tech": {"Working system": 1000}}'}).json()["id"]
    url = f"/api/problem-statements/{ps}/worklens-guide"
    guide = {"tech": {"categories": {"Working system": {"full_marks": "secret note"}}, "rules": ["a limit", " "]}}
    assert participant_client.put(url, json=guide).status_code == 403
    assert auth_client.put(url, json=guide).json()["tech"]["rules"] == ["a limit"]
    assert participant_client.get(url).status_code == 403
    assert auth_client.get(url).json()["tech"]["categories"]["Working system"]["full_marks"] == "secret note"
    for path in (f"/api/problem-statements/{ps}", f"/api/hackathons/{h}"):
        for client in (auth_client, participant_client):
            assert "secret note" not in client.get(path).text
    bad = auth_client.put(url, json={"tech": {"categories": {"Nope": {}}}})
    assert bad.status_code == 400 and "Nope" in bad.text
    assert auth_client.put(url, json={}).json() == {"tech": None, "non_tech": None}
    # the first statement already has a submission
    assert auth_client.put(f"/api/problem-statements/{setup['ps']}/worklens-guide", json={}).status_code == 409


def test_team_never_sees_review_reasons(setup, participant_client, db, monkeypatch):
    from app.routers import submissions
    db.add(WorklensReport(submission_id=setup["sid"], status="done", score=70.0, review_reasons=["possible steering text"]))
    db.commit()
    monkeypatch.setattr(submissions, "results_published", lambda rnd: True)
    r = participant_client.get(f"/api/submissions/{setup['sid']}")
    assert r.json()["worklens"]["score"] == 70.0 and "steering" not in r.text
