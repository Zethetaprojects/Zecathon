"""Bulk upload of people who registered for a contest on Unstop or Devfolio.

An organiser uploads the platform's export (CSV or Excel). For every person:
  * no Zeckathon account with that email -> a participant account is created (no password yet;
    a temporary one is made when the welcome email goes out and must be changed at first login);
  * an existing account -> it joins the team (its password is left alone);
  * already in a team in this contest -> left as it is, no email.
People are grouped into teams by the file's team id / team name (a person without one gets a
team of their own). Teams get no track: the email asks them to pick one.

Welcome emails go out in the background, one at a time (Gmail limits speed and volume). Rows
are claimed in the database first, so several server processes never send the same email twice.
"""
from __future__ import annotations

import csv
import datetime as dt
import io
import logging
import re
import threading
import time
from dataclasses import dataclass, field
from typing import Optional

from sqlalchemy import func, or_, update
from sqlalchemy.orm import Session

from app.auth import get_password_hash, temporary_password
from app.config import settings
from app.models import (Hackathon, ParticipantImport, ParticipantImportRow, ParticipantProfile, Team,
                        TeamMember, User, UserRole)
from app.services import mailer

log = logging.getLogger(__name__)

SOURCES = {"unstop": "Unstop", "devfolio": "Devfolio"}
SITE = "https://www.zeckathon.com"
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MAX_ROWS = 5000

DEFAULT_SUBJECT = "Your Zeckathon login: registration through {source} received"
DEFAULT_BODY = """Dear Participant,

Congratulations! Your registration for *Zeckathon, Zetheta's Megathon*, through {source} has been received successfully.

We're excited to have you participate in this four-day online event, happening from *15th to 18th January*!

To get started, your account has been created on the Zeckathon platform. Here are your login details:

*Platform:* www.zeckathon.com
*Login Email:* {email}
*Password:* {password}

*What's Next?*

1. Visit https://www.zeckathon.com/ and log in using the credentials shared above.
2. Explore the available tracks ({track_link}) and select the one that best aligns with your interests and skills.

We encourage you to log in and complete your track selection at the earliest.

Get ready for an exciting experience of building, learning and showcasing your skills!

Looking forward to seeing you at Zeckathon!

Best regards,
*Team Zetheta*"""
PLACEHOLDERS = ["{name}", "{email}", "{password}", "{source}", "{track_link}", "{login_link}"]


def default_template(source: str) -> dict:
    return {"subject": DEFAULT_SUBJECT, "body": DEFAULT_BODY, "placeholders": PLACEHOLDERS,
            "source_label": SOURCES.get(source, source)}


# ---------------------------------------------------------------- reading the file

@dataclass
class Person:
    row_no: int
    email: str = ""
    name: str = ""
    team_key: str = ""
    team_name: str = ""
    leader: bool = False
    mobile: str = ""
    college: str = ""
    course: str = ""
    grad_year: Optional[int] = None
    city: str = ""
    error: str = ""


@dataclass
class Parsed:
    columns: dict = field(default_factory=dict)  # field -> header used
    people: list = field(default_factory=list)


def _cells(filename: str, data: bytes) -> list[list[str]]:
    name = (filename or "").lower()
    if name.endswith((".xlsx", ".xlsm")) or data[:2] == b"PK":
        from openpyxl import load_workbook
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        ws = wb.worksheets[0]
        rows = [["" if v is None else str(v).strip() for v in r] for r in ws.iter_rows(values_only=True)]
        wb.close()
        return rows
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            text = data.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    return [[c.strip() for c in r] for r in csv.reader(io.StringIO(text), dialect)]


def _norm(h: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (h or "").lower()).strip()


_NOT_PERSON_NAME = ("team", "college", "organi", "university", "institute", "company", "father", "mother",
                    "school", "user name", "username", "file", "project", "hackathon", "event", "guardian")


def _find_columns(header: list[str]) -> dict[str, int]:
    norm = [_norm(h) for h in header]
    found: dict[str, int] = {}

    def pick(fieldname, test):
        if fieldname in found:
            return
        for i, h in enumerate(norm):
            if h and i not in found.values() and test(h):
                found[fieldname] = i
                return

    words = lambda h: h.split()  # noqa: E731
    pick("email", lambda h: "email" in h and not any(x in h for x in ("alternate", "parent", "guardian", "team", "leader")))
    pick("email", lambda h: "email" in h)
    pick("team_id", lambda h: "team" in h and ("id" in words(h) or "code" in h or "number" in h))
    pick("team_name", lambda h: "team" in h and "name" in h)
    pick("team_name", lambda h: h in ("team", "team title"))
    pick("first_name", lambda h: h in ("first name", "firstname", "given name"))
    pick("last_name", lambda h: h in ("last name", "lastname", "surname", "family name"))
    pick("name", lambda h: h in ("name", "full name", "candidate name", "candidate s name", "participant name",
                                 "student name", "member name", "your name"))
    pick("name", lambda h: "name" in h and not any(x in h for x in _NOT_PERSON_NAME) and h not in ("first name", "last name"))
    pick("role", lambda h: "role" in h or h in ("leader", "is leader", "team leader", "captain", "is team leader"))
    pick("mobile", lambda h: any(x in h for x in ("mobile", "phone", "contact number", "whatsapp")))
    pick("college", lambda h: any(x in h for x in ("organisation", "organization", "college", "university",
                                                   "institute", "institution", "school")))
    pick("grad_year", lambda h: any(x in h for x in ("passout", "pass out", "graduation", "grad year", "batch",
                                                     "year of study completion", "passing year")))
    pick("course", lambda h: ("course" in h or "degree" in h) and not any(x in h for x in ("duration", "type", "year")))
    pick("city", lambda h: h in ("city", "location", "current city", "candidate s location", "candidate location")
         or h.endswith(" city"))
    return found


def parse(filename: str, data: bytes) -> Parsed:
    rows = [r for r in _cells(filename, data) if any(c for c in r)]
    if not rows:
        raise ValueError("The file is empty.")
    head_at = next((i for i, r in enumerate(rows[:15]) if any("email" in _norm(c) for c in r)), None)
    if head_at is None:
        raise ValueError("No email column found. Upload the registrations export from Unstop or Devfolio "
                         "(its first row should have column names, one of them with \"Email\").")
    header = rows[head_at]
    cols = _find_columns(header)
    out = Parsed(columns={k: header[i] for k, i in cols.items()})
    body = rows[head_at + 1:]
    if len(body) > MAX_ROWS:
        raise ValueError(f"The file has {len(body)} rows; upload at most {MAX_ROWS} at a time.")

    def val(r, key):
        i = cols.get(key)
        return (r[i] if i is not None and i < len(r) else "").strip()

    seen: set[str] = set()
    for n, r in enumerate(body, start=head_at + 2):
        p = Person(row_no=n)
        p.email = val(r, "email").lower()
        p.name = val(r, "name") or " ".join(x for x in (val(r, "first_name"), val(r, "last_name")) if x)
        p.team_name = val(r, "team_name")
        tid = val(r, "team_id")
        p.team_key = f"id:{tid.lower()}" if tid else (f"name:{p.team_name.lower()}" if p.team_name else "")
        p.leader = bool(re.search(r"lead|captain|owner|admin", val(r, "role"), re.I))
        p.mobile = val(r, "mobile")[:30]
        p.college = val(r, "college")[:200]
        p.course = val(r, "course")[:120]
        p.city = val(r, "city")[:120]
        year = re.search(r"(19|20)\d\d", val(r, "grad_year"))
        p.grad_year = int(year.group(0)) if year else None
        if not p.email:
            p.error = "No email"
        elif not EMAIL_RE.match(p.email):
            p.error = f"Not a valid email: {p.email}"
        elif p.email in seen:
            p.error = "Same email appears earlier in the file"
        else:
            seen.add(p.email)
        out.people.append(p)
    return out


# ---------------------------------------------------------------- importing

def _unique_username(db: Session, email: str, taken: set[str]) -> str:
    seed = email.split("@")[0]
    base = re.sub(r"[^a-z0-9_]+", "", seed.lower().replace(".", "_").replace("-", "_"))[:24] or "player"
    if len(base) < 3:
        base = f"{base}_zk"
    candidate, n = base, 1
    while candidate in taken or db.query(User.id).filter(User.username == candidate).first():
        n += 1
        candidate = f"{base}{n}"
    taken.add(candidate)
    return candidate


def _join_code(db: Session) -> str:
    from app.routers.teams import _generate_join_code
    return _generate_join_code(db)


def run_import(db: Session, hackathon: Hackathon, parsed: Parsed, *, source: str, actor: User,
               filename: str | None, send_email: bool, subject: str, body: str, dry_run: bool) -> dict:
    """Create accounts, teams and email rows. With dry_run everything is rolled back and only
    the outcome per person is returned (the preview)."""
    imp = ParticipantImport(hackathon_id=hackathon.id, source=source, filename=filename, created_by=actor.id,
                            send_email=send_email, subject=subject, body=body)
    db.add(imp)
    db.flush()
    limit = hackathon.max_team_members
    taken: set[str] = set()
    access = list(hackathon.access_user_ids or [])
    team_names = {t.name.strip().lower() for t in db.query(Team.name).filter(Team.hackathon_id == hackathon.id)}

    def team_of(user_id: int) -> Team | None:
        return (db.query(Team).join(TeamMember).filter(Team.hackathon_id == hackathon.id,
                                                       TeamMember.user_id == user_id).first())

    def add_row(p: Person, outcome: str, message: str = "", user=None, team=None):
        email_status = "pending" if send_email and outcome in ("created", "added") else "none"
        db.add(ParticipantImportRow(import_id=imp.id, row_no=p.row_no, email=p.email or None, name=p.name or None,
                                    team_name=(team.name if team else p.team_name) or None,
                                    user_id=user.id if user else None, team_id=team.id if team else None,
                                    outcome=outcome, message=message or None, email_status=email_status))

    groups: dict[str, list[Person]] = {}
    for p in parsed.people:
        if p.error:
            add_row(p, "error", p.error)
            continue
        groups.setdefault(p.team_key or f"solo:{p.email}", []).append(p)

    for key, people in groups.items():
        # Leaders first, so the team's leader is the one the file names.
        people.sort(key=lambda p: (not p.leader, p.row_no))
        users = {p.email: db.query(User).filter(func.lower(User.email) == p.email).first() for p in people}
        team: Team | None = None
        for p in people:
            u = users[p.email]
            if u:
                team = team or team_of(u.id)
        for p in people:
            u = users[p.email]
            if u is not None:
                if u.role != UserRole.participant:
                    add_row(p, "error", f"{p.email} is a {u.role.value} account, not a participant", u)
                    continue
                if not u.is_active:
                    add_row(p, "error", "That account is deactivated", u)
                    continue
                current = team_of(u.id)
                if current:
                    add_row(p, "already", f"Already registered in team {current.name}", u, current)
                    continue
            if team is None:
                name = (p.team_name or (f"{p.name}'s team" if p.name else p.email.split("@")[0])).strip()[:80]
                final, n = name, 1
                while final.lower() in team_names:
                    n += 1
                    final = f"{name} ({n})"
                team_names.add(final.lower())
                team = Team(hackathon_id=hackathon.id, name=final, join_code=_join_code(db))
                db.add(team)
                db.flush()
            if limit and len(team.members) >= limit:
                add_row(p, "error", f"Team {team.name} is full (up to {limit} members)", u, team)
                continue
            outcome = "added"
            if u is None:
                u = User(username=_unique_username(db, p.email, taken), email=p.email, role=UserRole.participant,
                         hashed_password="!", must_change_password=True)
                db.add(u)
                db.flush()
                db.add(ParticipantProfile(user_id=u.id, full_name=p.name or None, mobile=p.mobile or None,
                                          college=p.college or None, course=p.course or None,
                                          grad_year=p.grad_year, city=p.city or None))
                outcome = "created"
            role = "leader" if not team.members else "member"
            db.add(TeamMember(team_id=team.id, user_id=u.id, role=role))
            db.flush()
            db.refresh(team)
            if hackathon.private and u.id not in access:
                access.append(u.id)
            add_row(p, outcome, "New account" if outcome == "created" else "Existing account joined the team", u, team)

    if hackathon.private:
        hackathon.access_user_ids = access
    db.flush()
    summary = summarize(db, imp)
    preview = [row_out(r) for r in imp.rows]
    if dry_run:
        db.rollback()
        return {"columns": parsed.columns, "summary": summary, "rows": preview}
    db.commit()
    log.info("Participant import %s (%s) into hackathon %s by user %s: %s", imp.id, source, hackathon.id, actor.id, summary)
    if send_email:
        kick()
    return {"id": imp.id, "columns": parsed.columns, "summary": summary, "rows": preview}


def row_out(r: ParticipantImportRow) -> dict:
    return {"row": r.row_no, "email": r.email, "name": r.name, "team": r.team_name, "outcome": r.outcome,
            "message": r.message, "email_status": r.email_status, "email_error": r.email_error,
            "sent_at": r.sent_at.isoformat() + "Z" if r.sent_at else None}


def summarize(db: Session, imp: ParticipantImport) -> dict:
    db.flush()
    rows = db.query(ParticipantImportRow).filter(ParticipantImportRow.import_id == imp.id).all()
    count = lambda attr, v: sum(1 for r in rows if getattr(r, attr) == v)  # noqa: E731
    return {
        "rows": len(rows),
        "created": count("outcome", "created"), "added": count("outcome", "added"),
        "already": count("outcome", "already"), "errors": count("outcome", "error"),
        "teams": len({r.team_id for r in rows if r.team_id and r.outcome in ("created", "added")}),
        "email_pending": count("email_status", "pending") + count("email_status", "sending"),
        "email_sent": count("email_status", "sent"), "email_failed": count("email_status", "failed"),
    }


def import_out(db: Session, imp: ParticipantImport) -> dict:
    return {"id": imp.id, "source": imp.source, "source_label": SOURCES.get(imp.source, imp.source),
            "filename": imp.filename, "created_at": imp.created_at.isoformat() + "Z", "send_email": imp.send_email,
            "summary": summarize(db, imp)}


# ---------------------------------------------------------------- the welcome emails

def compose(imp: ParticipantImport, row: ParticipantImportRow, user: User) -> tuple[str, str, Optional[str]]:
    """(subject, body, new temporary password or None)."""
    new_password = None
    if user.zetheta_sub and not user.has_password:
        password = 'Log in with "Continue with ZeTheta" using this email'
    elif user.has_password and not user.must_change_password:
        password = "Use your existing Zeckathon password"
    else:
        new_password = temporary_password()
        password = f"{new_password} (you will choose your own password after logging in)"
    values = {
        "{name}": row.name or "Participant", "{email}": user.email, "{password}": password,
        "{source}": SOURCES.get(imp.source, imp.source),
        "{track_link}": f"{SITE}/hackathons/{imp.hackathon_id}/choose-track", "{login_link}": f"{SITE}/login",
    }
    subject, body = imp.subject or DEFAULT_SUBJECT, imp.body or DEFAULT_BODY
    for k, v in values.items():
        subject, body = subject.replace(k, v), body.replace(k, v)
    return subject, body, new_password


_lock = threading.Lock()
_running = False


def kick() -> None:
    """Start this process's sender thread if it isn't running (safe to call often)."""
    global _running
    with _lock:
        if _running:
            return
        _running = True
    threading.Thread(target=_worker, name="participant-import-mail", daemon=True).start()


def _worker() -> None:
    global _running
    from app.database import SessionLocal
    m = mailer.Mailer()
    try:
        while True:
            with SessionLocal() as db:
                if not process_next(db, m):
                    return
            time.sleep(settings.mail_send_interval)
    except Exception:  # noqa: BLE001
        log.exception("Participant import mail worker stopped")
    finally:
        m.close()
        with _lock:
            _running = False


def process_next(db: Session, m) -> bool:
    """Send one pending email. False when there is nothing (sendable) left."""
    now = dt.datetime.utcnow()
    # A process that died mid-send leaves rows in "sending": give them back after 15 minutes.
    db.execute(update(ParticipantImportRow)
               .where(ParticipantImportRow.email_status == "sending",
                      ParticipantImportRow.claimed_at < now - dt.timedelta(minutes=15))
               .values(email_status="pending", claimed_at=None))
    db.commit()
    row = (db.query(ParticipantImportRow)
           .filter(ParticipantImportRow.email_status == "pending",
                   or_(ParticipantImportRow.claimed_at.is_(None), ParticipantImportRow.claimed_at < now))
           .order_by(ParticipantImportRow.id).first())
    if row is None:
        return False
    if not mailer.enabled():
        row.email_error = "Email is not set up on the server"
        db.commit()
        return False
    claimed = db.execute(update(ParticipantImportRow)
                         .where(ParticipantImportRow.id == row.id, ParticipantImportRow.email_status == "pending")
                         .values(email_status="sending", claimed_at=now)).rowcount
    db.commit()
    if not claimed:
        return True  # another process took it
    row = db.get(ParticipantImportRow, row.id)
    user = db.get(User, row.user_id) if row.user_id else None
    if user is None:
        row.email_status, row.email_error = "failed", "Account not found"
        db.commit()
        return True
    subject, body, new_password = compose(row.import_, row, user)
    try:
        if new_password:
            user.hashed_password = get_password_hash(new_password)
            user.must_change_password = True
        m.send(user.email, subject, body)
    except mailer.MailQuotaError as e:
        db.rollback()
        later = now + dt.timedelta(hours=1)
        db.execute(update(ParticipantImportRow).where(ParticipantImportRow.email_status.in_(["pending", "sending"]))
                   .values(email_status="pending", claimed_at=later,
                           email_error="Gmail's sending limit was reached; retrying automatically in an hour"))
        db.commit()
        log.warning("Import mail paused for an hour: %s", e)
        return False
    except Exception as e:  # noqa: BLE001
        db.rollback()
        row = db.get(ParticipantImportRow, row.id)
        row.email_status, row.email_error, row.claimed_at = "failed", str(e)[:300], None
        db.commit()
        log.warning("Import mail to row %s failed: %s", row.id, e)
        return True
    row.email_status, row.email_error, row.sent_at = "sent", None, dt.datetime.utcnow()
    db.commit()
    return True


def resend_failed(db: Session, imp: ParticipantImport) -> int:
    n = (db.query(ParticipantImportRow)
         .filter(ParticipantImportRow.import_id == imp.id, ParticipantImportRow.email_status == "failed")
         .update({"email_status": "pending", "email_error": None, "claimed_at": None}))
    db.commit()
    if n:
        kick()
    return n


def has_pending(db: Session) -> bool:
    return db.query(ParticipantImportRow.id).filter(ParticipantImportRow.email_status == "pending").first() is not None
