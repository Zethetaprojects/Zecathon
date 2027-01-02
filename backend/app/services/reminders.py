"""Registration reminder emails for Zeckathon (docs/reminder-emails.md).

A fixed series of four emails to people who have a Zeckathon account but have not registered for
the contest (settings.reminders_hackathon_id): no team yet, or on a team that hasn't picked a
track. Each email is off until an admin switches it on (Admin → Reminder emails), goes out from its
send time until the next email's send time (or registration close), and is checked person by
person just before sending, so anyone who registered in the meantime is skipped.

Never sent to: staff, judges, employers, deactivated or merged accounts, people who said no to
marketing emails on the consent form, or people who clicked Unsubscribe in an earlier reminder.
"""
from __future__ import annotations

import datetime as dt
import logging
import threading
import time
from typing import Optional

from jose import JWTError, jwt
from contextlib import contextmanager

from sqlalchemy import or_, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Hackathon, ReminderSend, ReminderStep, SignupLink, Team, TeamMember, User, UserRole
from app.services import mailer

log = logging.getLogger(__name__)

IST = dt.timedelta(hours=5, minutes=30)
TOKEN_TYP = "reminder-unsub"


def _ist(y, m, d, hh, mm=0) -> dt.datetime:
    """A moment given in India time, stored as naive UTC like the rest of the database."""
    return dt.datetime(y, m, d, hh, mm) - IST


# Send times are India time. Each email stops when the next one starts (the last one at
# registration close). Body placeholders: {name}, {link}, {leader}, {unsubscribe}.
STEPS = [
    {
        "key": "reminder-1", "label": "Reminder 1: one step away", "send_at": _ist(2027, 1, 3, 10),
        "subject": {
            "no_team": "You're one step away: join Zeckathon",
            "no_track": "One step left: pick your Zeckathon track",
        },
    },
    {
        "key": "reminder-2", "label": "Reminder 2: 6 days left", "send_at": _ist(2027, 1, 9, 10),
        "subject": {
            "no_team": "6 days left to register for Zeckathon",
            "no_track": "6 days left: your Zeckathon team still needs a track",
        },
    },
    {
        "key": "reminder-3", "label": "Reminder 3: closes tomorrow", "send_at": _ist(2027, 1, 14, 9),
        "subject": {
            "no_team": "Zeckathon registration closes tomorrow at 5 PM",
            "no_track": "Tomorrow 5 PM: pick your Zeckathon track or miss out",
        },
    },
    {
        "key": "reminder-4", "label": "Reminder 4: last call", "send_at": _ist(2027, 1, 15, 9, 30),
        "subject": {
            "no_team": "Last call: Zeckathon registration closes at 5 PM today",
            "no_track": "Last call: pick your track before 5 PM today",
        },
    },
]
STEP_KEYS = [s["key"] for s in STEPS]

_INTRO = {
    "reminder-1": ("You signed up on Zeckathon, but you haven't registered for the contest yet. "
                   "You're one step away."),
    "reminder-2": "Zeckathon starts on *15 January*, and registration is still open for 6 more days.",
    "reminder-3": "Zeckathon registration closes *tomorrow, 15 January, at 5 PM*.",
    "reminder-4": "This is the last reminder: Zeckathon registration closes *today at 5 PM*.",
}
_ASK = {
    "no_team": ("Pick one of the six tracks (HR-Thon, Invest-Thon, Bank-a-Thon, HealthTech, Fin-IdeaThon or "
                "Marketing Strategy IdeaThon) and create or join a team. It takes about two minutes:"),
    "no_track_leader": ("You're on a team, but your team hasn't picked a track yet, so it isn't registered. "
                        "As team leader, pick one of the six tracks here:"),
    "no_track_member": ("You're on a team, but your team hasn't picked a track yet, so it isn't registered. "
                        "Only your team leader ({leader}) can pick it. Ask them to open this link and choose a track:"),
}
_WHAT = ("Zeckathon is a MegaThon of six contests: four tech hackathons and two ideathons. "
         "It starts on *15 January 2027*, and submissions close on *18 January at 11:59 PM*.")
_BUTTON = {"no_team": "Register now", "no_track_leader": "Pick your track", "no_track_member": "Open the track picker"}


def body_for(step_key: str, segment: str, name: str, link: str, unsubscribe: str, leader: str = "your team leader") -> str:
    ask = _ASK[segment].format(leader=leader)
    return (
        f"Hi {name},\n\n"
        f"{_INTRO[step_key]}\n\n"
        f"{ask}\n\n"
        f"*{_BUTTON[segment]}:* {link}\n\n"
        f"{_WHAT}\n\n"
        "Registration closes on *15 January at 5 PM (India time)*.\n\n"
        "See you there,\nTeam Zeckathon\n\n"
        "You're getting this because you have a Zeckathon account and haven't registered for the contest yet. "
        f"Don't want these reminders? Unsubscribe: {unsubscribe}"
    )


def subject_for(step_key: str, segment: str) -> str:
    step = next(s for s in STEPS if s["key"] == step_key)
    return step["subject"]["no_team" if segment == "no_team" else "no_track"]


# -- who gets it --------------------------------------------------------------------------------

def _contest(db: Session) -> Optional[Hackathon]:
    return db.get(Hackathon, settings.reminders_hackathon_id) if settings.reminders_hackathon_id else None


def _window(step_key: str, contest: Optional[Hackathon]) -> tuple[dt.datetime, Optional[dt.datetime]]:
    i = STEP_KEYS.index(step_key)
    start = STEPS[i]["send_at"]
    end = STEPS[i + 1]["send_at"] if i + 1 < len(STEPS) else None
    close = contest.end_date if contest else None
    if close and (end is None or close < end):
        end = close
    return start, end


def _eligible(db: Session):
    """Accounts that may get reminders at all (before looking at their registration)."""
    return db.query(User).filter(
        User.role == UserRole.participant,
        User.is_active.is_(True),
        User.merged_into_id.is_(None),
        User.reminders_unsubscribed_at.is_(None),
        or_(User.consent_marketing.is_(None), User.consent_marketing.is_(True)),
        User.email.isnot(None), User.email != "",
    )


def audience(db: Session, contest_id: int) -> dict[int, str]:
    """{user_id: segment} of everyone not registered right now. Segments: no_team, no_track."""
    in_team = (db.query(TeamMember.id).join(Team, Team.id == TeamMember.team_id)
               .filter(TeamMember.user_id == User.id, Team.hackathon_id == contest_id))
    on_track = in_team.filter(Team.track_id.isnot(None))
    out = {u: "no_team" for (u,) in _eligible(db).filter(~in_team.exists()).with_entities(User.id)}
    for (u,) in _eligible(db).filter(in_team.exists(), ~on_track.exists()).with_entities(User.id):
        out[u] = "no_track"
    return out


def registration_state(db: Session, user_id: int, contest_id: int) -> tuple[Optional[str], Optional[Team]]:
    """(segment, team) for one person right now: segment None means registered (skip them)."""
    rows = (db.query(Team).join(TeamMember, TeamMember.team_id == Team.id)
            .filter(TeamMember.user_id == user_id, Team.hackathon_id == contest_id).all())
    if not rows:
        return "no_team", None
    if any(t.track_id for t in rows):
        return None, None
    return "no_track", rows[0]


# -- links --------------------------------------------------------------------------------------

def unsubscribe_token(user_id: int) -> str:
    return jwt.encode({"typ": TOKEN_TYP, "uid": user_id}, settings.secret_key, algorithm=settings.algorithm)


def read_unsubscribe_token(token: str) -> Optional[int]:
    try:
        data = jwt.decode(token or "", settings.secret_key, algorithms=[settings.algorithm])
    except JWTError:
        return None
    uid = data.get("uid")
    return uid if data.get("typ") == TOKEN_TYP and isinstance(uid, int) else None


def _base() -> str:
    return (settings.public_base_url or "https://www.zeckathon.com").rstrip("/")


def unsubscribe_url(user_id: int) -> str:
    return f"{_base()}/api/reminders/unsubscribe?t={unsubscribe_token(user_id)}"


def step_link(db: Session, step_key: str, contest_id: int) -> SignupLink:
    """The tracked sign-up link for one reminder (Admin → Sign-up links), made the first time it's needed."""
    link = db.query(SignupLink).filter(SignupLink.slug == f"zk-{step_key}").first()
    if link is None:
        step = next(s for s in STEPS if s["key"] == step_key)
        link = SignupLink(slug=f"zk-{step_key}", name=f"Email: {step['label']}", hackathon_id=contest_id,
                          utm_source="zeckathon", utm_medium="email", utm_campaign=step_key, is_active=True)
        db.add(link)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            link = db.query(SignupLink).filter(SignupLink.slug == f"zk-{step_key}").one()
    return link


def button_url(link: SignupLink, segment: str) -> str:
    # Registered accounts need the track picker (behind login); /join counts the click first.
    return f"{_base()}/join/{link.slug}?to=tracks"


def _leader_name(db: Session, team: Optional[Team]) -> Optional[tuple[int, str]]:
    if team is None:
        return None
    lead = next((m for m in team.members if m.role == "leader"), None)
    if lead is None or lead.user is None:
        return None
    return lead.user_id, (lead.user.display_name or lead.user.username)


def compose(db: Session, step_key: str, user: User, segment: str, team: Optional[Team], contest_id: int) -> tuple[str, str]:
    name = (user.display_name or user.username or "there").split(" ")[0]
    seg = segment
    leader = "your team leader"
    if segment == "no_track":
        lead = _leader_name(db, team)
        if lead and lead[0] == user.id:
            seg = "no_track_leader"
        else:
            seg = "no_track_member"
            if lead:
                leader = lead[1]
    link = step_link(db, step_key, contest_id)
    return subject_for(step_key, segment), body_for(step_key, seg, name, button_url(link, seg), unsubscribe_url(user.id), leader)


def headers_for(user_id: int) -> dict:
    url = unsubscribe_url(user_id)
    return {"List-Unsubscribe": f"<{url}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"}


# -- switches and sending -----------------------------------------------------------------------

def is_enabled(db: Session, step_key: str) -> bool:
    row = db.get(ReminderStep, step_key)
    return bool(row and row.enabled)


def set_enabled(db: Session, step_key: str, on: bool, user_id: Optional[int]) -> None:
    row = db.get(ReminderStep, step_key) or ReminderStep(key=step_key)
    row.enabled, row.changed_by, row.changed_at = on, user_id, dt.datetime.utcnow()
    db.add(row)
    db.commit()


def due_step(db: Session, now: Optional[dt.datetime] = None) -> Optional[str]:
    """The reminder whose send window is open now, if it's switched on."""
    now = now or dt.datetime.utcnow()
    contest = _contest(db)
    if contest is None:
        return None
    for s in STEPS:
        start, end = _window(s["key"], contest)
        if start <= now and (end is None or now < end):
            return s["key"] if is_enabled(db, s["key"]) else None
    return None


_paused_until = 0.0


def send_next(db: Session, m, step_key: str, now: Optional[dt.datetime] = None) -> bool:
    """Send this reminder to one more person. False when nobody is left (or sending must pause)."""
    global _paused_until
    contest = _contest(db)
    if contest is None or not mailer.enabled():
        return False
    now = now or dt.datetime.utcnow()
    # Give back rows a dead process left half-sent.
    (db.query(ReminderSend).filter(ReminderSend.step_key == step_key, ReminderSend.status == "sending",
                                   ReminderSend.created_at < now - dt.timedelta(minutes=15))
     .delete(synchronize_session=False))
    db.commit()
    pending = [uid for uid, _seg in sorted(audience(db, contest.id).items())]
    if not pending:
        return False
    already = {u for (u,) in db.query(ReminderSend.user_id).filter(ReminderSend.step_key == step_key)}
    for uid in pending:
        if uid in already:
            continue
        segment, team = registration_state(db, uid, contest.id)
        if segment is None:
            continue
        claim = ReminderSend(step_key=step_key, user_id=uid, segment=segment, status="sending", created_at=now)
        db.add(claim)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            continue  # another process has this person
        user = db.get(User, uid)
        subject, body = compose(db, step_key, user, segment, team, contest.id)
        try:
            m.send(user.email, subject, body, headers=headers_for(uid))
        except mailer.MailQuotaError as e:
            db.delete(claim)
            db.commit()
            _paused_until = time.monotonic() + 3600
            log.warning("Reminder %s paused for an hour (Gmail limit): %s", step_key, e)
            return False
        except Exception as e:  # noqa: BLE001
            claim.status, claim.error = "failed", str(e)[:300]
            db.commit()
            log.warning("Reminder %s to user %s failed: %s", step_key, uid, e)
            return True
        claim.status, claim.sent_at = "sent", dt.datetime.utcnow()
        db.commit()
        return True
    return False


def send_test(db: Session, step_key: str, to_user: User, segment: str) -> str:
    """Send one sample of this reminder to to_user (an admin), whatever their own registration."""
    contest = _contest(db)
    if contest is None:
        raise ValueError("The reminder contest isn't set")
    if not mailer.enabled():
        raise ValueError("Email is not set up on the server")
    seg = {"no_track_leader": "no_track", "no_track_member": "no_track"}.get(segment, segment)
    name = (to_user.display_name or to_user.username or "there").split(" ")[0]
    link = step_link(db, step_key, contest.id)
    body = body_for(step_key, segment, name, button_url(link, segment), unsubscribe_url(to_user.id),
                    "Priya (example)" if segment == "no_track_member" else "your team leader")
    m = mailer.Mailer()
    try:
        m.send(to_user.email, "[Test] " + subject_for(step_key, seg), body, headers=headers_for(to_user.id))
    finally:
        m.close()
    return to_user.email


# -- the background loop: every server process runs one, but only the one holding the lock sends ---

SENDER_LOCK = 726355


@contextmanager
def _sender_lock():
    """True for the one process allowed to send right now (a Postgres advisory lock; SQLite: always)."""
    from app.database import engine
    if engine.dialect.name != "postgresql":
        yield True
        return
    with engine.connect() as conn:
        got = bool(conn.execute(text(f"SELECT pg_try_advisory_lock({SENDER_LOCK})")).scalar())
        conn.commit()
        try:
            yield got
        finally:
            if got:
                conn.execute(text(f"SELECT pg_advisory_unlock({SENDER_LOCK})"))
                conn.commit()


_started = False
_lock = threading.Lock()


def start_loop() -> None:
    global _started
    with _lock:
        if _started:
            return
        _started = True
    threading.Thread(target=_loop, name="reminder-mail", daemon=True).start()


def _loop() -> None:
    from app.database import SessionLocal
    m = mailer.Mailer()
    while True:
        try:
            if time.monotonic() >= _paused_until:
                with _sender_lock() as mine, SessionLocal() as db:
                    key = due_step(db) if mine else None
                    while key and send_next(db, m, key):
                        time.sleep(settings.mail_send_interval)
                        key = due_step(db)
            m.close()
        except Exception:  # noqa: BLE001
            log.exception("Reminder loop error")
            m.close()
        time.sleep(60)
