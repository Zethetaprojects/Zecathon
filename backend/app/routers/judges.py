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
from app.services.rounds import published_result_rounds

log = logging.getLogger(__name__)

router = APIRouter()  # /api/judges
staff_router = APIRouter()  # /api/hackathons/{id}/judges

PANEL_ROLES = {UserRole.judge, UserRole.admin, UserRole.superadmin}
KINDS = {"tech", "non_tech", "both"}
CHECKLIST_KEYS = {"guide", "meet", "reports"}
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


def _session(h: Hackathon, track: Optional[Track]):
    """When and where a judge's session is: the track's own, else the contest's."""
    at = (track.judging_at if track else None) or h.judging_at
    url = (track.meet_url if track else None) or h.judging_meet_url
    return at, url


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
def _finalists(db: Session, h: Hackathon, track: Optional[Track]) -> int:
    """Teams the judge will meet: the last round's shortlist when it has one, else every team."""
    last = (
        db.query(HackathonRound).filter(HackathonRound.hackathon_id == h.id)
        .order_by(HackathonRound.number.desc()).first()
    )
    teams = db.query(Team).filter(Team.hackathon_id == h.id)
    if track:
        teams = teams.filter(Team.track_id == track.id)
    ids = {t.id for t in teams}
    if last and (last.open_to or "shortlist") == "shortlist" and last.shortlist:
        return len(ids & {s.team_id for s in last.shortlist})
    return len(ids)


def _mine(db: Session, user: User) -> List[JudgeAssignment]:
    return (
        db.query(JudgeAssignment)
        .options(selectinload(JudgeAssignment.track))
        .filter(JudgeAssignment.user_id == user.id)
        .all()
    )


def _scored(db: Session, user: User, hackathon_id: int) -> int:
    return (
        db.query(JudgeScore)
        .join(Submission, Submission.id == JudgeScore.submission_id)
        .join(Team, Team.id == Submission.team_id)
        .filter(JudgeScore.judge_id == user.id, Team.hackathon_id == hackathon_id)
        .count()
    )


def _match(track: Track, areas: List[str]) -> bool:
    return bool(set(track.areas or []) & set(areas))


@router.get("/me/dashboard")
def dashboard(db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    now = dt.datetime.utcnow()
    row = _profile(db, user)
    db.commit()
    areas = row.areas or []
    mine = _mine(db, user)
    hacks = {h.id: h for h in db.query(Hackathon).filter(Hackathon.id.in_({a.hackathon_id for a in mine} or {0}))}

    sessions = []
    contests = []
    for a in mine:
        h = hacks.get(a.hackathon_id)
        if not h:
            continue
        at, url = _session(h, a.track)
        ended = _ended(h, now)
        state = "completed" if a.status == "confirmed" and ended else a.status
        contests.append({
            "hackathon_id": h.id, "hackathon_name": h.name, "track_id": a.track_id,
            "track_name": a.track.name if a.track else None, "status": state,
            "date": _utc(at or h.start_date), "scored": _scored(db, user, h.id),
        })
        if a.status == "confirmed" and not ended:
            sessions.append({
                "hackathon_id": h.id, "hackathon_name": h.name, "partner_name": h.partner_name,
                "track_id": a.track_id, "track_name": a.track.name if a.track else None,
                "judging_at": _utc(at), "meet_url": url, "teams": _finalists(db, h, a.track),
                "reports_from": _utc(h.submission_deadline),
                "reports_ready": bool(h.submission_deadline and h.submission_deadline <= now),
                "sort": at or h.end_date or dt.datetime.max,
            })
    sessions.sort(key=lambda s: s.pop("sort"))
    order = {"confirmed": 0, "interested": 1, "completed": 2}
    contests.sort(key=lambda c: (order.get(c["status"], 3), c["date"] or ""))

    taken = {(a.hackathon_id, a.track_id) for a in mine}
    judging = {a.hackathon_id for a in mine if a.status == "confirmed"}
    # Tracks matching the judge's expertise; when none match (or no areas yet), every open track.
    upcoming = sorted((h for h in db.query(Hackathon).options(selectinload(Hackathon.tracks))
                       if not _ended(h, now) and can_see_hackathon(user, h)),
                      key=lambda h: (h.pinned_at is None, h.start_date or now))
    def _open(matching: bool) -> list:
        found = []
        for h in upcoming:
            if h.id in judging:
                continue
            for t in h.tracks:
                if (h.id, t.id) in taken or (matching and not _match(t, areas)):
                    continue
                at, _ = _session(h, t)
                found.append({
                    "hackathon_id": h.id, "hackathon_name": h.name, "track_id": t.id, "track_name": t.name,
                    "date": _utc(at or h.start_date), "areas": t.areas or [],
                })
        return found
    open_for_you = _open(True) if areas else []
    open_matched = bool(open_for_you)
    if not open_for_you:
        open_for_you = _open(False)
    featured = next((h for h in upcoming if h.tracks), upcoming[0] if upcoming else None)
    next_contest = {
        "hackathon_id": featured.id, "name": featured.name, "partner_name": featured.partner_name,
        "start_date": _utc(featured.start_date), "end_date": _utc(featured.end_date), "judging_at": _utc(featured.judging_at),
        "tracks": len(featured.tracks),
    } if featured else None
    return {
        "name": row.full_name or user.display_name or user.username,
        "setup_done": bool(row.setup_done_at),
        "checklist": row.checklist or {},
        "next_session": sessions[0] if sessions else None,
        "sessions": sessions,
        "contests": contests,
        "open_for_you": open_for_you[:4],
        "open_matched": open_matched,
        "next_contest": next_contest,
    }


@router.get("/me/hackathons")
def contests(db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    """Every contest with its tracks, what the judge has asked for, and expertise matches."""
    now = dt.datetime.utcnow()
    areas = _profile(db, user).areas or []
    db.commit()
    status_of = {(a.hackathon_id, a.track_id): a.status for a in _mine(db, user)}
    out = []
    for h in db.query(Hackathon).options(selectinload(Hackathon.tracks)).order_by(Hackathon.start_date.desc()):
        if not can_see_hackathon(user, h):
            continue
        tracks = [{
            "id": t.id, "name": t.name, "label": t.label, "areas": t.areas or [], "match": _match(t, areas),
            "status": status_of.get((h.id, t.id)),
        } for t in h.tracks]
        out.append({
            "id": h.id, "name": h.name, "partner_name": h.partner_name,
            "start_date": _utc(h.start_date), "end_date": _utc(h.end_date),
            "judging_at": _utc(h.judging_at), "ended": _ended(h, now),
            "pinned": h.pinned_at is not None,
            "tracks": tracks,
            "status": status_of.get((h.id, None)),  # whole-contest interest or assignment
        })
    out.sort(key=lambda c: (not c["pinned"], c["ended"]))
    return out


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


@router.post("/me/interest", status_code=status.HTTP_201_CREATED)
def show_interest(payload: InterestIn, db: Session = Depends(get_db), user: User = Depends(_panel_user)):
    h = _check_track(db, payload.hackathon_id, payload.track_id)
    if _ended(h, dt.datetime.utcnow()):
        raise HTTPException(status_code=400, detail="This contest has ended")
    row = _assignment(db, h.id, payload.track_id, user.id)
    if not row:
        row = JudgeAssignment(hackathon_id=h.id, track_id=payload.track_id, user_id=user.id, status="interested")
        db.add(row)
        db.commit()
        log.info("Judge %s interested in hackathon %s track %s", user.id, h.id, payload.track_id)
    return {"status": row.status}


@router.delete("/me/interest", status_code=status.HTTP_204_NO_CONTENT)
def withdraw_interest(hackathon_id: int, track_id: Optional[int] = None, db: Session = Depends(get_db),
                      user: User = Depends(_panel_user)):
    row = _assignment(db, hackathon_id, track_id, user.id)
    if row and row.status == "interested":
        db.delete(row)
        db.commit()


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
