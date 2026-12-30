from typing import List

import logging
from datetime import datetime

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status, UploadFile, File, Form
from sqlalchemy.orm import Session, selectinload

from app.auth import get_current_active_user, require_permission
from app.database import get_db
from app.models import Hackathon, ProblemStatement, Submission, SubmissionStatus, SubmissionType, Team, TeamMember, User, UserRole
from app.routers.common import can_manage_hackathon, hackathon_not_started, is_manager
from app.schemas import StaffSubmissionDetail, SubmissionDetail, SubmissionOut
from app.services import worklens
from app.services.file_storage import save_upload
from app.services.github_client import parse_github_url
from app.services.rounds import get_round, is_shortlisted, results_published, round_name
from app.services.tracks import round_for_team, takes_part

router = APIRouter()
logger = logging.getLogger(__name__)


def _ensure_team_access(team_id: int, user: User, db: Session) -> Team:
    """Managers of the hackathon and judges see any team; everyone else only their own."""
    team = db.query(Team).filter(Team.id == team_id).first()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")
    if is_manager(user):
        if can_manage_hackathon(user, team.hackathon):
            return team
        logger.warning("Manager id=%s denied access to team id=%s in unowned hackathon id=%s", user.id, team_id, team.hackathon_id)
        raise HTTPException(status_code=403, detail="You do not have access to this team")
    if user.role == UserRole.judge:
        return team
    member = db.query(TeamMember).filter(TeamMember.team_id == team_id, TeamMember.user_id == user.id).first()
    if not member:
        logger.warning("User id=%s role=%s denied access to team id=%s", user.id, user.role, team_id)
        raise HTTPException(status_code=403, detail="You are not a member of this team")
    return team


def _github_repo_url(url: str, label: str) -> str:
    """Return https://github.com/owner/repo for a GitHub repository link; 400 for anything else."""
    url = (url or "").strip()
    if not url.lower().startswith(("http://", "https://")):
        url = "https://" + url
    parsed = parse_github_url(url)
    if not parsed:
        raise HTTPException(
            status_code=400,
            detail=(
                f"{label} must be a public GitHub repository, like https://github.com/your-team/your-project. "
                "Google Drive, Dropbox and other links are not accepted; upload documents as a file instead."
            ),
        )
    owner, repo = parsed
    return f"https://github.com/{owner}/{repo}"


@router.post("", response_model=SubmissionOut, status_code=status.HTTP_201_CREATED)
async def create_submission(
    team_id: int = Form(...),
    problem_statement_id: int = Form(...),
    type: str = Form(...),
    submission_url: str = Form(None),
    github_url: str = Form(None),
    submission_file: UploadFile = File(None),
    ppt_file: UploadFile = File(None),
    round_number: int = Form(1),
    background: BackgroundTasks = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("submit_project")),
):
    try:
        sub_type = SubmissionType(type)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid submission type")

    if current_user.role == UserRole.judge:
        raise HTTPException(status_code=403, detail="Judges cannot submit projects")
    # Managers may submit on behalf of any team in a hackathon they manage;
    # everyone else must be a member of the team.
    team = _ensure_team_access(team_id, current_user, db)

    # Before the start only the hackathon's managers may submit (e.g. a dry run);
    # participants have not even seen the problem statements yet.
    if hackathon_not_started(team.hackathon) and not can_manage_hackathon(current_user, team.hackathon):
        raise HTTPException(
            status_code=403,
            detail=f"Submissions open when the hackathon starts ({team.hackathon.start_date.strftime('%Y-%m-%d %H:%M')} UTC).",
        )

    manager = can_manage_hackathon(current_user, team.hackathon)
    # One submission per team, made by its leader (organisers may still submit on a team's behalf).
    if not manager and not db.query(TeamMember.id).filter(
        TeamMember.team_id == team.id, TeamMember.user_id == current_user.id, TeamMember.role == "leader"
    ).first():
        raise HTTPException(status_code=403, detail="Only your team leader can submit for the team.")
    round_number = round_number or 1
    if round_number < 1:
        raise HTTPException(status_code=400, detail="Invalid round")
    deadline = team.hackathon.submission_deadline
    game_round = get_round(db, team.hackathon_id, round_number)
    if game_round and game_round.is_game:
        raise HTTPException(
            status_code=400,
            detail=f"{round_name(round_number, game_round)} is a game round: it is scored from the games your team plays, so there is nothing to submit.",
        )
    if game_round and game_round.is_interview:
        raise HTTPException(
            status_code=400,
            detail=f"{round_name(round_number, game_round)} is an AI interview round: each member records their interview from the hackathon page, so there is nothing to submit.",
        )
    if round_number > 1:
        # Later rounds are for shortlisted teams, once the organiser publishes the round.
        round_row = get_round(db, team.hackathon_id, round_number)
        if not round_row:
            raise HTTPException(status_code=404, detail="Round not found")
        label = round_name(round_number, round_row)
        if not manager and not round_row.published:
            raise HTTPException(status_code=403, detail=f"{label} has not opened yet.")
        if not takes_part(round_number, round_row, team):
            raise HTTPException(status_code=403, detail=f"Your team is not in {label}." if not round_for_team(round_row, team)
                                else f"Your team was not shortlisted for {label}.")
        deadline = round_row.submission_deadline
    elif game_round and not round_for_team(game_round, team):
        raise HTTPException(status_code=403, detail=f"{round_name(1, game_round)} is not for your team's track.")

    # After the deadline only the hackathon's managers may still submit (on a
    # team's behalf, e.g. after a technical problem); participants are refused.
    if deadline and datetime.utcnow() > deadline and not manager:
        raise HTTPException(
            status_code=403,
            detail=f"Submissions closed at {deadline.strftime('%Y-%m-%d %H:%M')} UTC. Contact the organisers if you had a problem submitting.",
        )

    ps = db.query(ProblemStatement).filter(ProblemStatement.id == problem_statement_id).first()
    if not ps:
        raise HTTPException(status_code=404, detail="Problem statement not found")
    if ps.hackathon_id != team.hackathon_id:
        raise HTTPException(status_code=400, detail="Problem statement does not belong to this hackathon")
    if ps.track_id is not None and ps.track_id != team.track_id:
        raise HTTPException(status_code=400, detail="Pick your team's track first: this problem statement belongs to a track"
                            if team.track_id is None else "This problem statement belongs to another track")
    if ps.round_number is not None and ps.round_number != round_number:
        raise HTTPException(status_code=400, detail=f"This problem statement is for {round_name(ps.round_number, get_round(db, team.hackathon_id, ps.round_number))}")

    existing = (
        db.query(Submission)
        .filter(
            Submission.team_id == team_id,
            Submission.problem_statement_id == problem_statement_id,
            Submission.round_number == round_number,
        )
        .first()
    )
    if existing:
        detail = "Submission already exists for this team and problem statement"
        raise HTTPException(status_code=400, detail=detail if round_number == 1 else f"{detail} in this round")

    if team.hackathon.one_statement_per_team:
        # Statements tied to a round: one per team in that round. Others: one for the whole hackathon.
        others = (
            db.query(Submission)
            .join(ProblemStatement, Submission.problem_statement_id == ProblemStatement.id)
            .filter(Submission.team_id == team_id, Submission.problem_statement_id != problem_statement_id)
        )
        if ps.round_number is not None:
            others = others.filter(Submission.round_number == round_number, ProblemStatement.round_number.isnot(None))
        else:
            others = others.filter(ProblemStatement.round_number.is_(None))
        other = others.first()
        if other:
            chosen = db.query(ProblemStatement).filter(ProblemStatement.id == other.problem_statement_id).first()
            raise HTTPException(
                status_code=400,
                detail=(
                    "This hackathon allows one problem statement per team, and your team already submitted for "
                    f"\"{chosen.title if chosen else 'another statement'}\"."
                ),
            )

    # Only real GitHub repository links are accepted where a repository is expected:
    # Drive, Dropbox or other links cannot be read by the evaluator.
    if sub_type == SubmissionType.tech:
        if not submission_url:
            raise HTTPException(status_code=400, detail="Tech submissions require a GitHub URL")
        submission_url = _github_repo_url(submission_url, "GitHub repository link")
    elif submission_url and not submission_file:
        submission_url = _github_repo_url(submission_url, "Submission link")
    if github_url and github_url.strip():
        github_url = _github_repo_url(github_url, "Supporting GitHub link")
    else:
        github_url = None

    if sub_type == SubmissionType.tech:
        final_url = submission_url
        final_github = None
    else:
        # Non-tech: accept either a document file or an optional GitHub URL (or both)
        file_url = None
        if submission_file and submission_file.filename:
            file_url = await save_upload(submission_file)
        if not file_url and not submission_url and not github_url:
            raise HTTPException(
                status_code=400,
                detail="Non-tech submissions require a document file, submission URL, or GitHub URL",
            )
        final_url = file_url or submission_url or github_url or ""
        final_github = github_url

    ppt_url = None
    if ppt_file and ppt_file.filename:
        ppt_url = await save_upload(ppt_file)

    submission = Submission(
        team_id=team_id,
        problem_statement_id=problem_statement_id,
        type=sub_type,
        submission_url=final_url,
        github_url=final_github,
        ppt_url=ppt_url,
        status=SubmissionStatus.pending,
        round_number=round_number,
    )
    db.add(submission)
    db.commit()
    db.refresh(submission)
    logger.info("Submission created id=%s type=%s team_id=%s ps_id=%s round=%s by user id=%s", submission.id, submission.type, team_id, problem_statement_id, round_number, current_user.id)
    if background is not None:
        background.add_task(worklens.auto_run, submission.id)
    return submission


@router.get("/hackathon/{hackathon_id}", response_model=List[StaffSubmissionDetail])
def list_hackathon_submissions(
    hackathon_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Every submission in a hackathon, with its evaluation, in one request.

    For the hackathon's managers and for judges (the organiser teams page and bulk
    evaluation). Replaces one request per team, which was ~170 calls per page view.
    """
    hackathon = db.query(Hackathon).filter(Hackathon.id == hackathon_id).first()
    if not hackathon:
        raise HTTPException(status_code=404, detail="Hackathon not found")
    if not (can_manage_hackathon(current_user, hackathon) or current_user.role == UserRole.judge):
        raise HTTPException(status_code=403, detail="Only the hackathon organiser, judges, or admins can list all submissions")
    return (
        db.query(Submission)
        .join(Team, Submission.team_id == Team.id)
        .options(selectinload(Submission.evaluation), selectinload(Submission.judge_scores), selectinload(Submission.worklens))
        .filter(Team.hackathon_id == hackathon_id)
        .order_by(Submission.created_at.asc())
        .all()
    )


@router.get("/{submission_id}", response_model=SubmissionDetail)
def get_submission(
    submission_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    submission = db.query(Submission).filter(Submission.id == submission_id).first()
    if not submission:
        raise HTTPException(status_code=404, detail="Submission not found")
    team = _ensure_team_access(submission.team_id, current_user, db)
    staff = can_manage_hackathon(current_user, team.hackathon) or current_user.role == UserRole.judge
    if staff:
        return submission
    out = SubmissionDetail.model_validate(submission)
    published = results_published(get_round(db, team.hackathon_id, submission.round_number or 1))
    # The team sees WorkLens's score and verdict once results are published; the PDF is for
    # staff and employers (on ZeTheta), never the team.
    wl = out.worklens
    team_wl = (wl.model_copy(update={"report_url": None, "categories": None, "review_reasons": None, "error": None, "zetheta_user_ids": None,
                                     "zetheta_error": None, "requested_by": None, "mode": None})
               if wl and published and wl.status == "done" else None)
    out = out.model_copy(update={"worklens": team_wl})
    if not out.evaluation or not published:
        # The team sees its score only once the organiser publishes the round's results.
        return out.model_copy(update={"evaluation": None})
    # Judges' review notes are internal.
    return out.model_copy(update={"evaluation": out.evaluation.model_copy(
        update={"review_note": None, "reviewed_by": None, "reviewed_at": None}
    )})


@router.get("", response_model=List[SubmissionOut])
def list_submissions(
    team_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    _ensure_team_access(team_id, current_user, db)
    return db.query(Submission).filter(Submission.team_id == team_id).order_by(Submission.created_at.desc()).all()


@router.delete("/{submission_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_submission(
    submission_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Remove a submission (and its evaluation and marks) so the team can submit again.

    For the hackathon's organisers and admins only, e.g. when a team submitted a
    wrong or unreadable link. The team keeps its chosen problem statement only if
    it has other submissions.
    """
    submission = db.query(Submission).filter(Submission.id == submission_id).first()
    if not submission:
        raise HTTPException(status_code=404, detail="Submission not found")
    team = db.query(Team).filter(Team.id == submission.team_id).first()
    if not can_manage_hackathon(current_user, team.hackathon if team else None):
        raise HTTPException(status_code=403, detail="Only the hackathon organiser or an admin can remove a submission")
    logger.info("Submission id=%s of team id=%s removed by user id=%s (url=%s)",
                submission.id, submission.team_id, current_user.id, submission.submission_url)
    db.delete(submission)
    db.commit()
    return None


# ---- ZeTheta WorkLens -------------------------------------------------------------------------
def _manage_submission(submission_id: int, user: User, db: Session) -> Submission:
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found")
    team = db.get(Team, sub.team_id)
    if not can_manage_hackathon(user, team.hackathon):
        raise HTTPException(status_code=403, detail="Only the hackathon's organisers can run WorkLens")
    return sub


def _require_worklens():
    if not worklens.enabled():
        raise HTTPException(status_code=503, detail="WorkLens is not set up on this server (WORKLENS_URL / WORKLENS_API_KEY).")


@router.post("/{submission_id}/worklens", status_code=status.HTTP_202_ACCEPTED)
def run_worklens(
    submission_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Score one submission with WorkLens (again) in the background."""
    sub = _manage_submission(submission_id, current_user, db)
    _require_worklens()
    queued = worklens.queue(db, [sub], current_user.username)
    if not queued:
        raise HTTPException(status_code=409, detail="WorkLens is already scoring this submission.")
    worklens.start(queued)
    return {"queued": queued}


@router.post("/hackathon/{hackathon_id}/worklens", status_code=status.HTTP_202_ACCEPTED)
def run_worklens_all(
    hackathon_id: int,
    round_number: int | None = None,
    only_missing: bool = True,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Score every submission in a contest (or one round). By default only those without a
    finished WorkLens report; only_missing=false re-scores all."""
    hackathon = db.query(Hackathon).filter(Hackathon.id == hackathon_id).first()
    if not hackathon:
        raise HTTPException(status_code=404, detail="Hackathon not found")
    if not can_manage_hackathon(current_user, hackathon):
        raise HTTPException(status_code=403, detail="Only the hackathon's organisers can run WorkLens")
    _require_worklens()
    q = (db.query(Submission).join(Team, Submission.team_id == Team.id)
         .options(selectinload(Submission.worklens)).filter(Team.hackathon_id == hackathon_id))
    if round_number:
        q = q.filter(Submission.round_number == round_number)
    subs = [s for s in q.order_by(Submission.id).all()
            if not only_missing or not s.worklens or s.worklens.status == "error"]
    queued = worklens.queue(db, subs, current_user.username)
    worklens.start(queued)
    return {"queued": queued, "skipped": len(subs) - len(queued)}


@router.post("/{submission_id}/worklens/zetheta")
def resend_worklens(
    submission_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Copy a finished report to the members' ZeTheta accounts again (e.g. after an outage)."""
    sub = _manage_submission(submission_id, current_user, db)
    if not sub.worklens or sub.worklens.status != "done":
        raise HTTPException(status_code=400, detail="This submission has no finished WorkLens report yet.")
    if not worklens.export_enabled():
        raise HTTPException(status_code=503, detail="ZeTheta is not set up on this server.")
    if not worklens.released(db, sub):
        raise HTTPException(status_code=400, detail="Publish this round's results first: scores go to ZeTheta only after that.")
    # again to everyone: ZeTheta updates the same report and sprint, so this also refreshes them
    sub.worklens.zetheta_user_ids = []
    outcome = worklens.export(db, sub.worklens)
    return {"outcome": outcome, "zetheta_user_ids": sub.worklens.zetheta_user_ids, "error": sub.worklens.zetheta_error}
