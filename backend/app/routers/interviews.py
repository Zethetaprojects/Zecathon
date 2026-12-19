"""AI interview rounds: a round in which each participant records a video interview on ZIOS.

Organisers (and admins) draft the questions from a problem statement, review and publish
them, follow who has taken the interview, ask ZIOS to evaluate, and read the AI-suggested
marks. Participants start their own interview from the hackathon page; their ZIOS link is
made on first use and given only to them. ZIOS's results are suggestions for a person to
decide on: nothing here turns them into a pass/fail or a selection.

The ZIOS contract is app/services/zios.py's handover (assessment docs 01-07).
"""
import datetime as dt
import json
import logging
import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.auth import get_current_active_user
from app.database import get_db
from app.models import (Hackathon, HackathonRound, InterviewAssessment, InterviewInvite, ProblemStatement, Submission,
                        Team, TeamMember, User, UserRole, ZiosDelivery)
from app.routers.common import can_manage_hackathon
from app.services import zios
from app.services.game_launch import issuer, return_url
from app.services.rounds import game_status, get_round, round_name, round_teams
from app.services.tracks import takes_part

router = APIRouter()
webhook_router = APIRouter()
log = logging.getLogger(__name__)

STAGES = ("transcription", "scoring", "behaviour")
STARTED = {"consented", "preflight", "live"}
DONE = {"completed", "scoring", "reported", "reviewed"}


# ---------------------------------------------------------------- helpers

def _err(exc: zios.ZiosError) -> HTTPException:
    status = exc.status if exc.status in (400, 402, 404, 409, 410, 422, 429) else 502
    if exc.code == "NOT_CONFIGURED":
        status = 503
    return HTTPException(status_code=status, detail=exc.message)


def _zios(method: str, path: str, body=None, params=None):
    try:
        return zios.call(method, path, body, params)
    except zios.ZiosError as exc:
        raise _err(exc)


def _round(db: Session, hackathon_id: int, number: int):
    hackathon = db.get(Hackathon, hackathon_id)
    if not hackathon:
        raise HTTPException(status_code=404, detail="Hackathon not found")
    row = get_round(db, hackathon_id, number)
    if not row or not row.is_interview:
        raise HTTPException(status_code=404, detail="This round is not an AI interview round")
    return hackathon, row


def _staff_round(db: Session, hackathon_id: int, number: int, user: User, write: bool = True):
    hackathon, row = _round(db, hackathon_id, number)
    manager = can_manage_hackathon(user, hackathon)
    if not manager and (write or user.role != UserRole.judge):
        raise HTTPException(status_code=403, detail="Only the hackathon's organisers can do this")
    return hackathon, row


def _current(db: Session, hackathon_id: int, number: int, ps: Optional[int] = None) -> Optional[InterviewAssessment]:
    """The round's live question bank: round-wide (ps None) or for one problem statement (tracks)."""
    query = db.query(InterviewAssessment).filter(
        InterviewAssessment.hackathon_id == hackathon_id, InterviewAssessment.round_number == number,
        InterviewAssessment.replaced.is_(False))
    query = query.filter(InterviewAssessment.problem_statement_id.is_(None) if ps is None
                         else InterviewAssessment.problem_statement_id == ps)
    return query.order_by(InterviewAssessment.id.desc()).first()


def _need(db: Session, hackathon_id: int, number: int, ps: Optional[int] = None) -> InterviewAssessment:
    a = _current(db, hackathon_id, number, ps)
    if not a:
        raise HTTPException(status_code=404, detail="Draft the interview questions first")
    return a


def _banks(db: Session, hackathon_id: int, number: int) -> list:
    """Every live bank of the round, newest first per statement."""
    seen, out = set(), []
    for a in (db.query(InterviewAssessment)
              .filter(InterviewAssessment.hackathon_id == hackathon_id, InterviewAssessment.round_number == number,
                      InterviewAssessment.replaced.is_(False))
              .order_by(InterviewAssessment.id.desc())):
        if a.problem_statement_id not in seen:
            seen.add(a.problem_statement_id)
            out.append(a)
    return out


def _team_statements(db: Session, hackathon_id: int, number: int) -> dict:
    """{team id: problem statement id} of each team's latest submission before this round."""
    out: dict = {}
    for team_id, ps_id in (db.query(Submission.team_id, Submission.problem_statement_id)
                           .join(Team, Submission.team_id == Team.id)
                           .filter(Team.hackathon_id == hackathon_id, Submission.round_number < number)
                           .order_by(Submission.round_number, Submission.created_at)):
        out[team_id] = ps_id
    return out


def _bank_key(team_id: Optional[int], statements: dict, banked: set) -> Optional[int]:
    """Which bank a team's members get: their statement's bank, else the round-wide one."""
    ps = statements.get(team_id)
    return ps if ps in banked else None


def _bank_for(db: Session, hackathon_id: int, number: int, team: Optional[Team]) -> Optional[InterviewAssessment]:
    banks = {a.problem_statement_id: a for a in _banks(db, hackathon_id, number)}
    key = _bank_key(team.id if team else None, _team_statements(db, hackathon_id, number), set(banks) - {None})
    return banks.get(key)


def _assessment_out(a: Optional[InterviewAssessment]) -> Optional[dict]:
    if not a:
        return None
    return {"id": a.id, "zios_id": a.zios_id, "title": a.title, "status": a.status, "error": a.error,
            "published": a.published, "test_mode": a.test_mode, "config": a.config or {},
            "last_evaluation_id": a.last_evaluation_id, "created_at": a.created_at}


def _refresh(db: Session, a: InterviewAssessment) -> dict:
    """Read the assessment with its sets from ZIOS and bring our copy of its state up to date."""
    data = _zios("GET", f"/v1/assessments/{a.zios_id}") or {}
    info = data.get("assessment") or {}
    sets = data.get("sets") or []
    a.status = info.get("status") or a.status
    a.error = info.get("error")
    a.config = info.get("config") or a.config
    a.published = bool(sets) and all(s.get("status") == "published" for s in sets)
    db.commit()
    return {"assessment": info, "sets": sets}


def _kit_ids(sets: list) -> set:
    return {s.get("kit_id") for s in sets}


def _person(u: Optional[User]) -> str:
    return (u.display_name or u.username) if u else "Unknown"


def _invite_out(inv: InterviewInvite, staff: bool = True) -> dict:
    out = {
        "id": inv.id, "user_id": inv.user_id, "name": _person(inv.user), "has_cv": bool(inv.user and inv.user.cv_path),
        "team_id": inv.team_id, "team": inv.team.name if inv.team else None,
        "set_label": inv.set_label, "kit_id": inv.kit_id, "status": inv.status, "error": inv.error,
        "started_at": inv.started_at, "completed_at": inv.completed_at, "time_expired": bool(inv.time_expired),
        "scoring_status": inv.scoring_status, "total": inv.total, "max_total": inv.max_total,
        "flag_count": inv.flag_count, "expires_at": inv.expires_at,
    }
    if staff:
        out["interview_id"] = inv.zios_interview_id
    return out


def _parse_time(value) -> Optional[dt.datetime]:
    if not value:
        return None
    try:
        return dt.datetime.fromisoformat(str(value).replace("Z", "+00:00")).astimezone(dt.timezone.utc).replace(tzinfo=None)
    except ValueError:
        return None


def _participants(db: Session, hackathon: Hackathon, row: HackathonRound, bank: Optional[int] = None) -> list:
    """(user, team) for everyone taking part in the round who gets the given bank (None =
    the round-wide bank): every team member in round 1, the shortlisted teams' members later."""
    statements = _team_statements(db, hackathon.id, row.number)
    banked = {b.problem_statement_id for b in _banks(db, hackathon.id, row.number)} - {None}
    if bank is not None:
        banked.add(bank)  # people with this statement belong to its bank even before it is drafted
    out = []
    for team in round_teams(db, hackathon, row.number, row):
        if _bank_key(team.id, statements, banked) != bank:
            continue
        for m in team.members:
            if m.user:
                out.append((m.user, team))
    return out


def _published_sets(sets: list) -> list:
    return [s for s in sets if s.get("status") == "published" and s.get("kit_id")]


def _pick_set(db: Session, a: InterviewAssessment, sets: list) -> dict:
    """The published set with the fewest interviews so far, so sets are spread evenly."""
    counts = {s["kit_id"]: 0 for s in sets}
    for (kit,) in db.query(InterviewInvite.kit_id).filter(InterviewInvite.assessment_id == a.id):
        if kit in counts:
            counts[kit] += 1
    return min(sets, key=lambda s: (counts[s["kit_id"]], s.get("set_label") or ""))


def _metadata(hackathon: Hackathon, row: HackathonRound, user: User, team: Optional[Team]) -> dict:
    return {"hackathon_id": hackathon.id, "round": row.number, "user_id": user.id,
            "team_id": team.id if team else None, "team": team.name if team else None}


def _apply_interview(inv: InterviewInvite, item: dict) -> None:
    status = item.get("status")
    if status:
        inv.status = status
    inv.completed_at = _parse_time(item.get("completed_at")) or inv.completed_at
    if status in STARTED | DONE and not inv.started_at:
        inv.started_at = _parse_time(item.get("created_at"))


def _sync(db: Session, a: InterviewAssessment) -> None:
    """Reconcile with ZIOS (catches anything a missed webhook would have told us)."""
    invites = {i.zios_interview_id: i for i in db.query(InterviewInvite).filter(
        InterviewInvite.assessment_id == a.id, InterviewInvite.zios_interview_id.isnot(None))}
    if not invites:
        return
    try:
        for item in zios.paged("/v1/interviews", {"assessment_id": a.zios_id}):
            inv = invites.get(item.get("id"))
            if inv:
                _apply_interview(inv, item)
        for item in zios.paged(f"/v1/assessments/{a.zios_id}/results", limit=200):
            inv = invites.get(item.get("interview_id"))
            if inv:
                inv.total, inv.max_total = item.get("total"), item.get("max_total")
                inv.scoring_status = item.get("scoring_status") or inv.scoring_status
                inv.flag_count = item.get("flag_count")
    except zios.ZiosError as exc:
        raise _err(exc)
    db.commit()


# ---------------------------------------------------------------- organiser: questions

class AssessmentIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    problem_statement_id: Optional[int] = None  # a bank for this statement's teams; None = round-wide
    problem_statement: str = Field(min_length=50, max_length=20000)
    set_count: int = Field(default=5, ge=1, le=10)
    questions_per_set: int = Field(default=4, ge=2, le=6)
    points_per_question: int = Field(default=25, ge=5, le=100)
    include_general_question: bool = True
    time_limit_min: int = Field(default=30, ge=10, le=180)
    instructions: Optional[str] = Field(default=None, max_length=2000)


@router.get("/{hackathon_id}/rounds/{number}/interview")
def interview_state(hackathon_id: int, number: int, ps: Optional[int] = None, db: Session = Depends(get_db),
                    user: User = Depends(get_current_active_user)):
    hackathon, row = _staff_round(db, hackathon_id, number, user, write=False)
    a = _current(db, hackathon_id, number, ps)
    sets: list = []
    error = None
    if a and zios.configured():
        try:
            sets = _refresh(db, a)["sets"]
        except HTTPException as exc:
            error = exc.detail
    statements = db.query(ProblemStatement).filter(ProblemStatement.hackathon_id == hackathon_id).all()
    chosen = _team_statements(db, hackathon_id, number)
    in_round = {t.id for t in round_teams(db, hackathon, number, row)}
    team_counts: dict = {}
    for team_id, ps_id in chosen.items():
        if team_id in in_round:
            team_counts[ps_id] = team_counts.get(ps_id, 0) + 1
    return {
        "bank": ps,
        # Question banks of this round (tracks: one per problem statement, plus an optional round-wide one).
        "banks": [{"problem_statement_id": b.problem_statement_id, "status": b.status, "published": b.published}
                  for b in _banks(db, hackathon_id, number)],
        # How many of the round's teams submitted on each statement before this round.
        "statement_teams": {str(k): v for k, v in team_counts.items()},
        "configured": zios.configured(),
        "test_mode": zios.test_mode(),
        "round": {"number": row.number, "name": round_name(row.number, row),
                  "status": game_status(hackathon, row.number, row)},
        "assessment": _assessment_out(a),
        "sets": sets,
        "error": error,
        "can_edit": can_manage_hackathon(user, hackathon),
        "problem_statements": [{"id": p.id, "title": p.title, "description": p.description or "",
                                "track_id": p.track_id, "round_number": p.round_number} for p in statements],
        "hackathon_name": hackathon.name,
    }


@router.post("/{hackathon_id}/rounds/{number}/interview", status_code=201)
def create_assessment(hackathon_id: int, number: int, payload: AssessmentIn, db: Session = Depends(get_db),
                      user: User = Depends(get_current_active_user)):
    hackathon, row = _staff_round(db, hackathon_id, number, user)
    ps = payload.problem_statement_id
    if ps is not None and not db.query(ProblemStatement.id).filter(ProblemStatement.id == ps,
                                                                   ProblemStatement.hackathon_id == hackathon_id).first():
        raise HTTPException(status_code=400, detail="That problem statement is not in this hackathon")
    existing = _current(db, hackathon_id, number, ps)
    if existing and existing.status != "failed":
        raise HTTPException(status_code=409, detail="This round already has its interview questions"
                            if ps is None else "This problem statement already has its interview questions")
    attempt = db.query(InterviewAssessment).filter(InterviewAssessment.hackathon_id == hackathon_id,
                                                   InterviewAssessment.round_number == number).count()
    ref = f"zk-h{hackathon_id}-r{number}" + (f"-p{ps}" if ps is not None else "") + (f"-{attempt + 1}" if attempt else "")
    body = payload.model_dump(exclude={"problem_statement_id"})
    body.update({"external_ref": ref, "event_ref": f"zk-h{hackathon_id}"})
    if not body.get("instructions"):
        body.pop("instructions")
    data = _zios("POST", "/v1/assessments", body) or {}
    info = data.get("assessment") or {}
    if existing:
        existing.replaced = True
    a = db.query(InterviewAssessment).filter(InterviewAssessment.zios_id == info.get("id")).first()
    if not a:
        a = InterviewAssessment(hackathon_id=hackathon_id, round_number=number, zios_id=info["id"], external_ref=ref,
                                title=payload.title, created_by=user.id, problem_statement_id=ps)
        db.add(a)
    a.status = info.get("status") or "generating"
    a.config = info.get("config")
    a.test_mode = bool(info.get("test_mode", zios.test_mode()))
    db.commit()
    log.info("Interview assessment %s created for hackathon %s round %s by user %s", a.zios_id, hackathon_id, number, user.id)
    return _assessment_out(a)


def _owned_kit(db: Session, hackathon_id: int, number: int, user: User, kit_id: str) -> InterviewAssessment:
    _staff_round(db, hackathon_id, number, user)
    banks = _banks(db, hackathon_id, number)
    if not banks:
        raise HTTPException(status_code=404, detail="Draft the interview questions first")
    for a in banks:
        if kit_id in _kit_ids(_refresh(db, a)["sets"]):
            return a
    raise HTTPException(status_code=404, detail="That question set is not part of this round")


class QuestionEdit(BaseModel):
    model_config = {"extra": "forbid"}
    prompt: Optional[str] = Field(default=None, min_length=1, max_length=4000)
    rubric: Optional[List[dict]] = None
    topic: Optional[str] = Field(default=None, max_length=200)
    category: Optional[str] = None
    time_limit_sec: Optional[int] = Field(default=None, ge=0, le=10800)
    followups: Optional[List[str]] = None
    before_question_id: Optional[str] = None
    expected_updated_at: Optional[str] = None


def _clean_rubric(rubric: Optional[List[dict]]) -> Optional[List[dict]]:
    if rubric is None:
        return None
    out = []
    for line in rubric:
        text = str(line.get("text") or "").strip()
        try:
            points = int(line.get("points"))
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="Each rubric line needs whole-number marks")
        if not text or points < 0:
            raise HTTPException(status_code=400, detail="Each rubric line needs a text and marks of 0 or more")
        item = {"text": text, "points": points}
        if line.get("id"):
            item["id"] = str(line["id"])
        out.append(item)
    return out


@router.post("/{hackathon_id}/rounds/{number}/interview/kits/{kit_id}/questions", status_code=201)
def add_question(hackathon_id: int, number: int, kit_id: str, payload: QuestionEdit,
                 db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    _owned_kit(db, hackathon_id, number, user, kit_id)
    if not payload.prompt:
        raise HTTPException(status_code=400, detail="Write the question")
    body = payload.model_dump(exclude_unset=True, exclude={"expected_updated_at"})
    if "rubric" in body:
        body["rubric"] = [{k: v for k, v in r.items() if k != "id"} for r in _clean_rubric(payload.rubric)]
    return _zios("POST", f"/v1/kits/{kit_id}/questions", body)


@router.patch("/{hackathon_id}/rounds/{number}/interview/kits/{kit_id}/questions/{question_id}")
def edit_question(hackathon_id: int, number: int, kit_id: str, question_id: str, payload: QuestionEdit,
                  db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    _owned_kit(db, hackathon_id, number, user, kit_id)
    body = payload.model_dump(exclude_unset=True, exclude={"before_question_id"})
    if "rubric" in body:
        body["rubric"] = _clean_rubric(payload.rubric)
    return _zios("PATCH", f"/v1/kits/{kit_id}/questions/{question_id}", body)


@router.delete("/{hackathon_id}/rounds/{number}/interview/kits/{kit_id}/questions/{question_id}", status_code=204)
def delete_question(hackathon_id: int, number: int, kit_id: str, question_id: str,
                    db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    _owned_kit(db, hackathon_id, number, user, kit_id)
    _zios("DELETE", f"/v1/kits/{kit_id}/questions/{question_id}")
    return Response(status_code=204)


class ReorderIn(BaseModel):
    question_ids: List[str] = Field(min_length=1, max_length=20)


@router.post("/{hackathon_id}/rounds/{number}/interview/kits/{kit_id}/reorder")
def reorder_questions(hackathon_id: int, number: int, kit_id: str, payload: ReorderIn,
                      db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    _owned_kit(db, hackathon_id, number, user, kit_id)
    return _zios("POST", f"/v1/kits/{kit_id}/questions/reorder", {"question_ids": payload.question_ids})


class RegenerateIn(BaseModel):
    instruction: Optional[str] = Field(default=None, max_length=1000)
    expected_updated_at: Optional[str] = None


@router.post("/{hackathon_id}/rounds/{number}/interview/kits/{kit_id}/questions/{question_id}/regenerate")
def regenerate_question(hackathon_id: int, number: int, kit_id: str, question_id: str, payload: RegenerateIn,
                        db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    _owned_kit(db, hackathon_id, number, user, kit_id)
    return _zios("POST", f"/v1/kits/{kit_id}/questions/{question_id}/regenerate",
                 payload.model_dump(exclude_none=True))


@router.post("/{hackathon_id}/rounds/{number}/interview/kits/{kit_id}/regenerate")
def regenerate_set(hackathon_id: int, number: int, kit_id: str, payload: RegenerateIn,
                   db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    _owned_kit(db, hackathon_id, number, user, kit_id)
    return _zios("POST", f"/v1/kits/{kit_id}/regenerate", payload.model_dump(exclude_none=True))


class KitSettingsIn(BaseModel):
    model_config = {"extra": "forbid"}
    time_limit_min: Optional[int] = Field(default=None, ge=10, le=180)
    screenshot_interval_sec: Optional[int] = Field(default=None, ge=5, le=60)
    narration_enabled: Optional[bool] = None


@router.patch("/{hackathon_id}/rounds/{number}/interview/kits/{kit_id}/settings")
def kit_settings(hackathon_id: int, number: int, kit_id: str, payload: KitSettingsIn,
                 db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    _owned_kit(db, hackathon_id, number, user, kit_id)
    return _zios("PATCH", f"/v1/kits/{kit_id}/settings", payload.model_dump(exclude_none=True))


@router.post("/{hackathon_id}/rounds/{number}/interview/publish")
def publish(hackathon_id: int, number: int, ps: Optional[int] = None, db: Session = Depends(get_db),
            user: User = Depends(get_current_active_user)):
    _staff_round(db, hackathon_id, number, user)
    a = _need(db, hackathon_id, number, ps)
    try:
        data = zios.call("POST", f"/v1/assessments/{a.zios_id}/publish") or {}
    except zios.ZiosError as exc:
        if exc.code == "PUBLISH_VALIDATION_FAILED":
            raise HTTPException(status_code=422, detail={"message": "Some sets can't be published yet",
                                                         "sets": exc.body.get("sets") or [],
                                                         "details": exc.body.get("details") or []})
        raise _err(exc)
    sets = data.get("sets") or []
    a.published = bool(sets) and all(s.get("status") == "published" for s in sets)
    db.commit()
    log.info("Interview assessment %s published by user %s", a.zios_id, user.id)
    return {"assessment": _assessment_out(a), "sets": sets}


# ---------------------------------------------------------------- organiser: candidates

@router.get("/{hackathon_id}/rounds/{number}/interview/candidates")
def candidates(hackathon_id: int, number: int, sync: bool = False, ps: Optional[int] = None,
               db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    hackathon, row = _staff_round(db, hackathon_id, number, user, write=False)
    a = _current(db, hackathon_id, number, ps)
    if a and sync and zios.configured():
        _sync(db, a)
    invites = {}
    if a:
        for inv in db.query(InterviewInvite).options(selectinload(InterviewInvite.user), selectinload(InterviewInvite.team)) \
                .filter(InterviewInvite.assessment_id == a.id):
            invites[inv.user_id] = inv
    people = []
    for person, team in _participants(db, hackathon, row, ps):
        inv = invites.pop(person.id, None)
        people.append(_invite_out(inv) if inv else {
            "id": None, "user_id": person.id, "name": _person(person), "has_cv": bool(person.cv_path),
            "team_id": team.id, "team": team.name,
            "status": "not_invited"})
    # People invited earlier who are no longer in the round (left the team, taken off the shortlist).
    people.extend({**_invite_out(inv), "outside_round": True} for inv in invites.values())
    return {"assessment": _assessment_out(a), "candidates": people}


class InviteIn(BaseModel):
    user_ids: Optional[List[int]] = None  # None = everyone in the round without an interview yet


def _create_one(db: Session, a: InterviewAssessment, hackathon: Hackathon, row: HackathonRound, person: User,
                team: Optional[Team], sets: list) -> InterviewInvite:
    """Create one participant's interview with a callback_url, so its events reach us signed
    with the key's webhook secret even without a company endpoint."""
    kit = _pick_set(db, a, sets)
    body = {
        "kit_id": kit["kit_id"],
        "candidate": {"external_ref": f"zk-u{person.id}", "name": _person(person)[:200]},
        "send_invite": False,
        "metadata": _metadata(hackathon, row, person, team),
        "return_url": return_url(hackathon.id, row.number),
        "callback_url": f"{issuer()}/api/zios/webhook",
        "expires_in_days": 30,
    }
    data = _zios("POST", "/v1/interviews", body) or {}
    inv = InterviewInvite(assessment_id=a.id, user_id=person.id, team_id=team.id if team else None)
    db.add(inv)
    inv.zios_interview_id = data.get("interview_id")
    inv.kit_id, inv.set_label = kit["kit_id"], kit.get("set_label")
    inv.invite_link = data.get("invite_link")
    inv.expires_at = _parse_time(data.get("expires_at"))
    inv.status = data.get("status") or "invited"
    db.commit()
    return inv


@router.post("/{hackathon_id}/rounds/{number}/interview/invite")
def invite(hackathon_id: int, number: int, payload: InviteIn, ps: Optional[int] = None, db: Session = Depends(get_db),
           user: User = Depends(get_current_active_user)):
    """Make interview links now (participants can also start without this: their link is
    made when they first press Start)."""
    hackathon, row = _staff_round(db, hackathon_id, number, user)
    a = _need(db, hackathon_id, number, ps)
    sets = _published_sets(_refresh(db, a)["sets"])
    if not sets:
        raise HTTPException(status_code=409, detail="Publish the question sets before inviting anyone")
    have = {uid for (uid,) in db.query(InterviewInvite.user_id).filter(InterviewInvite.assessment_id == a.id)}
    wanted = set(payload.user_ids or [])
    people = [(p, t) for p, t in _participants(db, hackathon, row, ps)
              if p.id not in have and (payload.user_ids is None or p.id in wanted)]
    made, errors = 0, []
    for person, team in people[:500]:
        try:
            _create_one(db, a, hackathon, row, person, team, sets)
            made += 1
        except HTTPException as exc:
            db.rollback()
            errors.append({"user_id": person.id, "name": _person(person), "error": exc.detail})
            if exc.status_code in (402, 429, 503):
                break  # the rest would fail the same way
    log.info("Interview links made for %s people in hackathon %s round %s by user %s", made, hackathon_id, number, user.id)
    return {"created": made, "errors": errors}


def _staff_invite(db: Session, hackathon_id: int, number: int, invite_id: int, user: User, write: bool = True):
    _staff_round(db, hackathon_id, number, user, write=write)
    banks = {b.id: b for b in _banks(db, hackathon_id, number)}
    inv = db.query(InterviewInvite).filter(InterviewInvite.id == invite_id,
                                           InterviewInvite.assessment_id.in_(list(banks) or [0])).first()
    if not inv or not inv.zios_interview_id:
        raise HTTPException(status_code=404, detail="Interview not found")
    return banks[inv.assessment_id], inv


@router.post("/{hackathon_id}/rounds/{number}/interview/invites/{invite_id}/reissue")
def reissue(hackathon_id: int, number: int, invite_id: int, db: Session = Depends(get_db),
            user: User = Depends(get_current_active_user)):
    _, inv = _staff_invite(db, hackathon_id, number, invite_id, user)
    data = _zios("POST", f"/v1/interviews/{inv.zios_interview_id}/reissue", {"send_invite": False, "expires_in_days": 30}) or {}
    inv.invite_link = data.get("invite_link") or inv.invite_link
    inv.expires_at = _parse_time(data.get("expires_at")) or inv.expires_at
    if inv.status == "expired":
        inv.status = "invited"
    db.commit()
    return _invite_out(inv)


@router.post("/{hackathon_id}/rounds/{number}/interview/invites/{invite_id}/cancel")
def cancel(hackathon_id: int, number: int, invite_id: int, db: Session = Depends(get_db),
           user: User = Depends(get_current_active_user)):
    _, inv = _staff_invite(db, hackathon_id, number, invite_id, user)
    _zios("POST", f"/v1/interviews/{inv.zios_interview_id}/cancel", {"notify_candidate": False})
    inv.status, inv.invite_link = "cancelled", None
    db.commit()
    return _invite_out(inv)


# ---------------------------------------------------------------- organiser: evaluation and results

@router.get("/{hackathon_id}/rounds/{number}/interview/credits")
def credits(hackathon_id: int, number: int, db: Session = Depends(get_db),
            user: User = Depends(get_current_active_user)):
    _staff_round(db, hackathon_id, number, user)
    return {"test_mode": zios.test_mode(), **(_zios("GET", "/v1/credits") or {})}


class EvaluateIn(BaseModel):
    stages: List[str] = Field(min_length=1)
    invite_ids: Optional[List[int]] = None  # None = every finished interview of the round
    force: bool = False


@router.post("/{hackathon_id}/rounds/{number}/interview/evaluate", status_code=202)
def evaluate(hackathon_id: int, number: int, payload: EvaluateIn, ps: Optional[int] = None, db: Session = Depends(get_db),
             user: User = Depends(get_current_active_user)):
    _staff_round(db, hackathon_id, number, user)
    a = _need(db, hackathon_id, number, ps)
    stages = [s for s in STAGES if s in set(payload.stages)]
    if not stages or len(stages) != len(set(payload.stages)):
        raise HTTPException(status_code=400, detail="Stages are transcription, scoring and behaviour")
    body: dict = {"stages": stages, "force": payload.force, "idempotency_key": f"zk-{a.id}-{uuid.uuid4().hex}"}
    if payload.invite_ids:
        ids = [i for (i,) in db.query(InterviewInvite.zios_interview_id).filter(
            InterviewInvite.assessment_id == a.id, InterviewInvite.id.in_(payload.invite_ids),
            InterviewInvite.zios_interview_id.isnot(None))]
        if not ids:
            raise HTTPException(status_code=400, detail="None of those people has an interview")
        body["interview_ids"] = ids[:500]
    else:
        body["assessment_id"] = a.zios_id
    data = _zios("POST", "/v1/evaluations", body) or {}
    a.last_evaluation_id = data.get("evaluation_id") or a.last_evaluation_id
    queued = {r.get("interview_id") for r in data.get("runs") or []}
    if "scoring" in stages and queued:
        for inv in db.query(InterviewInvite).filter(InterviewInvite.zios_interview_id.in_(queued)):
            inv.scoring_status = "queued"
    db.commit()
    log.info("Interview evaluation %s (%s) started for hackathon %s round %s by user %s",
             a.last_evaluation_id, ",".join(stages), hackathon_id, number, user.id)
    names = {i.zios_interview_id: _person(i.user) for i in db.query(InterviewInvite).options(selectinload(InterviewInvite.user))
             .filter(InterviewInvite.assessment_id == a.id)}
    skipped = [{"name": names.get(s.get("interview_id"), "Someone"), "reason": s.get("reason")} for s in data.get("skipped") or []]
    return {"evaluation_id": data.get("evaluation_id"), "queued": len(queued),
            "credits_charged": data.get("credits_charged", 0), "skipped": skipped}


@router.get("/{hackathon_id}/rounds/{number}/interview/evaluation")
def evaluation_progress(hackathon_id: int, number: int, ps: Optional[int] = None, db: Session = Depends(get_db),
                        user: User = Depends(get_current_active_user)):
    _staff_round(db, hackathon_id, number, user, write=False)
    a = _need(db, hackathon_id, number, ps)
    if not a.last_evaluation_id:
        return None
    data = _zios("GET", f"/v1/evaluations/{a.last_evaluation_id}") or {}
    return {k: data.get(k) for k in ("evaluation_id", "stages", "total", "counts", "created_at", "completed_at")}


@router.get("/{hackathon_id}/rounds/{number}/interview/invites/{invite_id}/result")
def result(hackathon_id: int, number: int, invite_id: int, db: Session = Depends(get_db),
           user: User = Depends(get_current_active_user)):
    a, inv = _staff_invite(db, hackathon_id, number, invite_id, user, write=False)
    out = {"candidate": _invite_out(inv), "result": None, "evaluation": None, "notice": None}
    try:
        out["result"] = zios.call("GET", f"/v1/interviews/{inv.zios_interview_id}/result")
        out["evaluation"] = zios.call("GET", f"/v1/interviews/{inv.zios_interview_id}/evaluation")
    except zios.ZiosError as exc:
        if exc.code == "INTERVIEW_NOT_COMPLETED":
            out["notice"] = "not_completed"
        elif exc.status == 410:
            out["notice"] = "erased"
        else:
            raise _err(exc)
    res = out["result"]
    if res:
        inv.total, inv.max_total = res.get("total"), res.get("max_total")
        inv.scoring_status = (res.get("stages") or {}).get("scoring") or inv.scoring_status
        inv.flag_count = ((res.get("integrity") or {}).get("counts") or {}).get("total", inv.flag_count)
        db.commit()
    return out


@router.get("/{hackathon_id}/rounds/{number}/interview/invites/{invite_id}/media")
def media(hackathon_id: int, number: int, invite_id: int, screenshots_cursor: Optional[str] = None,
          db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    _, inv = _staff_invite(db, hackathon_id, number, invite_id, user, write=False)
    try:
        return zios.call("GET", f"/v1/interviews/{inv.zios_interview_id}/media",
                         params={"screenshots_cursor": screenshots_cursor} if screenshots_cursor else None)
    except zios.ZiosError as exc:
        if exc.status in (409, 410):
            return {"unavailable": exc.code, "data": [], "screenshots": []}
        raise _err(exc)


# ---------------------------------------------------------------- participant

def _my_place(db: Session, hackathon: Hackathon, row: HackathonRound, user: User):
    team = (db.query(Team).join(TeamMember, TeamMember.team_id == Team.id)
            .filter(Team.hackathon_id == hackathon.id, TeamMember.user_id == user.id).first())
    if not team:
        return None, "Join a team in this hackathon to take part"
    if not takes_part(row.number, row, team) or (row.number > 1 and not row.published):
        return team, "Your team is not in this round"
    return team, None


@router.get("/{hackathon_id}/rounds/{number}/interview/me")
def my_interview(hackathon_id: int, number: int, db: Session = Depends(get_db),
                 user: User = Depends(get_current_active_user)):
    hackathon, row = _round(db, hackathon_id, number)
    team, blocked = _my_place(db, hackathon, row, user)
    a = _bank_for(db, hackathon_id, number, team)
    inv = db.query(InterviewInvite).filter(InterviewInvite.assessment_id == a.id,
                                           InterviewInvite.user_id == user.id).first() if a else None
    status = game_status(hackathon, row.number, row)
    config = (a.config or {}) if a else {}
    ready = bool(a and a.published and zios.configured())
    reason = blocked
    if not reason and status == "upcoming":
        reason = "This round has not opened yet"
    elif not reason and status == "closed":
        reason = "This round has closed"
    elif not reason and not ready:
        reason = "The organisers are still preparing the questions"
    if inv and inv.status in DONE:
        reason = None
    elif inv and inv.status == "cancelled":
        reason = "The organisers cancelled your interview. Contact them if this is a mistake."
    return {
        "round_status": status,
        "ready": ready,
        "can_start": bool(not reason and not (inv and inv.status in DONE | {"cancelled"})),
        "reason": reason,
        "status": inv.status if inv else "not_started",
        "completed_at": inv.completed_at if inv else None,
        "time_limit_min": config.get("time_limit_min"),
        "questions": config.get("questions_per_set"),
        "set_label": inv.set_label if inv else None,
    }


@router.post("/{hackathon_id}/rounds/{number}/interview/me/start")
def start_my_interview(hackathon_id: int, number: int, db: Session = Depends(get_db),
                       user: User = Depends(get_current_active_user)):
    """The participant's ZIOS link: made on first use, reissued when it was lost or expired."""
    hackathon, row = _round(db, hackathon_id, number)
    label = round_name(row.number, row)
    team, blocked = _my_place(db, hackathon, row, user)
    if blocked:
        raise HTTPException(status_code=403, detail=blocked)
    status = game_status(hackathon, row.number, row)
    if status != "live":
        raise HTTPException(status_code=403, detail=f"{label} has {'not opened yet' if status == 'upcoming' else 'closed'}")
    a = _bank_for(db, hackathon_id, number, team)
    if not a or not a.published or not zios.configured():
        raise HTTPException(status_code=409, detail="The organisers are still preparing the questions")
    inv = db.query(InterviewInvite).filter(InterviewInvite.assessment_id == a.id, InterviewInvite.user_id == user.id).first()
    if inv and inv.status in DONE:
        raise HTTPException(status_code=409, detail="You have already finished this interview")
    if inv and inv.status == "cancelled":
        raise HTTPException(status_code=409, detail="The organisers cancelled your interview")
    if not inv:
        sets = _published_sets(_refresh(db, a)["sets"])
        if not sets:
            raise HTTPException(status_code=409, detail="The organisers are still preparing the questions")
        try:
            inv = _create_one(db, a, hackathon, row, user, team, sets)
        except IntegrityError:  # a double click made it already
            db.rollback()
            inv = db.query(InterviewInvite).filter(InterviewInvite.assessment_id == a.id,
                                                   InterviewInvite.user_id == user.id).first()
    expired = inv.expires_at and inv.expires_at < dt.datetime.utcnow()
    if not inv.invite_link or expired or inv.status == "expired":
        data = _zios("POST", f"/v1/interviews/{inv.zios_interview_id}/reissue", {"send_invite": False, "expires_in_days": 30}) or {}
        inv.invite_link = data.get("invite_link")
        inv.expires_at = _parse_time(data.get("expires_at"))
        if inv.status == "expired":
            inv.status = "invited"
        db.commit()
    if not inv.invite_link:
        raise HTTPException(status_code=502, detail="ZIOS didn't return a link. Try again in a moment.")
    log.info("User %s opened their interview for hackathon %s round %s", user.id, hackathon_id, number)
    return {"url": inv.invite_link}


# ---------------------------------------------------------------- webhook

@webhook_router.post("/webhook", status_code=204)
async def zios_webhook(request: Request, db: Session = Depends(get_db)):
    raw = await request.body()
    if not zios.verify_signature(raw, request.headers.get("x-zios-signature")):
        raise HTTPException(status_code=401, detail="Bad signature")
    try:
        event = json.loads(raw)
    except ValueError:
        raise HTTPException(status_code=400, detail="Not JSON")
    delivery, name, data = str(event.get("id") or ""), str(event.get("event") or ""), event.get("data") or {}
    if delivery:
        if db.get(ZiosDelivery, delivery):
            return Response(status_code=204)
        db.add(ZiosDelivery(id=delivery, event=name[:100]))
    handle_event(db, name, data)
    try:
        db.commit()
    except IntegrityError:  # the same delivery, handled in parallel
        db.rollback()
    return Response(status_code=204)


def handle_event(db: Session, name: str, data: dict) -> None:
    if name.startswith("assessment."):
        a = db.query(InterviewAssessment).filter(InterviewAssessment.zios_id == data.get("assessment_id")).first()
        if a:
            a.status = data.get("status") or ("failed" if name == "assessment.failed" else "drafted")
            a.error = data.get("error")
        return
    inv = db.query(InterviewInvite).filter(InterviewInvite.zios_interview_id == data.get("interview_id")).first()
    if not inv:
        return
    now = dt.datetime.utcnow()
    if name == "interview.started":
        if inv.status not in DONE:
            inv.status = "live"
        inv.started_at = inv.started_at or now
    elif name == "interview.completed":
        inv.status = "completed" if inv.status not in DONE else inv.status
        inv.completed_at = inv.completed_at or now
        inv.time_expired = data.get("reason") == "time_expired"
        inv.invite_link = None  # spent
    elif name == "interview.expired":
        if inv.status == "invited":
            inv.status = "expired"
    elif name == "interview.cancelled":
        inv.status, inv.invite_link = "cancelled", None
    elif name in ("evaluation.completed", "evaluation.failed"):
        scoring = (data.get("stages") or {}).get("scoring")
        if scoring:
            inv.scoring_status = scoring
        if data.get("total") is not None:
            inv.total, inv.max_total = data.get("total"), data.get("max_total")
