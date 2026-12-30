"""The participants' portal (docs/participants-portal.md).

A participant sets up a profile on first sign-in (about them, then skills and CV; they may
skip and finish later), and their dashboard shows the contests they are registered for:
their team, its track, who still needs a CV, and what to do next.
"""
import datetime as dt
from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, field_validator
from sqlalchemy.orm import Session, selectinload

from app.auth import get_current_active_user
from app.database import get_db
from app.models import Hackathon, ParticipantProfile, Submission, Team, TeamMember, User
from app.services.file_storage import save_upload

router = APIRouter()  # /api/participants

INTERESTS = [
    "Investing & markets", "Banking & payments", "HR & talent", "HealthTech", "Marketing & strategy",
    "Data & AI", "Software engineering", "Product & design", "Entrepreneurship",
]
SKILLS = [
    "Python", "Excel", "SQL", "Financial modelling", "Machine learning", "Web development", "UI design",
    "Pitching", "Research",
]
COURSES = [
    "B.Tech / B.E.", "BBA", "B.Com", "BMS", "B.Sc", "BA", "BCA", "MBA / PGDM", "M.Tech", "M.Com", "M.Sc", "MCA",
    "CA / CFA / CS", "PhD", "Other",
]
PHOTO_TYPES = (".png", ".jpg", ".jpeg", ".webp")
MAX_PHOTO = 2 * 1024 * 1024
# Step 1 of setup ("About you"); step 2 adds interests and skills (the CV is uploaded separately).
STEP_ONE = [("full_name", "full name"), ("mobile", "mobile number"), ("college", "college"), ("course", "course"),
            ("grad_year", "year of graduation"), ("city", "city")]
STEP_TWO = [("interests", "tracks you're interested in"), ("skills", "skills")]


def _utc(value: Optional[dt.datetime]) -> Optional[str]:
    return value.isoformat() + "Z" if value else None


def _profile(db: Session, user: User) -> ParticipantProfile:
    row = db.get(ParticipantProfile, user.id)
    if not row:
        row = ParticipantProfile(user_id=user.id, full_name=user.display_name, recruiter_visible=True, whatsapp=True)
        db.add(row)
        db.flush()
    return row


def initials(name: str) -> str:
    parts = [p for p in (name or "").replace("_", " ").split() if p]
    return ("".join(p[0] for p in parts[:2]) or "?").upper()


def profile_out(row: ParticipantProfile, user: User) -> dict:
    return {
        "username": user.username,
        "email": user.email,
        "full_name": row.full_name or user.display_name,
        "mobile": row.mobile,
        "college": row.college,
        "course": row.course,
        "grad_year": row.grad_year,
        "city": row.city,
        "photo_path": row.photo_path,
        "interests": row.interests or [],
        "skills": row.skills or [],
        "linkedin": row.linkedin,
        "github": row.github,
        "recruiter_visible": bool(row.recruiter_visible),
        "whatsapp": bool(row.whatsapp),
        "setup_done_at": _utc(row.setup_done_at),
        "setup_skipped_at": _utc(row.setup_skipped_at),
        "has_cv": user.has_cv,
        "cv_filename": user.cv_filename,
        "cv_uploaded_at": _utc(user.cv_uploaded_at),
        "interest_choices": INTERESTS,
        "skill_choices": SKILLS,
        "course_choices": COURSES,
    }


def _clean(v: Optional[str], most: int) -> Optional[str]:
    v = (v or "").strip()
    if len(v) > most:
        raise ValueError(f"Keep it under {most} characters")
    return v or None


class ProfileIn(BaseModel):
    full_name: Optional[str] = None
    mobile: Optional[str] = None
    college: Optional[str] = None
    course: Optional[str] = None
    grad_year: Optional[int] = None
    city: Optional[str] = None
    interests: Optional[List[str]] = None
    skills: Optional[List[str]] = None
    linkedin: Optional[str] = None
    github: Optional[str] = None
    recruiter_visible: Optional[bool] = None
    whatsapp: Optional[bool] = None
    finish: bool = False
    skip: bool = False

    @field_validator("full_name", "college", "city")
    @classmethod
    def _text(cls, v):
        return _clean(v, 120)

    @field_validator("mobile")
    @classmethod
    def _mobile(cls, v):
        v = _clean(v, 25)
        if v and sum(c.isdigit() for c in v) < 8:
            raise ValueError("Enter a valid mobile number")
        return v

    @field_validator("course")
    @classmethod
    def _course(cls, v):
        v = _clean(v, 60)
        if v and v not in COURSES:
            raise ValueError("Choose a course from the list")
        return v

    @field_validator("grad_year")
    @classmethod
    def _year(cls, v):
        if v is not None and not 1970 <= v <= dt.date.today().year + 6:
            raise ValueError("Choose a year of graduation")
        return v

    @field_validator("linkedin", "github")
    @classmethod
    def _url(cls, v):
        return _clean(v, 200)

    @field_validator("interests")
    @classmethod
    def _interests(cls, v):
        if v is None:
            return None
        bad = [a for a in v if a not in INTERESTS]
        if bad:
            raise ValueError(f"Unknown track: {bad[0]}")
        if len(set(v)) > 3:
            raise ValueError("Pick up to 3 tracks")
        return [a for a in INTERESTS if a in v]

    @field_validator("skills")
    @classmethod
    def _skills(cls, v):
        if v is None:
            return None
        bad = [a for a in v if a not in SKILLS]
        if bad:
            raise ValueError(f"Unknown skill: {bad[0]}")
        return [a for a in SKILLS if a in v]


@router.get("/me")
def my_profile(db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    row = _profile(db, user)
    db.commit()
    return profile_out(row, user)


@router.put("/me")
def update_my_profile(payload: ProfileIn, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    row = _profile(db, user)
    fields = payload.model_fields_set - {"finish", "skip"}
    for field in fields:
        value = getattr(payload, field)
        if field in ("recruiter_visible", "whatsapp") and value is None:
            continue
        setattr(row, field, value)
    if "full_name" in fields and payload.full_name:
        user.display_name = payload.full_name
    if payload.finish:
        missing = [label for field, label in STEP_ONE + STEP_TWO if not getattr(row, field)]
        if missing:
            raise HTTPException(status_code=400, detail="Fill in these first: " + ", ".join(missing))
        row.setup_done_at = row.setup_done_at or dt.datetime.utcnow()
    if payload.skip and not row.setup_done_at:
        row.setup_skipped_at = row.setup_skipped_at or dt.datetime.utcnow()
    db.commit()
    return profile_out(row, user)


@router.post("/me/photo")
async def upload_photo(file: UploadFile = File(...), db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    if not (file.filename or "").lower().endswith(PHOTO_TYPES):
        raise HTTPException(status_code=400, detail="Upload a JPG, PNG or WebP photo")
    data = await file.read()
    if len(data) > MAX_PHOTO:
        raise HTTPException(status_code=413, detail="The photo can be up to 2 MB")
    await file.seek(0)
    row = _profile(db, user)
    row.photo_path = await save_upload(file)
    db.commit()
    return profile_out(row, user)


@router.get("/contests")
def my_contests(db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    """The contests the user is registered for (in a team), newest first, with the team,
    its track and who in the team has a CV. Team members' names only: no contact details."""
    teams = (
        db.query(Team)
        .join(TeamMember, TeamMember.team_id == Team.id)
        .filter(TeamMember.user_id == user.id)
        .options(selectinload(Team.members).selectinload(TeamMember.user), selectinload(Team.hackathon))
        .all()
    )
    names = {}
    ids = {m.user_id for t in teams for m in t.members}
    if ids:
        for p in db.query(ParticipantProfile).filter(ParticipantProfile.user_id.in_(ids)).all():
            names[p.user_id] = p.full_name
    out = []
    for team in teams:
        h: Hackathon = team.hackathon
        tracks = sorted(h.tracks, key=lambda t: (t.sort_order, t.id))
        track = next((t for t in tracks if t.id == team.track_id), None)
        members = []
        for m in sorted(team.members, key=lambda m: (m.role != "leader", m.joined_at or dt.datetime.min)):
            name = names.get(m.user_id) or (m.user.display_name if m.user else None) or (m.user.username if m.user else "Member")
            members.append({
                "user_id": m.user_id, "name": name, "initials": initials(name), "role": m.role,
                "joined_at": _utc(m.joined_at), "has_cv": bool(m.user and m.user.cv_path), "is_me": m.user_id == user.id,
            })
        submitted = db.query(Submission.id).filter(Submission.team_id == team.id).count()
        out.append({
            "hackathon": {
                "id": h.id, "name": h.name, "partner_name": h.partner_name, "partner_slug": h.partner_slug,
                "partner_number": h.partner_number, "start_date": _utc(h.start_date), "end_date": _utc(h.end_date),
                "submission_deadline": _utc(h.submission_deadline), "judging_at": _utc(h.judging_at),
                "max_team_members": h.max_team_members, "prize_pool": h.prize_pool, "prizes": h.prizes or [],
                "track_count": len(tracks), "rubric": h.rubric,
            },
            "team": {"id": team.id, "name": team.name, "join_code": team.join_code, "members": members},
            "track": {
                "id": track.id, "name": track.name, "label": track.label, "number": tracks.index(track) + 1,
                "judging_at": _utc(track.judging_at),
            } if track else None,
            "submission_count": submitted,
        })
    out.sort(key=lambda c: c["hackathon"]["start_date"] or "", reverse=True)
    return out
