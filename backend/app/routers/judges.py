"""The judges' panel (docs/judges-portal.md).

Judges set up a profile (about them, expertise, contact, a pledge), say which contests
or tracks they'd like to judge, see their next session, and read the reports and their
own marks for the contests they judge. Organisers confirm judges per contest or track.
"""
import csv
import datetime as dt
import io
import logging
from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, field_validator
from sqlalchemy.orm import Session, selectinload

from app.auth import get_current_active_user, require_permission
from app.database import get_db
from app.models import (
    Evaluation, Hackathon, HackathonRound, JudgeAssignment, JudgeProfile, JudgeScore, Submission, Team, Track,
    User, UserRole,
)
from app.routers.common import can_manage_hackathon, can_see_hackathon
from app.schemas import JUDGE_AREAS, _areas
from app.services.file_storage import save_upload
from app.services import judging
from app.services.rounds import published_result_rounds

log = logging.getLogger(__name__)

router = APIRouter()  # /api/judges
staff_router = APIRouter()  # /api/hackathons/{id}/judges

PANEL_ROLES = {UserRole.judge, UserRole.admin, UserRole.superadmin}
KINDS = {"tech", "non_tech", "both"}
CHECKLIST_KEYS = {"guide", "meet", "reports", "onboarding", "rubric", "statements"}
PHOTO_TYPES = {".png", ".jpg", ".jpeg", ".webp"}
MAX_PHOTO = 2 * 1024 * 1024


def _utc(value: Optional[dt.datetime]) -> Optional[str]:
    return value.isoformat() + "Z" if value else None


def _panel_user(user: User = Depends(get_current_active_user)) -> User:
    if user.role not in PANEL_ROLES:
        raise HTTPException(status_code=403, detail="The judges' panel is for judges")
    return user


def _profile(db: Session, user: User) -> JudgeProfile:
    row = db.get(JudgeProfile, user.id)
    if not row:
        row = JudgeProfile(user_id=user.id, full_name=user.display_name, show_public=True, whatsapp=True)
        db.add(row)
        db.flush()
    return row


def _ended(h: Hackathon, now: dt.datetime) -> bool:
    end = h.end_date or h.submission_deadline
    return bool(end and end < now)


# ------------------------------------------------------------------ profile
class ProfileIn(BaseModel):
    full_name: Optional[str] = None
    designation: Optional[str] = None
    company: Optional[str] = None
    industry: Optional[str] = None
    experience: Optional[str] = None
    linkedin: Optional[str] = None
    bio: Optional[str] = None
    areas: Optional[List[str]] = None
    judges_kind: Optional[str] = None
    availability: Optional[List[str]] = None
    mobile: Optional[str] = None
    city: Optional[str] = None
    country: Optional[str] = None
    timezone: Optional[str] = None
    linked_orgs: Optional[str] = None
    show_public: Optional[bool] = None
    whatsapp: Optional[bool] = None
    # The four pledge commitments, all ticked.
    pledge: Optional[bool] = None
    # Setup finished: needs every required field and the pledge.
    finish: Optional[bool] = None

    @field_validator("full_name", "designation", "company", "industry", "experience", "city", "country", "timezone")
    @classmethod
    def _short(cls, v):
        if v is None:
            return None
        v = v.strip()
        if len(v) > 120:
            raise ValueError("Keep this under 120 characters")
        return v or None

    @field_validator("linkedin")
    @classmethod
    def _linkedin(cls, v):
        if v is None:
            return None
        v = v.strip()
        if len(v) > 200:
            raise ValueError("The LinkedIn link is too long")
        return v or None

    @field_validator("bio")
    @classmethod
    def _bio(cls, v):
        if v is None:
            return None
        v = v.strip()
        if len(v) > 300:
            raise ValueError("The short bio can be up to 300 characters")
        return v or None

    @field_validator("linked_orgs")
    @classmethod
    def _orgs(cls, v):
        if v is None:
            return None
        v = v.strip()
        if len(v) > 500:
            raise ValueError("Keep this under 500 characters")
        return v or None

    @field_validator("mobile")
    @classmethod
    def _mobile(cls, v):
        if v is None:
            return None
        v = v.strip()
        if v and not all(c.isdigit() or c in "+ -()" for c in v):
            raise ValueError("Enter a phone number using digits, spaces and +")
        if len(v) > 25:
            raise ValueError("The phone number is too long")
        return v or None

    @field_validator("areas")
    @classmethod
    def _areas_ok(cls, v):
        return _areas(v, most=4)

    @field_validator("judges_kind")
    @classmethod
    def _kind(cls, v):
        if v is not None and v not in KINDS:
            raise ValueError("Choose tech, non-tech or both")
        return v

    @field_validator("availability")
    @classmethod
    def _availability(cls, v):
        if v is None:
            return None
        allowed = ["Weekday evenings", "Saturdays", "Sundays", "Weekday daytime"]
        bad = [a for a in v if a not in allowed]
        if bad:
            raise ValueError(f"Unknown availability: {bad[0]}")
        return [a for a in allowed if a in v]


def profile_out(row: JudgeProfile, user: User) -> dict:
    return {
        "username": user.username,
        "email": user.email,
        "must_change_password": bool(user.must_change_password),
        "has_password": user.has_password,
        "full_name": row.full_name or user.display_name,
        "designation": row.designation,
        "company": row.company,
        "industry": row.industry,
        "experience": row.experience,
        "linkedin": row.linkedin,
        "bio": row.bio,
        "photo_path": row.photo_path,
        "areas": row.areas or [],
        "judges_kind": row.judges_kind,
        "availability": row.availability or [],
        "mobile": row.mobile,
        "city": row.city,
        "country": row.country,
        "timezone": row.timezone,
        "linked_orgs": row.linked_orgs,
        "show_public": bool(row.show_public),
        "whatsapp": bool(row.whatsapp),
        "pledge_signed_at": _utc(row.pledge_signed_at),
        "setup_done_at": _utc(row.setup_done_at),
        "checklist": row.checklist or {},
        "area_choices": JUDGE_AREAS,
    }


@router.get("/me")
def my_profile(db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    row = _profile(db, user)
    db.commit()
    return profile_out(row, user)


# Steps 1 and 2 of setup: a judge can't finish (or use the panel) without them.
REQUIRED_SETUP = [
    ("full_name", "full name"), ("designation", "designation"), ("company", "company"), ("industry", "industry"),
    ("experience", "years of experience"), ("linkedin", "LinkedIn profile"), ("areas", "areas of expertise"),
    ("judges_kind", "what you judge"), ("availability", "availability"), ("mobile", "mobile number"),
    ("city", "city"), ("country", "country"), ("timezone", "time zone"),
]


@router.put("/me")
def update_my_profile(payload: ProfileIn, db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    row = _profile(db, user)
    fields = payload.model_fields_set - {"pledge", "finish"}
    for field in fields:
        value = getattr(payload, field)
        if field in ("show_public", "whatsapp") and value is None:
            continue
        setattr(row, field, value)
    if "full_name" in fields and payload.full_name:
        user.display_name = payload.full_name
    if payload.pledge and not row.pledge_signed_at:
        row.pledge_signed_at = dt.datetime.utcnow()
    if payload.finish:
        missing = [label for field, label in REQUIRED_SETUP if not getattr(row, field)]
        if missing:
            raise HTTPException(status_code=400, detail="Fill in these first: " + ", ".join(missing))
        if not row.pledge_signed_at:
            raise HTTPException(status_code=400, detail="Tick all four commitments in the judge pledge to finish")
        row.setup_done_at = row.setup_done_at or dt.datetime.utcnow()
    db.commit()
    return profile_out(row, user)


@router.post("/me/photo")
async def upload_photo(file: UploadFile = File(...), db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    name = (file.filename or "").lower()
    if not any(name.endswith(ext) for ext in PHOTO_TYPES):
        raise HTTPException(status_code=400, detail="Upload a JPG, PNG or WebP photo")
    data = await file.read()
    if len(data) > MAX_PHOTO:
        raise HTTPException(status_code=413, detail="The photo can be up to 2 MB")
    await file.seek(0)
    row = _profile(db, user)
    row.photo_path = await save_upload(file)
    db.commit()
    return profile_out(row, user)


@router.delete("/me/photo")
def remove_photo(db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    row = _profile(db, user)
    row.photo_path = None
    db.commit()
    return profile_out(row, user)


class ChecklistIn(BaseModel):
    key: str
    done: bool


@router.put("/me/checklist")
def tick(payload: ChecklistIn, db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    if payload.key not in CHECKLIST_KEYS:
        raise HTTPException(status_code=400, detail="Unknown checklist item")
    row = _profile(db, user)
    row.checklist = {**(row.checklist or {}), payload.key: payload.done}
    db.commit()
    return row.checklist


# ------------------------------------------------------------------ contests
def _mine(db: Session, user: User) -> List[JudgeAssignment]:
    return (
        db.query(JudgeAssignment)
        .options(selectinload(JudgeAssignment.track))
        .filter(JudgeAssignment.user_id == user.id)
        .all()
    )


def _judge_tracks(db: Session, user: User):
    """The judge's confirmed (contest, track) pairs, upcoming first."""
    now = dt.datetime.utcnow()
    rows = []
    for a in judging.confirmed(db, user):
        h = db.get(Hackathon, a.hackathon_id)
        if not h:
            continue
        track = a.track
        at, url = judging.session(h, track)
        rows.append((h, track, at, url, _ended(h, now)))
    rows.sort(key=lambda r: (r[4], r[2] or r[0].end_date or dt.datetime.max))
    return rows


def _track_card(db: Session, user: User, h: Hackathon, track: Optional[Track], at, url, ended: bool) -> dict:
    teams = judging.finalist_teams(db, h, track)
    subs = [s for s in (judging.judged_submission(t) for t in teams) if s]
    scored = sum(1 for s in subs if any(j.judge_id == user.id for j in s.judge_scores))
    opens = judging.reports_from(h, track)
    return {
        "hackathon_id": h.id, "hackathon_name": h.name, "partner_name": h.partner_name,
        "track_id": track.id if track else None, "track_name": track.name if track else None,
        "start_date": _utc(h.start_date), "end_date": _utc(h.end_date),
        "judging_at": _utc(at), "meet_url": url, "ended": ended,
        "teams": len(teams), "scored": scored, "winners": judging.winners_count(h),
        "reports_open": judging.reports_open(h, track), "reports_from": _utc(opens),
    }


@router.get("/me/dashboard")
def dashboard(db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    row = _profile(db, user)
    db.commit()
    cards = [_track_card(db, user, *r) for r in _judge_tracks(db, user)]
    current = next((c for c in cards if not c["ended"]), None)
    brief = None
    if current:
        h = db.get(Hackathon, current["hackathon_id"])
        b = judging.brief(h)
        brief = {k: b[k] for k in ("onboarding_at", "onboarding_url", "onboarding_note", "review_minutes", "pitch_minutes", "qa_minutes")}
        brief["statements_at"] = b["statements_at"] or _utc(h.start_date)
    return {
        "name": row.full_name or user.display_name or user.username,
        "setup_done": bool(row.setup_done_at),
        "checklist": row.checklist or {},
        "current": current,
        "brief": brief,
        "assignments": cards,
    }


@router.get("/me/hackathons")
def contests(db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    """Only the contests (and tracks) the judge is assigned to."""
    out: dict = {}
    for h, track, at, url, ended in _judge_tracks(db, user):
        c = out.setdefault(h.id, {"id": h.id, "name": h.name, "partner_name": h.partner_name,
                                  "start_date": _utc(h.start_date), "end_date": _utc(h.end_date), "ended": ended, "tracks": []})
        c["tracks"].append(_track_card(db, user, h, track, at, url, ended))
    return list(out.values())


def _my_track(db: Session, user: User, hackathon_id: int, track_id: Optional[int]):
    """The contest and one of the judge's tracks in it (the first when none is named)."""
    h = db.get(Hackathon, hackathon_id)
    rows = judging.confirmed(db, user, hackathon_id) if h else []
    if not rows:
        raise HTTPException(status_code=404, detail="You are not judging this contest")
    whole = any(a.track_id is None for a in rows)
    mine = [a.track for a in rows if a.track] if not whole else list(h.tracks)
    if track_id is not None:
        track = next((t for t in mine if t.id == track_id), None)
        if track is None:
            raise HTTPException(status_code=404, detail="You are not judging this track")
    else:
        track = mine[0] if mine else None
    return h, track, mine


def _team_row(db: Session, user: User, team: Team) -> dict:
    sub = judging.judged_submission(team)
    mark = next((j for j in sub.judge_scores if j.judge_id == user.id), None) if sub else None
    return {
        "team_id": team.id, "name": team.name, "members": len(team.members),
        "submission_id": sub.id if sub else None,
        "ai_score": sub.evaluation.total_score if sub and sub.evaluation else None,
        "my_score": mark.score if mark else None,
    }


@router.get("/me/hackathons/{hackathon_id}/teams")
def my_teams(hackathon_id: int, track_id: Optional[int] = None, db: Session = Depends(get_db),
             user: User = Depends(_panel_user)):
    h, track, mine = _my_track(db, user, hackathon_id, track_id)
    at, url = judging.session(h, track)
    teams = judging.finalist_teams(db, h, track)
    is_open = judging.reports_open(h, track)
    return {
        "hackathon": {"id": h.id, "name": h.name, "partner_name": h.partner_name},
        "track": {"id": track.id, "name": track.name} if track else None,
        "tracks": [{"id": t.id, "name": t.name} for t in mine],
        "judging_at": _utc(at), "meet_url": url, "winners": judging.winners_count(h),
        "reports_open": is_open, "reports_from": _utc(judging.reports_from(h, track)),
        "count": len(teams),
        "teams": [_team_row(db, user, t) for t in teams] if is_open else [],
    }


def _my_team(db: Session, user: User, hackathon_id: int, team_id: int):
    team = db.get(Team, team_id)
    if not team or team.hackathon_id != hackathon_id:
        raise HTTPException(status_code=404, detail="Team not found")
    h, track, _ = _my_track(db, user, hackathon_id, team.track_id) if team.track_id else _my_track(db, user, hackathon_id, None)
    if not any(t.id == team.id for t in judging.finalist_teams(db, h, track)):
        raise HTTPException(status_code=404, detail="This team is not one of your finalists")
    if not judging.reports_open(h, track):
        opens = judging.reports_from(h, track)
        raise HTTPException(status_code=403, detail=f"Teams open on judging day{opens and ' (' + opens.strftime('%d %b') + ')' or ''}")
    return h, track, team


def _rubric_out(db: Session, h: Hackathon, track: Optional[Track]) -> dict:
    criteria = judging.judge_rubric(track)
    return {"criteria": criteria, "total": sum(c["max"] for c in criteria), "custom": criteria is not judging.DEFAULT_JUDGE_RUBRIC}


@router.get("/me/hackathons/{hackathon_id}/teams/{team_id}")
def my_team(hackathon_id: int, team_id: int, db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    h, track, team = _my_team(db, user, hackathon_id, team_id)
    sub = judging.judged_submission(team)
    ev = sub.evaluation if sub else None
    mark = next((j for j in sub.judge_scores if j.judge_id == user.id), None) if sub else None
    cats = []
    if ev:
        maxes = ev.category_max_points or {}
        for name, score in (ev.category_scores or {}).items():
            cats.append({"name": name, "score": score, "max": maxes.get(name) or 0})
    from app.models import ParticipantProfile

    profiles = {p.user_id: p for p in db.query(ParticipantProfile).filter(ParticipantProfile.user_id.in_({m.user_id for m in team.members} or {0}))}
    members = []
    for m in sorted(team.members, key=lambda m: (m.role != "leader", m.id)):
        p = profiles.get(m.user_id)
        # No email or phone: judges see who the team is, not how to reach them.
        members.append({"user_id": m.user_id, "name": (p.full_name if p else None) or m.user.display_name or m.user.username,
                        "college": p.college if p else None, "leader": m.role == "leader",
                        "course": p.course if p else None, "grad_year": p.grad_year if p else None,
                        "city": p.city if p else None})
    ps = sub.problem_statement if sub else None
    work = sorted(team.submissions or [], key=lambda x: (x.round_number or 0, x.created_at or dt.datetime.min, x.id))
    return {
        "hackathon": {"id": h.id, "name": h.name},
        "track": {"id": track.id, "name": track.name} if track else None,
        "team": {"id": team.id, "name": team.name, "members": members},
        "submission": {
            "id": sub.id, "type": sub.type.value if hasattr(sub.type, "value") else sub.type,
            "submission_url": sub.submission_url, "github_url": sub.github_url, "ppt_url": sub.ppt_url,
            "round_number": sub.round_number, "submitted_at": _utc(sub.created_at),
        } if sub else None,
        "problem_statement": {"id": ps.id, "title": ps.title, "description": ps.description} if ps else None,
        "work": [{"id": x.id, "round_number": x.round_number, "type": x.type.value if hasattr(x.type, "value") else x.type,
                  "title": x.problem_statement.title if x.problem_statement else None,
                  "ai_score": x.evaluation.total_score if x.evaluation else None,
                  "submitted_at": _utc(x.created_at), "judged": bool(sub and x.id == sub.id)} for x in work],
        "report": {
            "ai_score": ev.total_score, "verdict": ev.verdict, "categories": cats,
            "strengths": ev.key_strengths or [], "improvements": ev.areas_for_improvement or [],
            "flags": [str(f) for f in (ev.review_flags or [])], "questions": ev.judge_questions or [],
            "summary": ev.overall_assessment,
        } if ev else None,
        "games": judging.team_games(db, h, team),
        "interviews": judging.team_interviews(db, h, team),
        "rubric": _rubric_out(db, h, track),
        "mine": {"score": mark.score, "marks": mark.marks or {}, "comment": mark.comment} if mark else None,
    }


def _pdf(data: bytes, name: str) -> Response:
    safe = "".join(c if c.isalnum() or c in "-_" else "_" for c in name)[:60].strip("_").lower() or "file"
    return Response(content=data, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="{safe}.pdf"', "Cache-Control": "private, no-store"})


@router.get("/me/hackathons/{hackathon_id}/teams/{team_id}/report.pdf")
def team_report_pdf(hackathon_id: int, team_id: int, db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    """The AI evaluation report of the team's judged submission, as the PDF organisers download."""
    from app.routers.reports import _build_submission_report
    from app.services.pdf_generator import generate_pdf

    h, _, team = _my_team(db, user, hackathon_id, team_id)
    sub = judging.judged_submission(team)
    if not sub or not sub.evaluation:
        raise HTTPException(status_code=404, detail="The AI report is not ready for this team")
    return _pdf(generate_pdf(_build_submission_report(sub, team, sub.problem_statement, h)), f"{team.name}-report")


@router.get("/me/hackathons/{hackathon_id}/teams/{team_id}/statement.pdf")
def team_statement_pdf(hackathon_id: int, team_id: int, db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    """The problem statement the team answered."""
    from app.services.pdf_generator import generate_problem_statement_pdf

    h, _, team = _my_team(db, user, hackathon_id, team_id)
    sub = judging.judged_submission(team)
    ps = sub.problem_statement if sub else None
    if not ps:
        raise HTTPException(status_code=404, detail="No problem statement for this team")
    return _pdf(generate_problem_statement_pdf({"title": ps.title, "description": ps.description, "file_path": ps.file_path,
                                                "hackathon_name": h.name}), ps.title)


class TeamScoreIn(BaseModel):
    marks: dict
    comment: Optional[str] = None

    @field_validator("comment")
    @classmethod
    def _comment(cls, v):
        if v is None:
            return None
        v = v.strip()
        if len(v) > 2000:
            raise ValueError("Keep your note under 2000 characters")
        return v or None


@router.put("/me/hackathons/{hackathon_id}/teams/{team_id}/score")
def score_team(hackathon_id: int, team_id: int, payload: TeamScoreIn, db: Session = Depends(get_db),
               user: User = Depends(_panel_user)):
    h, track, team = _my_team(db, user, hackathon_id, team_id)
    sub = judging.judged_submission(team)
    if not sub:
        raise HTTPException(status_code=400, detail="This team has not submitted anything to score")
    criteria = judging.judge_rubric(track)
    marks = {}
    for c in criteria:
        value = payload.marks.get(c["name"])
        if not isinstance(value, int) or isinstance(value, bool) or not 0 <= value <= c["max"]:
            raise HTTPException(status_code=400, detail=f'Give "{c["name"]}" a whole number from 0 to {c["max"]}')
        marks[c["name"]] = value
    total = sum(marks.values())
    mark = db.query(JudgeScore).filter(JudgeScore.submission_id == sub.id, JudgeScore.judge_id == user.id).first()
    if mark:
        mark.score, mark.marks, mark.comment = total, marks, payload.comment
    else:
        mark = JudgeScore(submission_id=sub.id, judge_id=user.id, score=total, marks=marks, comment=payload.comment)
        db.add(mark)
    db.commit()
    log.info("Judge %s scored team %s (submission %s): %s", user.id, team.id, sub.id, total)
    return {"score": total, "marks": marks, "comment": mark.comment}


@router.get("/me/rubric")
def my_rubric(hackathon_id: Optional[int] = None, track_id: Optional[int] = None, db: Session = Depends(get_db),
              user: User = Depends(_panel_user)):
    """The track's judge rubric and, for reference, the rubric the teams' files were scored with."""
    if hackathon_id is None:
        rows = _judge_tracks(db, user)
        if not rows:
            return {"hackathon": None, "track": None, "tracks": [], "rubric": {"criteria": judging.DEFAULT_JUDGE_RUBRIC, "total": 1000, "custom": False}, "files": None}
        hackathon_id = rows[0][0].id
        track_id = rows[0][1].id if rows[0][1] else None
    h, track, mine = _my_track(db, user, hackathon_id, track_id)
    return {
        "hackathon": {"id": h.id, "name": h.name},
        "track": {"id": track.id, "name": track.name} if track else None,
        "tracks": [{"hackathon_id": hh.id, "hackathon_name": hh.name, "track_id": t.id if t else None, "track_name": t.name if t else None}
                   for hh, t, *_ in _judge_tracks(db, user)],
        "rubric": _rubric_out(db, h, track),
        "files": judging.file_rubric(db, h, track),
    }


class InterestIn(BaseModel):
    hackathon_id: int
    track_id: Optional[int] = None


def _assignment(db: Session, hackathon_id: int, track_id: Optional[int], user_id: int) -> Optional[JudgeAssignment]:
    q = db.query(JudgeAssignment).filter(
        JudgeAssignment.hackathon_id == hackathon_id, JudgeAssignment.user_id == user_id
    )
    q = q.filter(JudgeAssignment.track_id.is_(None)) if track_id is None else q.filter(JudgeAssignment.track_id == track_id)
    return q.first()


def _check_track(db: Session, hackathon_id: int, track_id: Optional[int]) -> Hackathon:
    h = db.get(Hackathon, hackathon_id)
    if not h:
        raise HTTPException(status_code=404, detail="Hackathon not found")
    if track_id is not None and not any(t.id == track_id for t in h.tracks):
        raise HTTPException(status_code=400, detail="That track is not part of this hackathon")
    return h


ASSIGNED_ONLY = "Judges are assigned to tracks by the Zeckathon team. Write to contactus@zetheta.com to judge a contest."


@router.post("/me/interest", status_code=status.HTTP_201_CREATED)
def show_interest(payload: InterestIn, user: User = Depends(_panel_user)):
    raise HTTPException(status_code=403, detail=ASSIGNED_ONLY)


@router.delete("/me/interest", status_code=status.HTTP_204_NO_CONTENT)
def withdraw_interest(hackathon_id: int, track_id: Optional[int] = None, user: User = Depends(_panel_user)):
    raise HTTPException(status_code=403, detail=ASSIGNED_ONLY)


# ------------------------------------------------------------------ reports
def _report_contests(db: Session, user: User) -> List[Hackathon]:
    ids = {a.hackathon_id for a in _mine(db, user) if a.status == "confirmed"}
    ids |= {
        hid for (hid,) in db.query(Team.hackathon_id)
        .join(Submission, Submission.team_id == Team.id)
        .join(JudgeScore, JudgeScore.submission_id == Submission.id)
        .filter(JudgeScore.judge_id == user.id).distinct()
    }
    return db.query(Hackathon).filter(Hackathon.id.in_(ids or {0})).order_by(Hackathon.start_date.desc()).all()


def _scope(db: Session, user: User, h: Hackathon) -> Optional[set]:
    """Track ids the judge judges in this contest, or None for every team."""
    rows = [a for a in _mine(db, user) if a.hackathon_id == h.id and a.status == "confirmed"]
    if not rows or any(a.track_id is None for a in rows):
        return None
    return {a.track_id for a in rows}


def _ranks(db: Session, h: Hackathon) -> dict:
    """submission id -> place (1, 2, 3...) on published submission-round leaderboards."""
    from app.routers.leaderboard import _build_leaderboard

    ranks = {}
    for n in published_result_rounds(db, h.id):
        entries = [e for e in _build_leaderboard(db, h.id, n) if e.submission_id]
        by_track: dict = {}
        for e in entries:
            by_track.setdefault(e.track_id, []).append(e)
        for group in by_track.values():
            for i, e in enumerate(sorted(group, key=lambda e: e.total_score, reverse=True), start=1):
                ranks[e.submission_id] = i
    return ranks


def _submissions(db: Session, h: Hackathon, scope: Optional[set]):
    q = (
        db.query(Submission, Team)
        .join(Team, Team.id == Submission.team_id)
        .options(selectinload(Submission.evaluation), selectinload(Submission.judge_scores))
        .filter(Team.hackathon_id == h.id)
    )
    rows = q.all()
    if scope is not None:
        rows = [(s, t) for s, t in rows if t.track_id in scope]
    return rows


def _flags(ev: Optional[Evaluation]) -> List[str]:
    if not ev:
        return []
    return [str(f) for f in (ev.review_flags or []) if f][:3]


@router.get("/me/reports")
def report_contests(db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    out = []
    for h in _report_contests(db, user):
        tracks = [a.track.name for a in _mine(db, user) if a.hackathon_id == h.id and a.track and a.status == "confirmed"]
        out.append({"id": h.id, "name": h.name, "tracks": tracks, "start_date": _utc(h.start_date)})
    return out


def _report_hackathon(db: Session, user: User, hackathon_id: int) -> Hackathon:
    h = db.get(Hackathon, hackathon_id)
    if not h or h.id not in {x.id for x in _report_contests(db, user)}:
        raise HTTPException(status_code=404, detail="You don't judge this contest")
    return h


@router.get("/me/reports/{hackathon_id}")
def report(hackathon_id: int, db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    h = _report_hackathon(db, user, hackathon_id)
    scope = _scope(db, user, h)
    ranks = _ranks(db, h)
    names = {t.id: t.name for t in h.tracks}
    subs = []
    for s, t in _submissions(db, h, scope):
        ev = s.evaluation
        mine = next((j for j in s.judge_scores if j.judge_id == user.id), None)
        subs.append({
            "submission_id": s.id, "team_name": t.name, "track_name": names.get(t.track_id),
            "round_number": s.round_number, "type": s.type.value if hasattr(s.type, "value") else s.type,
            "ai_score": ev.total_score if ev else None, "verdict": ev.verdict if ev else None,
            "my_mark": mine.score if mine else None, "my_comment": mine.comment if mine else None,
            "rank": ranks.get(s.id), "flags": _flags(ev), "needs_review": bool(ev and ev.needs_review),
        })
    subs.sort(key=lambda x: (x["ai_score"] is None, -(x["ai_score"] or 0)))
    winners = sorted(({"rank": x["rank"], "team_name": x["team_name"], "track_name": x["track_name"]}
                      for x in subs if x["rank"] and x["rank"] <= 3), key=lambda w: (w["track_name"] or "", w["rank"]))
    if h.winner_rules and ranks:
        # The contest has winner rules (one winner per college, ...): list the winners they give.
        from app.services.winners import pick_winners

        picked = pick_winners(db, h)
        winners = [{"rank": w["place"], "team_name": w["team_name"], "track_name": t["track_name"]}
                   for t in picked["tracks"] if scope is None or t["track_id"] in scope for w in t["winners"]]
    return {
        "hackathon": {"id": h.id, "name": h.name, "partner_name": h.partner_name,
                      "start_date": _utc(h.start_date), "end_date": _utc(h.end_date)},
        "tracks": sorted({names[i] for i in scope}) if scope else [],
        "submissions": subs,
        "scored_by_me": sum(1 for x in subs if x["my_mark"] is not None),
        "winners": winners,
    }


@router.get("/me/reports/{hackathon_id}/submissions/{submission_id}")
def report_detail(hackathon_id: int, submission_id: int, db: Session = Depends(get_db),
                  user: User = Depends(_panel_user)):
    h = _report_hackathon(db, user, hackathon_id)
    scope = _scope(db, user, h)
    found = next(((s, t) for s, t in _submissions(db, h, scope) if s.id == submission_id), None)
    if not found:
        raise HTTPException(status_code=404, detail="Submission not found")
    s, t = found
    ev = s.evaluation
    mine = next((j for j in s.judge_scores if j.judge_id == user.id), None)
    cats = []
    if ev:
        maxes = ev.category_max_points or {}
        for name, score in (ev.category_scores or {}).items():
            top = maxes.get(name) or 0
            cats.append({"name": name, "score": score, "max": top,
                         "percent": round(100 * score / top) if top else None})
    return {
        "submission_id": s.id, "team_name": t.name,
        "track_name": next((x.name for x in h.tracks if x.id == t.track_id), None),
        "type": s.type.value if hasattr(s.type, "value") else s.type,
        "submission_url": s.submission_url, "github_url": s.github_url, "ppt_url": s.ppt_url,
        "ai_score": ev.total_score if ev else None, "verdict": ev.verdict if ev else None,
        "categories": cats,
        "strengths": (ev.key_strengths or []) if ev else [],
        "improvements": (ev.areas_for_improvement or []) if ev else [],
        "flags": [str(f) for f in (ev.review_flags or [])] if ev else [],
        "questions": (ev.judge_questions or []) if ev else [],
        "summary": ev.overall_assessment if ev else None,
        "my_mark": mine.score if mine else None, "my_comment": mine.comment if mine else None,
        "rank": _ranks(db, h).get(s.id),
    }


@router.get("/me/reports/{hackathon_id}/export.csv")
def export_scores(hackathon_id: int, db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    h = _report_hackathon(db, user, hackathon_id)
    data = report(hackathon_id, db, user)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Team", "Track", "Round", "AI score (out of 1000)", "Your mark (out of 1000)", "Your note", "Place"])
    for x in data["submissions"]:
        w.writerow([x["team_name"], x["track_name"] or "", x["round_number"], x["ai_score"] if x["ai_score"] is not None else "",
                    x["my_mark"] if x["my_mark"] is not None else "", x["my_comment"] or "", x["rank"] or ""])
    name = "".join(c if c.isalnum() else "-" for c in h.name).strip("-").lower() or "contest"
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="{name}-my-scores.csv"'})


# ------------------------------------------------------------------ certificates
def _certificates(db: Session, user: User) -> List[tuple]:
    now = dt.datetime.utcnow()
    out = []
    for a in _mine(db, user):
        if a.status != "confirmed":
            continue
        h = db.get(Hackathon, a.hackathon_id)
        if h and _ended(h, now):
            out.append((h, a.track))
    return out


@router.get("/me/certificates")
def certificates(db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    seen, out = set(), []
    for h, track in _certificates(db, user):
        if h.id in seen:
            continue
        seen.add(h.id)
        out.append({"hackathon_id": h.id, "name": h.name, "date": _utc(h.end_date or h.start_date)})
    return out


@router.get("/me/certificates/{hackathon_id}.pdf")
def certificate_pdf(hackathon_id: int, db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    match = [(h, t) for h, t in _certificates(db, user) if h.id == hackathon_id]
    if not match:
        raise HTTPException(status_code=404, detail="No certificate for this contest yet")
    h = match[0][0]
    tracks = sorted({t.name for _, t in match if t})
    row = _profile(db, user)
    name = row.full_name or user.display_name or user.username
    from fpdf import FPDF

    pdf = FPDF(orientation="L", unit="mm", format="A4")
    pdf.add_page()
    pdf.set_fill_color(11, 12, 26)
    pdf.rect(0, 0, 297, 210, "F")
    pdf.set_draw_color(205, 180, 247)
    pdf.set_line_width(0.6)
    pdf.rect(12, 12, 273, 186)

    def line(text, size, style="", color=(238, 240, 255), gap=0):
        pdf.set_font("Helvetica", style, size)
        pdf.set_text_color(*color)
        pdf.cell(0, size * 0.55, _latin(text), align="C", new_x="LMARGIN", new_y="NEXT")
        if gap:
            pdf.ln(gap)

    pdf.set_y(38)
    line("ZECKATHON", 14, "B", (205, 180, 247), 6)
    line("Certificate of Judging", 30, "B", gap=10)
    line("This certifies that", 13, color=(174, 179, 212), gap=4)
    line(name, 28, "B", gap=4)
    if row.designation or row.company:
        line(", ".join(x for x in (row.designation, row.company) if x), 12, color=(174, 179, 212), gap=6)
    line("served on the judging panel of", 13, color=(174, 179, 212), gap=4)
    line(h.name + (f"  ({', '.join(tracks)})" if tracks else ""), 18, "B", gap=4)
    when = h.end_date or h.start_date
    if when:
        line(when.strftime("%B %Y"), 12, color=(174, 179, 212))
    pdf.set_y(170)
    line("Zetheta Algorithms Private Limited  ·  www.zeckathon.com", 10, color=(141, 146, 184))
    data = bytes(pdf.output())
    safe = "".join(c if c.isalnum() else "-" for c in h.name).strip("-").lower() or "contest"
    return Response(content=data, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{safe}-judge-certificate.pdf"'})


def _latin(text: str) -> str:
    """fpdf's core fonts are Latin-1: swap the few characters they can't draw."""
    return (text.replace("·", "-").replace("–", "-").replace("—", "-").replace("’", "'")
            .encode("latin-1", "replace").decode("latin-1"))


# ------------------------------------------------------------------ organisers
def _managed(db: Session, hackathon_id: int, user: User) -> Hackathon:
    h = db.get(Hackathon, hackathon_id)
    if not h:
        raise HTTPException(status_code=404, detail="Hackathon not found")
    if not can_manage_hackathon(user, h):
        raise HTTPException(status_code=403, detail="Only this hackathon's organisers can manage its judges")
    return h


def _staff_out(a: JudgeAssignment, profiles: dict) -> dict:
    p = profiles.get(a.user_id)
    u = a.user
    return {
        "id": a.id, "user_id": a.user_id, "username": u.username, "email": u.email,
        "name": (p.full_name if p else None) or u.display_name or u.username,
        "designation": p.designation if p else None, "company": p.company if p else None,
        "areas": (p.areas or []) if p else [], "photo_path": p.photo_path if p else None,
        "mobile": p.mobile if p else None, "linked_orgs": p.linked_orgs if p else None,
        "setup_done": bool(p and p.setup_done_at),
        "track_id": a.track_id, "track_name": a.track.name if a.track else None,
        "status": a.status, "created_at": _utc(a.created_at),
    }


@staff_router.get("/{hackathon_id}/judges")
def list_judges(hackathon_id: int, db: Session = Depends(get_db),
                user: User = Depends(require_permission("edit_hackathon"))):
    _managed(db, hackathon_id, user)
    rows = (
        db.query(JudgeAssignment)
        .options(selectinload(JudgeAssignment.user), selectinload(JudgeAssignment.track))
        .filter(JudgeAssignment.hackathon_id == hackathon_id)
        .order_by(JudgeAssignment.created_at)
        .all()
    )
    profiles = {p.user_id: p for p in db.query(JudgeProfile).filter(JudgeProfile.user_id.in_({r.user_id for r in rows} or {0}))}
    return [_staff_out(r, profiles) for r in rows]


class AssignIn(BaseModel):
    login: str  # username or email of a judge account
    track_id: Optional[int] = None


class AssignmentUpdate(BaseModel):
    status: Optional[str] = None
    track_id: Optional[int] = None

    @field_validator("status")
    @classmethod
    def _status(cls, v):
        if v is not None and v not in ("interested", "confirmed"):
            raise ValueError("Status must be interested or confirmed")
        return v


@staff_router.post("/{hackathon_id}/judges", status_code=status.HTTP_201_CREATED)
def add_judge(hackathon_id: int, payload: AssignIn, db: Session = Depends(get_db),
              user: User = Depends(require_permission("edit_hackathon"))):
    h = _managed(db, hackathon_id, user)
    _check_track(db, h.id, payload.track_id)
    if h.tracks and payload.track_id is None:
        raise HTTPException(status_code=400, detail="Pick the track this judge will judge")
    login = payload.login.strip()
    judge = db.query(User).filter((User.username == login) | (User.email == login.lower())).first()
    if not judge or not judge.is_active:
        raise HTTPException(status_code=404, detail="No account with that username or email")
    if judge.role != UserRole.judge:
        raise HTTPException(status_code=400, detail="That account is not a judge. Change its role to judge in the admin panel first.")
    row = _assignment(db, h.id, payload.track_id, judge.id)
    if row:
        row.status = "confirmed"
    else:
        row = JudgeAssignment(hackathon_id=h.id, track_id=payload.track_id, user_id=judge.id, status="confirmed")
        db.add(row)
    db.commit()
    db.refresh(row)
    log.info("Judge %s confirmed on hackathon %s track %s by %s", judge.id, h.id, payload.track_id, user.id)
    profiles = {p.user_id: p for p in db.query(JudgeProfile).filter(JudgeProfile.user_id == judge.id)}
    return _staff_out(row, profiles)


@staff_router.put("/{hackathon_id}/judges/{assignment_id}")
def update_judge(hackathon_id: int, assignment_id: int, payload: AssignmentUpdate, db: Session = Depends(get_db),
                 user: User = Depends(require_permission("edit_hackathon"))):
    h = _managed(db, hackathon_id, user)
    row = db.get(JudgeAssignment, assignment_id)
    if not row or row.hackathon_id != h.id:
        raise HTTPException(status_code=404, detail="Judge not found on this hackathon")
    if "track_id" in payload.model_fields_set:
        _check_track(db, h.id, payload.track_id)
        if h.tracks and payload.track_id is None:
            raise HTTPException(status_code=400, detail="Judges judge one track; pick a track")
        clash = _assignment(db, h.id, payload.track_id, row.user_id)
        if clash and clash.id != row.id:
            raise HTTPException(status_code=400, detail="This judge is already on that track")
        row.track_id = payload.track_id
    if payload.status:
        row.status = payload.status
    db.commit()
    db.refresh(row)
    profiles = {p.user_id: p for p in db.query(JudgeProfile).filter(JudgeProfile.user_id == row.user_id)}
    return _staff_out(row, profiles)


@staff_router.delete("/{hackathon_id}/judges/{assignment_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_judge(hackathon_id: int, assignment_id: int, db: Session = Depends(get_db),
                 user: User = Depends(require_permission("edit_hackathon"))):
    h = _managed(db, hackathon_id, user)
    row = db.get(JudgeAssignment, assignment_id)
    if row and row.hackathon_id == h.id:
        db.delete(row)
        db.commit()


@staff_router.get("/{hackathon_id}/judging")
def judging_setup(hackathon_id: int, db: Session = Depends(get_db),
                  user: User = Depends(require_permission("edit_hackathon"))):
    """Organisers: the judges' brief, finalists and each track's judge rubric."""
    h = _managed(db, hackathon_id, user)
    b = judging.brief(h)
    teams = db.query(Team).filter(Team.hackathon_id == h.id).order_by(Team.name).all()
    picked = set(b["finalists"] or [])
    return {
        "brief": {k: v for k, v in b.items() if k != "finalists"},
        "finalists": [t.id for t in teams if t.id in picked],
        "teams": [{"id": t.id, "name": t.name, "track_id": t.track_id} for t in teams],
        "tracks": [{"id": t.id, "name": t.name, "rubric": t.judge_rubric if judging.valid_rubric(t.judge_rubric) is None else None}
                   for t in h.tracks],
        "default_rubric": judging.DEFAULT_JUDGE_RUBRIC,
    }


class BriefIn(BaseModel):
    onboarding_at: Optional[dt.datetime] = None
    onboarding_url: Optional[str] = None
    onboarding_note: Optional[str] = None
    statements_at: Optional[dt.datetime] = None
    review_minutes: Optional[int] = None
    pitch_minutes: Optional[int] = None
    qa_minutes: Optional[int] = None
    finalists: Optional[List[int]] = None

    @field_validator("onboarding_url")
    @classmethod
    def _url(cls, v):
        if v is None:
            return None
        v = v.strip()
        if v and not v.startswith("https://"):
            raise ValueError("The meeting link must start with https://")
        return v or None

    @field_validator("onboarding_note")
    @classmethod
    def _note(cls, v):
        return (v.strip()[:200] or None) if v is not None else None

    @field_validator("review_minutes", "pitch_minutes", "qa_minutes")
    @classmethod
    def _minutes(cls, v):
        if v is not None and not 0 <= v <= 600:
            raise ValueError("Minutes must be between 0 and 600")
        return v


def _naive_utc(value: Optional[dt.datetime]) -> Optional[str]:
    if value is None:
        return None
    if value.tzinfo:
        value = value.astimezone(dt.timezone.utc).replace(tzinfo=None)
    return value.isoformat() + "Z"


@staff_router.put("/{hackathon_id}/judging")
def save_judging(hackathon_id: int, payload: BriefIn, db: Session = Depends(get_db),
                 user: User = Depends(require_permission("edit_hackathon"))):
    h = _managed(db, hackathon_id, user)
    b = judging.brief(h)
    for field in payload.model_fields_set:
        value = getattr(payload, field)
        if field in ("onboarding_at", "statements_at"):
            value = _naive_utc(value)
        elif field == "finalists":
            ids = {t.id for t in db.query(Team.id).filter(Team.hackathon_id == h.id)}
            bad = [i for i in (value or []) if i not in ids]
            if bad:
                raise HTTPException(status_code=400, detail="Some finalist teams are not in this hackathon")
            value = sorted(set(value or []))
            per_track: dict = {}
            for tid, track_id in db.query(Team.id, Team.track_id).filter(Team.id.in_(value)):
                per_track[track_id] = per_track.get(track_id, 0) + 1
            if any(n > judging.FINALISTS_PER_TRACK for n in per_track.values()):
                raise HTTPException(status_code=400,
                                    detail=f"Pick at most {judging.FINALISTS_PER_TRACK} finalists a track: judges see only the top {judging.FINALISTS_PER_TRACK}")
        elif value is None and field in ("review_minutes", "pitch_minutes", "qa_minutes"):
            value = judging.BRIEF_DEFAULTS[field]
        b[field] = value
    h.judge_brief = b
    db.commit()
    return judging_setup(hackathon_id, db, user)


class RubricIn(BaseModel):
    criteria: Optional[List[dict]] = None  # None = back to the default


@staff_router.put("/{hackathon_id}/judging/tracks/{track_id}/rubric")
def save_track_rubric(hackathon_id: int, track_id: int, payload: RubricIn, db: Session = Depends(get_db),
                      user: User = Depends(require_permission("edit_hackathon"))):
    h = _managed(db, hackathon_id, user)
    track = next((t for t in h.tracks if t.id == track_id), None)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")
    if payload.criteria is None:
        track.judge_rubric = None
    else:
        problem = judging.valid_rubric(payload.criteria)
        if problem:
            raise HTTPException(status_code=400, detail=problem)
        track.judge_rubric = judging.clean_rubric(payload.criteria)
    db.commit()
    return judging_setup(hackathon_id, db, user)


def public_judges(db: Session, hackathon_id: int) -> List[dict]:
    """Confirmed judges who agreed to appear on the contest page."""
    rows = (
        db.query(JudgeAssignment)
        .options(selectinload(JudgeAssignment.track), selectinload(JudgeAssignment.user))
        .filter(JudgeAssignment.hackathon_id == hackathon_id, JudgeAssignment.status == "confirmed")
        .all()
    )
    profiles = {p.user_id: p for p in db.query(JudgeProfile).filter(JudgeProfile.user_id.in_({r.user_id for r in rows} or {0}))}
    out, seen = [], {}
    for r in rows:
        p = profiles.get(r.user_id)
        if not p or not p.show_public or not p.full_name:
            continue
        if r.user_id in seen:
            if r.track and r.track.name not in seen[r.user_id]["tracks"]:
                seen[r.user_id]["tracks"].append(r.track.name)
            continue
        item = {"name": p.full_name, "designation": p.designation, "company": p.company,
                "photo_path": p.photo_path, "tracks": [r.track.name] if r.track else []}
        seen[r.user_id] = item
        out.append(item)
    return out
