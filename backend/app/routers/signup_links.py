"""Trackable sign-up links (docs/signup-links.md).

Public
POST   /api/signup-links/{slug}/click     a visit to zeckathon.com/join/<slug>: counts it, sets the
                                          30-day source cookie, says where to send the visitor
Admin (view_admin_panel to read, manage_users to change)
GET    /api/signup-links                  every link with clicks, sign-ups and registrations
POST   /api/signup-links                  create one
POST   /api/signup-links/bulk             create one per name (e.g. one per college)
PATCH  /api/signup-links/{id}             edit, switch on/off
DELETE /api/signup-links/{id}             only while nobody has signed up through it
GET    /api/signup-links/{id}/signups.csv the accounts that came through it
"""

import csv
import datetime as dt
import io
import re
from typing import Optional
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from jose import JWTError, jwt
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import RateLimiter, _client_ip, require_permission
from app.config import settings
from app.database import get_db
from app.models import Hackathon, ParticipantProfile, SignupLink, SignupLinkClick, Team, TeamMember, User

router = APIRouter()

COOKIE = "zk_src"
COOKIE_DAYS = 30
SLUG_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$")
IST = dt.timedelta(hours=5, minutes=30)
UTM_KEYS = ("utm_source", "utm_medium", "utm_campaign")

# Clicks past this from one address are not counted (the visitor is still sent on).
CLICKS_PER_IP = RateLimiter("signup-link-click", _client_ip, max_requests=300, window_seconds=300)


# ---------- helpers ----------

def slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s[:60].strip("-") or "link"


def unique_slug(db: Session, base: str, taken: set[str] | None = None) -> str:
    taken = taken if taken is not None else set()
    slug, n = base, 2
    while slug in taken or db.query(SignupLink.id).filter(SignupLink.slug == slug).first():
        suffix = f"-{n}"
        slug = base[: 60 - len(suffix)].rstrip("-") + suffix
        n += 1
    taken.add(slug)
    return slug


def _today_ist() -> dt.date:
    return (dt.datetime.utcnow() + IST).date()


def is_live(link: SignupLink) -> bool:
    if not link.is_active:
        return False
    today = _today_ist()
    if link.valid_from and today < link.valid_from.date():
        return False
    if link.valid_to and today > link.valid_to.date():
        return False
    return True


def _day(value: Optional[str]) -> Optional[dt.datetime]:
    """'YYYY-MM-DD' (an India date) -> stored as that date at midnight; '' or None -> no limit."""
    if not value:
        return None
    try:
        return dt.datetime.strptime(value, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="Dates must look like 2027-01-31.")


def _cell(v) -> str:
    """CSV value that a spreadsheet won't run as a formula."""
    v = "" if v is None else str(v)
    return "'" + v if v[:1] in ("=", "+", "-", "@", "\t", "\r") else v


def _clean(v: Optional[str], limit: int = 100) -> Optional[str]:
    v = (v or "").strip()
    return v[:limit] or None


def read_source(request: Request) -> Optional[dict]:
    """The sign-up link this browser came through in the last 30 days, or None."""
    raw = request.cookies.get(COOKIE)
    if not raw:
        return None
    try:
        data = jwt.decode(raw, settings.secret_key, algorithms=[settings.algorithm])
    except JWTError:
        return None
    if data.get("typ") != "signup-src" or not isinstance(data.get("lid"), int):
        return None
    return data


def tag_new_user(db: Session, user: User, source: Optional[dict]) -> bool:
    """Called when the ZeTheta sign-in creates an account: remember which link brought it."""
    if not source:
        return False
    link = db.get(SignupLink, source["lid"])
    if not link:
        return False
    user.signup_link_id = link.id
    utm = {k: v for k, v in (source.get("utm") or {}).items() if k in UTM_KEYS and v}
    user.signup_utm = utm or None
    return True


def clear_source(response: Response) -> None:
    response.delete_cookie(COOKIE, path="/")


# ---------- public: the click ----------

class ClickIn(BaseModel):
    referrer: Optional[str] = Field(default=None, max_length=2000)
    utm_source: Optional[str] = Field(default=None, max_length=200)
    utm_medium: Optional[str] = Field(default=None, max_length=200)
    utm_campaign: Optional[str] = Field(default=None, max_length=200)


@router.post("/{slug}/click")
def click(slug: str, body: ClickIn, request: Request, response: Response, db: Session = Depends(get_db)):
    link = db.query(SignupLink).filter(SignupLink.slug == slug.strip().lower()).first()
    if not link or not is_live(link):
        raise HTTPException(status_code=404, detail="This link has ended or does not exist.")

    previous = read_source(request)
    if not previous or previous.get("lid") != link.id:  # one count per browser per link
        try:
            CLICKS_PER_IP.hit(db, _client_ip(request))
            host = urlparse(body.referrer or "").hostname
            db.add(SignupLinkClick(link_id=link.id, referer=(host or None) and host[:200]))
            db.commit()
        except HTTPException:
            db.rollback()

    # UTM tags the visitor's URL carried win over the link's own.
    utm = {k: _clean(getattr(body, k)) or getattr(link, k) for k in UTM_KEYS}
    token = jwt.encode(
        {"typ": "signup-src", "lid": link.id, "utm": {k: v for k, v in utm.items() if v},
         "exp": dt.datetime.utcnow() + dt.timedelta(days=COOKIE_DAYS)},
        settings.secret_key, algorithm=settings.algorithm,
    )
    response.set_cookie(
        COOKIE, token, max_age=COOKIE_DAYS * 86400, httponly=True, samesite="lax", path="/",
        secure=(settings.public_base_url or str(request.base_url)).startswith("https"),
    )
    return {"hackathon_id": link.hackathon_id, "utm": {k: v for k, v in utm.items() if v}}


# ---------- admin ----------

class LinkFields(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    hackathon_id: Optional[int] = None
    utm_source: Optional[str] = Field(default=None, max_length=100)
    utm_medium: Optional[str] = Field(default=None, max_length=100)
    utm_campaign: Optional[str] = Field(default=None, max_length=100)
    valid_from: Optional[str] = None
    valid_to: Optional[str] = None


class LinkCreate(LinkFields):
    slug: Optional[str] = Field(default=None, max_length=60)


class LinkBulk(BaseModel):
    # One link per entry. "{name}" in name_template is replaced by the entry.
    names: list[str] = Field(min_length=1, max_length=1000)
    name_template: str = Field(default="{name}", max_length=200)
    hackathon_id: Optional[int] = None
    utm_source: Optional[str] = Field(default=None, max_length=100)
    utm_medium: Optional[str] = Field(default=None, max_length=100)
    utm_campaign: Optional[str] = Field(default=None, max_length=100)
    valid_from: Optional[str] = None
    valid_to: Optional[str] = None


class LinkUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=200)
    slug: Optional[str] = Field(default=None, max_length=60)
    hackathon_id: Optional[int] = None
    utm_source: Optional[str] = Field(default=None, max_length=100)
    utm_medium: Optional[str] = Field(default=None, max_length=100)
    utm_campaign: Optional[str] = Field(default=None, max_length=100)
    valid_from: Optional[str] = None
    valid_to: Optional[str] = None
    is_active: Optional[bool] = None


def _check_hackathon(db: Session, hackathon_id: Optional[int]) -> None:
    if hackathon_id is not None and not db.get(Hackathon, hackathon_id):
        raise HTTPException(status_code=400, detail="That contest does not exist.")


def _check_dates(link: SignupLink) -> None:
    if link.valid_from and link.valid_to and link.valid_to < link.valid_from:
        raise HTTPException(status_code=400, detail="The end date is before the start date.")


def _stats(db: Session, links: list[SignupLink]) -> dict[int, dict]:
    ids = [l.id for l in links]
    out = {i: {"clicks": 0, "clicks_7d": 0, "signups": 0, "registered": 0, "teams": 0} for i in ids}
    if not ids:
        return out
    week = dt.datetime.utcnow() - dt.timedelta(days=7)
    for lid, n in db.query(SignupLinkClick.link_id, func.count()).filter(SignupLinkClick.link_id.in_(ids)).group_by(SignupLinkClick.link_id):
        out[lid]["clicks"] = n
    for lid, n in (db.query(SignupLinkClick.link_id, func.count())
                   .filter(SignupLinkClick.link_id.in_(ids), SignupLinkClick.created_at >= week)
                   .group_by(SignupLinkClick.link_id)):
        out[lid]["clicks_7d"] = n
    for lid, n in db.query(User.signup_link_id, func.count()).filter(User.signup_link_id.in_(ids)).group_by(User.signup_link_id):
        out[lid]["signups"] = n
    # Registered = on a team in the link's contest (or in any contest, for a link with no contest).
    contest = {l.id: l.hackathon_id for l in links}
    rows = (db.query(User.signup_link_id, TeamMember.user_id, Team.id, Team.hackathon_id)
            .join(TeamMember, TeamMember.user_id == User.id).join(Team, Team.id == TeamMember.team_id)
            .filter(User.signup_link_id.in_(ids)).all())
    people: dict[int, set] = {i: set() for i in ids}
    teams: dict[int, set] = {i: set() for i in ids}
    for lid, uid, tid, hid in rows:
        if contest[lid] is None or contest[lid] == hid:
            people[lid].add(uid)
            teams[lid].add(tid)
    for i in ids:
        out[i]["registered"] = len(people[i])
        out[i]["teams"] = len(teams[i])
    return out


def _out(link: SignupLink, stats: dict, names: dict[int, str]) -> dict:
    return {
        "id": link.id, "slug": link.slug, "name": link.name,
        "hackathon_id": link.hackathon_id, "hackathon_name": names.get(link.hackathon_id),
        "utm_source": link.utm_source, "utm_medium": link.utm_medium, "utm_campaign": link.utm_campaign,
        "valid_from": link.valid_from.date().isoformat() if link.valid_from else None,
        "valid_to": link.valid_to.date().isoformat() if link.valid_to else None,
        "is_active": bool(link.is_active), "live": is_live(link),
        "created_at": link.created_at.isoformat() if link.created_at else None,
        **stats,
    }


def _render(db: Session, links: list[SignupLink]) -> list[dict]:
    stats = _stats(db, links)
    hids = {l.hackathon_id for l in links if l.hackathon_id}
    names = dict(db.query(Hackathon.id, Hackathon.name).filter(Hackathon.id.in_(hids)).all()) if hids else {}
    return [_out(l, stats[l.id], names) for l in links]


def _apply(link: SignupLink, data: dict) -> None:
    for k in UTM_KEYS:
        if k in data:
            setattr(link, k, _clean(data[k]))
    if "valid_from" in data:
        link.valid_from = _day(data["valid_from"])
    if "valid_to" in data:
        link.valid_to = _day(data["valid_to"])
    _check_dates(link)


@router.get("")
def list_links(db: Session = Depends(get_db), _=Depends(require_permission("view_admin_panel"))):
    links = db.query(SignupLink).order_by(SignupLink.created_at.desc(), SignupLink.id.desc()).all()
    return _render(db, links)


@router.post("", status_code=201)
def create_link(body: LinkCreate, db: Session = Depends(get_db), user: User = Depends(require_permission("manage_users"))):
    _check_hackathon(db, body.hackathon_id)
    if body.slug:
        slug = body.slug.strip().lower()
        if not SLUG_RE.match(slug):
            raise HTTPException(status_code=400, detail="The link ending can use a–z, 0–9 and dashes (up to 60).")
        if db.query(SignupLink.id).filter(SignupLink.slug == slug).first():
            raise HTTPException(status_code=409, detail="That link ending is already taken.")
    else:
        slug = unique_slug(db, slugify(body.name))
    link = SignupLink(slug=slug, name=body.name.strip(), hackathon_id=body.hackathon_id, is_active=True, created_by=user.id)
    _apply(link, body.model_dump())
    db.add(link)
    db.commit()
    db.refresh(link)
    return _render(db, [link])[0]


@router.post("/bulk", status_code=201)
def create_bulk(body: LinkBulk, db: Session = Depends(get_db), user: User = Depends(require_permission("manage_users"))):
    _check_hackathon(db, body.hackathon_id)
    if "{name}" not in body.name_template:
        raise HTTPException(status_code=400, detail="The name pattern must contain {name}.")
    entries, seen = [], set()
    for raw in body.names:
        n = " ".join(raw.split())[:150]
        if n and n.lower() not in seen:
            seen.add(n.lower())
            entries.append(n)
    if not entries:
        raise HTTPException(status_code=400, detail="Add at least one name.")
    taken: set[str] = set()
    prefix = slugify(body.utm_campaign) + "-" if body.utm_campaign else ""
    made = []
    for n in entries:
        link = SignupLink(
            slug=unique_slug(db, (prefix + slugify(n))[:60].strip("-"), taken),
            name=body.name_template.replace("{name}", n)[:200], hackathon_id=body.hackathon_id,
            is_active=True, created_by=user.id,
        )
        _apply(link, body.model_dump())
        db.add(link)
        made.append(link)
    db.commit()
    for l in made:
        db.refresh(l)
    return _render(db, made)


@router.patch("/{link_id}")
def update_link(link_id: int, body: LinkUpdate, db: Session = Depends(get_db), _=Depends(require_permission("manage_users"))):
    link = db.get(SignupLink, link_id)
    if not link:
        raise HTTPException(status_code=404, detail="Link not found")
    data = body.model_dump(exclude_unset=True)
    if "hackathon_id" in data:
        _check_hackathon(db, data["hackathon_id"])
        link.hackathon_id = data["hackathon_id"]
    if data.get("name"):
        link.name = data["name"].strip()
    if data.get("slug") and data["slug"].strip().lower() != link.slug:
        slug = data["slug"].strip().lower()
        if not SLUG_RE.match(slug):
            raise HTTPException(status_code=400, detail="The link ending can use a–z, 0–9 and dashes (up to 60).")
        if db.query(SignupLink.id).filter(SignupLink.slug == slug, SignupLink.id != link.id).first():
            raise HTTPException(status_code=409, detail="That link ending is already taken.")
        link.slug = slug
    if data.get("is_active") is not None:
        link.is_active = data["is_active"]
    _apply(link, data)
    db.commit()
    db.refresh(link)
    return _render(db, [link])[0]


@router.delete("/{link_id}", status_code=204)
def delete_link(link_id: int, db: Session = Depends(get_db), _=Depends(require_permission("manage_users"))):
    link = db.get(SignupLink, link_id)
    if not link:
        raise HTTPException(status_code=404, detail="Link not found")
    if db.query(User.id).filter(User.signup_link_id == link.id).first():
        raise HTTPException(status_code=409, detail="People have signed up through this link: switch it off instead.")
    db.query(SignupLinkClick).filter(SignupLinkClick.link_id == link.id).delete(synchronize_session=False)
    db.delete(link)
    db.commit()
    return Response(status_code=204)


@router.get("/{link_id}/signups.csv")
def signups_csv(link_id: int, db: Session = Depends(get_db), _=Depends(require_permission("view_admin_panel"))):
    link = db.get(SignupLink, link_id)
    if not link:
        raise HTTPException(status_code=404, detail="Link not found")
    users = db.query(User).filter(User.signup_link_id == link.id).order_by(User.created_at).all()
    uids = [u.id for u in users]
    profiles = {p.user_id: p for p in db.query(ParticipantProfile).filter(ParticipantProfile.user_id.in_(uids))} if uids else {}
    contests: dict[int, list[str]] = {}
    if uids:
        for uid, name in (db.query(TeamMember.user_id, Hackathon.name).join(Team, Team.id == TeamMember.team_id)
                          .join(Hackathon, Hackathon.id == Team.hackathon_id).filter(TeamMember.user_id.in_(uids))):
            contests.setdefault(uid, []).append(name)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["user_id", "username", "name", "email", "college", "signed_up_at_utc", "contests_joined",
                "utm_source", "utm_medium", "utm_campaign"])
    for u in users:
        p = profiles.get(u.id)
        utm = u.signup_utm or {}
        w.writerow([_cell(x) for x in [u.id, u.username, (p.full_name if p else None) or u.display_name or "", u.email,
                    (p.college if p else "") or "", u.created_at.strftime("%Y-%m-%d %H:%M") if u.created_at else "",
                    "; ".join(sorted(set(contests.get(u.id, [])))),
                    utm.get("utm_source", ""), utm.get("utm_medium", ""), utm.get("utm_campaign", "")]])
    return StreamingResponse(
        iter([buf.getvalue()]), media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="signups-{link.slug}.csv"'},
    )
