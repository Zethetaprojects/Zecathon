"""ZeTheta WorkLens: the official score and PDF report for each team submission.

One report per submission (so per team). It is run in the background:
  - automatically on a new submission when WORKLENS_AUTO is on, or
  - by an organiser (one submission, or every submission in a contest).

The problem statement goes to WorkLens as a PDF link (the statement's own PDF if it has one,
otherwise a PDF made from its text). Code projects go to the course endpoint with the GitHub
repository; documents and presentations go to the document endpoint.

Once the report is done AND the round's results are published, it is copied to each team
member's ZeTheta account through POST {issuer}/api/v1/reports/import (the team's score counts in
each member's ZT²; employers see the PDF there, students see the score, and a pass earns a
certificate by email). Until then nothing leaves Zeckathon. Members who link ZeTheta after the
results are published get it then.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import logging
import os
import threading
import time
from typing import Optional

import httpx
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Hackathon, ProblemStatement, Submission, SubmissionType, Team, TeamMember, Track, User, WorklensReport

from app.services.rounds import get_round, results_published
from app.services.scoring.constants import get_rubric

log = logging.getLogger(__name__)

STALE = dt.timedelta(minutes=20)  # a "running" report older than this was cut off (restart)
DOC_SUFFIXES = (".pdf", ".docx", ".doc", ".pptx", ".ppt", ".xlsx", ".xls", ".txt", ".md")
EXPORT_RETRY_SECONDS = (30, 120, 600)  # when ZeTheta is down while a round is being sent
_slots = threading.BoundedSemaphore(max(1, settings.worklens_concurrency))


def enabled() -> bool:
    return bool(settings.worklens_url and settings.worklens_api_key)


def export_enabled() -> bool:
    return bool(settings.zetheta_issuer and settings.zetheta_client_id and settings.zetheta_client_secret)


def is_busy(report: Optional[WorklensReport]) -> bool:
    if not report or report.status not in ("queued", "running"):
        return False
    since = report.started_at or report.created_at
    return bool(since and dt.datetime.utcnow() - since < STALE)


def _absolute(url: str) -> str:
    if url.startswith("/"):
        return settings.site_url.rstrip("/") + url
    return url


def _latin1(text: str) -> str:
    """fpdf's built-in fonts are Latin-1 only."""
    swaps = {"—": "-", "–": "-", "‘": "'", "’": "'", "“": '"', "”": '"', "•": "-", "…": "..."}
    for a, b in swaps.items():
        text = text.replace(a, b)
    return text.encode("latin-1", "replace").decode("latin-1")


def statement_pdf_url(ps: ProblemStatement, hackathon: Hackathon) -> str:
    """A public link to the problem statement as a PDF (made once per version of the text)."""
    if ps.file_path and ps.file_path.lower().split("?")[0].endswith(".pdf") and not ps.file_path.startswith("/uploads/private/"):
        return _absolute(ps.file_path)
    from fpdf import FPDF

    digest = hashlib.sha256(f"{hackathon.name}\n{ps.title}\n{ps.description or ''}".encode()).hexdigest()[:16]
    name = f"ws-ps{ps.id}-{digest}.pdf"
    path = os.path.join(settings.upload_dir, name)
    if not os.path.exists(path):
        pdf = FPDF()
        pdf.add_page()
        pdf.set_font("Helvetica", "B", 15)
        pdf.multi_cell(0, 8, _latin1(f"{hackathon.name} - problem statement"))
        pdf.ln(2)
        pdf.multi_cell(0, 8, _latin1(ps.title))
        pdf.ln(3)
        pdf.set_font("Helvetica", size=11)
        pdf.multi_cell(0, 6, _latin1(ps.description or ""))
        # Its own temporary name: two submissions to one statement can be scored at the same time.
        tmp = f"{path}.{os.getpid()}-{threading.get_ident()}.tmp"
        pdf.output(tmp)
        os.replace(tmp, path)
    return _absolute(f"/uploads/{name}")


def rubric_for(ps: ProblemStatement, hackathon: Hackathon, sub_type: SubmissionType) -> Optional[dict]:
    """The rubric WorkLens should mark on, or None to let it use its own categories."""
    part = (ps.worklens_guide or {}).get("tech" if sub_type == SubmissionType.tech else "non_tech")
    if part is None:
        return None
    notes = part.get("categories") or {}
    return {
        "categories": [{"name": name, "points": points, **(notes.get(name) or {})}
                       for name, points in get_rubric(hackathon, sub_type, ps).items()],
        "rules": part.get("rules") or [],
    }


def _check_rubric_used(rubric: dict, summary: dict) -> None:
    """An older WorkLens ignores the rubric and answers with its own categories. Never store that."""
    got = {k: v.get("max_score") for k, v in (summary.get("category_scores") or {}).items() if isinstance(v, dict)}
    # WorkLens tidies spaces in names
    want = {" ".join(c["name"].split()): c["points"] for c in rubric["categories"]}
    if got != want:
        raise RuntimeError("WorkLens did not mark on this statement's rubric, so its score was not saved. "
                           "The WorkLens server needs the rubric update.")


def build_request(db: Session, sub: Submission) -> tuple[str, str, dict] | tuple[None, str, None]:
    """(mode, url, body) for WorkLens, or (None, reason, None) when there is nothing it can read."""
    team = db.get(Team, sub.team_id)
    ps = db.get(ProblemStatement, sub.problem_statement_id)
    hackathon = db.get(Hackathon, team.hackathon_id)
    track_row = db.get(Track, team.track_id) if team.track_id else None
    track = track_row.name if track_row else None
    base = {
        "name": team.name,
        "user_id": f"zeckathon-team-{team.id}",
        "user_data": {"name": team.name},
        "course_number": f"ZK{hackathon.id}-PS{ps.id}",
        "course_name": ps.title[:80],
        "role_name": f"{hackathon.name} - {track}" if track else hackathon.name,
        "cv": "",
        "storage_mode": "s3",
    }
    rubric = rubric_for(ps, hackathon, sub.type)
    if rubric:
        base["rubric"] = rubric
    root = settings.worklens_url.rstrip("/")
    files = [u for u in (sub.submission_url, sub.ppt_url) if u and u.startswith("/uploads/") and u.lower().endswith(DOC_SUFFIXES)]
    repo = sub.submission_url if "github.com/" in (sub.submission_url or "") else sub.github_url
    if sub.type == SubmissionType.tech or (repo and not files):
        if not repo:
            return None, "No GitHub repository was submitted.", None
        name = repo.split("github.com/", 1)[1].strip("/").removesuffix(".git")
        tasks = [{"type": "file", "name": "problem-statement.pdf", "url": statement_pdf_url(ps, hackathon), "ext": "application/pdf"}]
        return "tech-repo", f"{root}/api/zetheta/analyze", {
            **base, "repo_url": repo, "repo_name": name, "repo_base_name": name.split("/")[-1], "tasks": tasks,
        }
    if files:
        body = {**base, "attachments": [_absolute(u) for u in files]}
        if rubric and not (ps.description or "").strip() and ps.file_path:
            # The brief is only in the attached PDF: send that, not just the title.
            body["tasks"] = [{"type": "file", "name": "problem-statement.pdf",
                              "url": statement_pdf_url(ps, hackathon), "ext": "application/pdf"}]
        else:
            body["problem_statement_text"] = f"{ps.title}\n\n{ps.description or ''}"
        return "document", f"{root}/api/v2/zetheta/analyze/document", body
    return None, "Nothing WorkLens can read was submitted (no GitHub repository or document).", None


def _queue(db: Session, sub: Submission, by: str) -> Optional[WorklensReport]:
    report = sub.worklens
    if is_busy(report):
        return None
    if not report:
        report = WorklensReport(submission_id=sub.id)
        db.add(report)
    report.status, report.error, report.requested_by = "queued", None, by
    report.started_at, report.finished_at = None, None
    report.created_at = dt.datetime.utcnow()
    db.commit()
    return report


def run(db: Session, submission_id: int) -> WorklensReport:
    """Score one submission now (blocking) and copy the result to ZeTheta."""
    sub = db.get(Submission, submission_id)
    report = sub.worklens or WorklensReport(submission_id=sub.id, requested_by="auto")
    if report.id is None:
        db.add(report)
    report.status, report.started_at, report.error = "running", dt.datetime.utcnow(), None
    db.commit()
    mode, url, body = build_request(db, sub)
    if not mode:
        report.status, report.error, report.finished_at = "error", url, dt.datetime.utcnow()
        db.commit()
        return report
    report.mode = mode
    started = dt.datetime.utcnow()
    try:
        r = httpx.post(url, json=body, timeout=settings.worklens_timeout_seconds,
                       headers={"X-API-Key": settings.worklens_api_key})
        data = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
        if r.status_code != 200 or not data.get("success"):
            detail = data.get("detail") or r.text[:300]
            raise RuntimeError(f"WorkLens answered {r.status_code}: {str(detail)[:300]}")
        summary = data.get("analysis_summary") or {}
        if body.get("rubric"):
            _check_rubric_used(body["rubric"], summary)
        report.score = float(summary.get("percentage") or 0)
        report.verdict = str(summary.get("verdict") or "") or None
        report.report_url = data.get("report_pdf") or data.get("report_uri")
        report.categories = {k: {"score": v.get("score"), "max_score": v.get("max_score")}
                             for k, v in (summary.get("category_scores") or {}).items() if isinstance(v, dict)}
        report.review_reasons = [str(r)[:500] for r in data.get("review_reasons") or []][:10] or None
        report.status = "done"
        report.zetheta_user_ids, report.zetheta_error = [], None
    except Exception as exc:  # noqa: BLE001 - recorded on the report
        report.status = "error"
        report.error = ("WorkLens timed out." if isinstance(exc, httpx.TimeoutException) else str(exc))[:500]
        log.warning("WorkLens run for submission %s failed: %s", submission_id, report.error)
    report.seconds = round((dt.datetime.utcnow() - started).total_seconds(), 1)
    report.finished_at = dt.datetime.utcnow()
    db.commit()
    if report.status == "done":
        export(db, report)
    return report


def _member_users(db: Session, team_id: int) -> list[User]:
    ids = [m.user_id for m in db.query(TeamMember).filter(TeamMember.team_id == team_id).all()]
    return db.query(User).filter(User.id.in_(ids)).all() if ids else []


def _iso(t: dt.datetime) -> str:
    """UTC, as ZeTheta's API reads it (2026-12-26T10:00:00Z)."""
    return t.replace(microsecond=0, tzinfo=None).isoformat() + "Z"


def _report_body(db: Session, report: WorklensReport, user: User) -> dict:
    sub = db.get(Submission, report.submission_id)
    team = db.get(Team, sub.team_id)
    ps = db.get(ProblemStatement, sub.problem_statement_id)
    hackathon = db.get(Hackathon, team.hackathon_id)
    links = {}
    repo = sub.submission_url if "github.com/" in (sub.submission_url or "") else sub.github_url
    if repo:
        links["repoUrl"] = repo
    if sub.ppt_url:
        links["presentationUrl"] = _absolute(sub.ppt_url)
    others = [_absolute(u) for u in (sub.submission_url,) if u and u.startswith("/uploads/")]
    if others:
        links["otherUrls"] = others
    body = {
        "externalId": f"zeckathon-worklens-sub{sub.id}-user{user.id}",
        "title": f"Zeckathon · {hackathon.name} · Round {sub.round_number or 1}"[:200],
        "score": round(float(report.score or 0), 2),
        "maxScore": 100,
        "reportUrl": report.report_url,
        "occurredAt": (report.finished_at or dt.datetime.utcnow()).replace(microsecond=0).isoformat() + "Z",
        "competition": {"platform": "zeckathon", "hackathonId": hackathon.id, "name": hackathon.name,
                        "round": sub.round_number or 1, "team": {"id": team.id, "name": team.name}},
        "problemStatement": ps.title[:300],
        "problemStatementId": ps.id,
        "kind": "TECHNICAL" if report.mode == "tech-repo" or "github.com/" in (sub.submission_url or "") else "NON_TECHNICAL",
        "submittedAt": _iso(sub.updated_at or sub.created_at),
        "submission": links,
    }
    # ZeTheta turns each team submission into a Two-Day Sprint under the hackathon's track
    track_id = team.track_id or ps.track_id
    track = db.get(Track, track_id) if track_id else None
    if track:
        body["competition"]["track"] = {"id": track.id, "name": track.name[:200]}
    if hackathon.start_date:
        body["competition"]["startsAt"] = _iso(hackathon.start_date)
    if hackathon.end_date:
        body["competition"]["endsAt"] = _iso(hackathon.end_date)
    if ps.description:
        body["problemStatementText"] = ps.description[:20000]
    cats = {k[:100]: {"score": v.get("score"), "maxScore": v.get("max_score")}
            for k, v in (report.categories or {}).items()
            if isinstance(v, dict) and all(isinstance(v.get(f), (int, float, type(None))) for f in ("score", "max_score"))}
    if cats:
        body["categories"] = cats
    if report.verdict:
        body["verdict"] = report.verdict[:100]
    return {"sub": user.zetheta_sub, "report": body}


def released(db: Session, sub: Submission) -> bool:
    """Whether this submission's score may leave Zeckathon: its round's results are published."""
    team = db.get(Team, sub.team_id)
    return bool(team) and results_published(get_round(db, team.hackathon_id, sub.round_number or 1))


def export(db: Session, report: WorklensReport) -> str:
    """Copy a done report to each linked member's ZeTheta account: "sent", "partial" or "down",
    or "held" while the round's results are not published."""
    if report.status != "done" or not report.report_url or not export_enabled():
        return "partial"
    sub = db.get(Submission, report.submission_id)
    if not released(db, sub):
        return "held"
    sent = set(report.zetheta_user_ids or [])
    url = f"{settings.zetheta_issuer.rstrip('/')}/api/v1/reports/import"
    outcome = "sent"
    for user in _member_users(db, sub.team_id):
        if user.id in sent:
            continue
        if not user.zetheta_sub:
            outcome = "partial"  # sent when they link ZeTheta
            continue
        try:
            r = httpx.post(url, json=_report_body(db, report, user), timeout=30,
                           auth=(settings.zetheta_client_id, settings.zetheta_client_secret))
        except httpx.HTTPError as exc:
            report.zetheta_error = f"ZeTheta unreachable: {exc}"[:300]
            outcome = "down"
            break
        if r.status_code in (200, 201):
            sent.add(user.id)
            continue
        report.zetheta_error = f"ZeTheta answered {r.status_code} for {user.username}: {r.text[:200]}"
        outcome = "down" if r.status_code not in (400, 409) else "partial"
        if outcome == "down":
            break
    report.zetheta_user_ids = sorted(sent)
    if outcome == "sent":
        report.zetheta_error = None
    db.commit()
    return outcome


def export_for_user(db: Session, user_id: int) -> None:
    """After someone links ZeTheta: send them their teams' done reports of published rounds."""
    team_ids = [m.team_id for m in db.query(TeamMember).filter(TeamMember.user_id == user_id).all()]
    if not team_ids:
        return
    reports = (db.query(WorklensReport).join(Submission, WorklensReport.submission_id == Submission.id)
               .filter(Submission.team_id.in_(team_ids), WorklensReport.status == "done").all())
    for report in reports:
        if user_id not in (report.zetheta_user_ids or []) and export(db, report) == "down":
            return


def export_round(db: Session, hackathon_id: int, number: int) -> str:
    """After a round's results are published: send every done report of it that ZeTheta lacks.
    Returns "sent", or "down" when ZeTheta stopped answering (calling again carries on)."""
    ids = [i for (i,) in (
        db.query(WorklensReport.id).join(Submission, WorklensReport.submission_id == Submission.id)
        .join(Team, Submission.team_id == Team.id)
        .filter(Team.hackathon_id == hackathon_id, func.coalesce(Submission.round_number, 1) == number,
                WorklensReport.status == "done").order_by(WorklensReport.id))]
    for report_id in ids:
        report = db.get(WorklensReport, report_id)
        if not report:
            continue
        outcome = export(db, report)
        if outcome == "down":
            return "down"
        if outcome == "held":  # hidden again meanwhile
            break
    return "sent"


# ---- background ----------------------------------------------------------------------------
def queue(db: Session, submissions: list[Submission], by: str) -> list[int]:
    """Mark submissions as queued; returns the ids that were queued (busy ones are skipped)."""
    return [s.id for s in submissions if _queue(db, s, by)]


def _worker(submission_ids: list[int]) -> None:
    from app.database import SessionLocal

    for sid in submission_ids:
        with _slots:
            db = SessionLocal()
            try:
                run(db, sid)
            except Exception:  # noqa: BLE001 - a background run must never break anything
                log.exception("WorkLens run for submission %s crashed", sid)
                db.rollback()
                report = db.query(WorklensReport).filter(WorklensReport.submission_id == sid).first()
                if report and report.status in ("queued", "running"):
                    report.status, report.error = "error", "The run stopped unexpectedly."
                    db.commit()
            finally:
                db.close()


def start(submission_ids: list[int]) -> None:
    """Run in a background thread, a few at a time (WorkLens has a handful of workers)."""
    if not submission_ids:
        return
    if len(submission_ids) == 1:
        threading.Thread(target=_worker, args=(submission_ids,), daemon=True).start()
        return
    n = max(1, settings.worklens_concurrency)
    for i in range(n):
        chunk = submission_ids[i::n]
        if chunk:
            threading.Thread(target=_worker, args=(chunk,), daemon=True).start()


def auto_run(submission_id: int) -> None:
    """For FastAPI BackgroundTasks after a new submission."""
    if not (enabled() and settings.worklens_auto):
        return
    from app.database import SessionLocal

    db = SessionLocal()
    try:
        sub = db.get(Submission, submission_id)
        if sub and queue(db, [sub], "auto"):
            start([sub.id])
    finally:
        db.close()


def export_user_in_background(user_id: int) -> None:
    if not export_enabled():
        return
    from app.database import SessionLocal

    db = SessionLocal()
    try:
        export_for_user(db, user_id)
    except Exception:  # noqa: BLE001
        log.exception("WorkLens ZeTheta export for user %s failed", user_id)
        db.rollback()
    finally:
        db.close()


def _export_round_worker(hackathon_id: int, number: int) -> None:
    from app.database import SessionLocal

    for wait in (*EXPORT_RETRY_SECONDS, None):
        db = SessionLocal()
        try:
            if export_round(db, hackathon_id, number) != "down":
                return
        except Exception:  # noqa: BLE001
            log.exception("WorkLens ZeTheta export of hackathon %s round %s failed", hackathon_id, number)
            db.rollback()
        finally:
            db.close()
        if wait is None:
            log.error("ZeTheta did not take all scores of hackathon %s round %s; publish the results again to retry",
                      hackathon_id, number)
            return
        time.sleep(wait)


def export_round_in_background(hackathon_id: int, number: int) -> None:
    """The round's results were published: copy its scores to ZeTheta without holding up the organiser."""
    if export_enabled():
        threading.Thread(target=_export_round_worker, args=(hackathon_id, number), daemon=True).start()
