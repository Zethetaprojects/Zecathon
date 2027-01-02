"""Registration reminder emails (docs/reminder-emails.md, app/services/reminders.py).

Admin (view_admin_panel to read, manage_users to change)
GET  /api/reminders                    the series: send windows, on/off, who'd get it now, sent, registered since
GET  /api/reminders/{key}/preview      subject and body for one kind of recipient
PUT  /api/reminders/{key}              switch one email on or off
POST /api/reminders/{key}/test         send a sample to yourself
Public
GET  /api/reminders/unsubscribe?t=     a page with an Unsubscribe button
POST /api/reminders/unsubscribe?t=     unsubscribe (the button, and Gmail's one-click unsubscribe)
"""
from __future__ import annotations

import datetime as dt
import html
import logging
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import require_permission
from app.config import settings
from app.database import get_db
from app.models import ReminderSend, ReminderStep, SignupLink, SignupLinkClick, Team, TeamMember, User
from app.services import mailer, reminders
from app.services.mailer import render

router = APIRouter()
log = logging.getLogger(__name__)

Segment = Literal["no_team", "no_track_leader", "no_track_member"]


def _step(key: str) -> dict:
    step = next((s for s in reminders.STEPS if s["key"] == key), None)
    if step is None:
        raise HTTPException(status_code=404, detail="No such reminder")
    return step


def _iso(value):
    return value.isoformat() + "Z" if value else None


@router.get("")
def overview(db: Session = Depends(get_db), _=Depends(require_permission("view_admin_panel"))):
    contest = reminders._contest(db)
    cid = contest.id if contest else None
    now = dt.datetime.utcnow()
    current = reminders.audience(db, cid) if cid else {}
    registered = set()
    if cid:
        registered = {u for (u,) in db.query(TeamMember.user_id).join(Team, Team.id == TeamMember.team_id)
                      .filter(Team.hackathon_id == cid, Team.track_id.isnot(None))}
    switches = {r.key: r for r in db.query(ReminderStep)}
    steps = []
    for s in reminders.STEPS:
        start, end = reminders._window(s["key"], contest)
        rows = db.query(ReminderSend.user_id, ReminderSend.status).filter(ReminderSend.step_key == s["key"]).all()
        sent = [u for u, st in rows if st == "sent"]
        link = db.query(SignupLink).filter(SignupLink.slug == f"zk-{s['key']}").first()
        clicks = db.query(func.count(SignupLinkClick.id)).filter(SignupLinkClick.link_id == link.id).scalar() if link else 0
        sw = switches.get(s["key"])
        state = "upcoming" if now < start else ("open" if end is None or now < end else "ended")
        steps.append({
            "key": s["key"], "label": s["label"], "send_at": _iso(start), "ends_at": _iso(end), "state": state,
            "enabled": bool(sw and sw.enabled), "changed_at": _iso(sw.changed_at) if sw else None,
            "subjects": s["subject"],
            "sent": len(sent), "failed": sum(1 for _u, st in rows if st == "failed"),
            "sending": sum(1 for _u, st in rows if st == "sending"),
            "registered_since": sum(1 for u in sent if u in registered), "clicks": clicks,
        })
    return {
        "contest": {"id": cid, "name": contest.name if contest else None,
                    "registration_closes": _iso(contest.end_date) if contest else None},
        "email_enabled": mailer.enabled(), "sender": mailer.sender(), "sender_running": settings.reminders_sender and settings.is_production,
        "audience": {"no_team": sum(1 for v in current.values() if v == "no_team"),
                     "no_track": sum(1 for v in current.values() if v == "no_track")},
        "unsubscribed": db.query(func.count(User.id)).filter(User.reminders_unsubscribed_at.isnot(None)).scalar(),
        "marketing_no": db.query(func.count(User.id)).filter(User.consent_marketing.is_(False)).scalar(),
        "steps": steps,
    }


@router.get("/{key}/preview")
def preview(key: str, segment: Segment = "no_team", db: Session = Depends(get_db),
            user: User = Depends(require_permission("view_admin_panel"))):
    _step(key)
    seg = "no_team" if segment == "no_team" else "no_track"
    base = reminders._base()
    body = reminders.body_for(key, segment, "Aarav", f"{base}/join/zk-{key}?to=tracks",
                              f"{base}/api/reminders/unsubscribe?t=…", "Priya")
    return {"subject": reminders.subject_for(key, seg), "body": body, "html": render(body)[1],
            "from": f"{settings.mail_from_name or 'Zeckathon'} <{mailer.sender()}>"}


class SwitchIn(BaseModel):
    enabled: bool


@router.put("/{key}")
def switch(key: str, body: SwitchIn, db: Session = Depends(get_db), user: User = Depends(require_permission("manage_users"))):
    _step(key)
    reminders.set_enabled(db, key, body.enabled, user.id)
    log.info("Reminder %s switched %s by user %s", key, "on" if body.enabled else "off", user.id)
    return {"key": key, "enabled": body.enabled}


class TestIn(BaseModel):
    segment: Segment = "no_team"


@router.post("/{key}/test")
def test_send(key: str, body: TestIn, db: Session = Depends(get_db), user: User = Depends(require_permission("manage_users"))):
    _step(key)
    try:
        to = reminders.send_test(db, key, user, body.segment)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except Exception as e:  # noqa: BLE001
        log.warning("Reminder test send failed: %s", e)
        raise HTTPException(status_code=502, detail="The email could not be sent. Try again in a minute.") from e
    return {"sent_to": to}


def _page(title: str, message: str, form_token: str | None = None) -> HTMLResponse:
    button = ""
    if form_token:
        button = (f'<form method="post" action="/api/reminders/unsubscribe?t={html.escape(form_token)}">'
                  '<button type="submit">Unsubscribe</button></form>')
    return HTMLResponse(
        '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        f'<meta name="robots" content="noindex"><title>{html.escape(title)} · Zeckathon</title><style>'
        'body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b12;color:#f4f4f5;font-family:Arial,Helvetica,sans-serif}'
        'main{max-width:420px;padding:32px;border:1px solid #2a2a38;border-radius:16px;background:#15151f;text-align:center}'
        'h1{font-size:22px;margin:0 0 12px}p{line-height:1.5;color:#c4c4cc}a{color:#ffd21f}'
        'button{margin-top:12px;padding:12px 22px;border:0;border-radius:10px;background:#ffd21f;color:#111;font-weight:700;font-size:15px;cursor:pointer}'
        f'</style></head><body><main><h1>{html.escape(title)}</h1><p>{message}</p>{button}'
        '<p><a href="/">Go to Zeckathon</a></p></main></body></html>')


@router.get("/unsubscribe", response_class=HTMLResponse)
def unsubscribe_page(t: str = "", db: Session = Depends(get_db)):
    uid = reminders.read_unsubscribe_token(t)
    user = db.get(User, uid) if uid else None
    if user is None:
        return _page("Link not valid", "This unsubscribe link isn't valid. Use the link in your latest email.")
    if user.reminders_unsubscribed_at:
        return _page("You're unsubscribed", "You won't get any more registration reminders from Zeckathon.")
    return _page("Stop registration reminders?",
                 "You'll stop getting emails reminding you to register for Zeckathon. "
                 "Emails about your account and a contest you've joined still come.", t)


@router.post("/unsubscribe", response_class=HTMLResponse)
def unsubscribe(t: str = "", db: Session = Depends(get_db)):
    uid = reminders.read_unsubscribe_token(t)
    user = db.get(User, uid) if uid else None
    if user is None:
        return _page("Link not valid", "This unsubscribe link isn't valid. Use the link in your latest email.")
    if not user.reminders_unsubscribed_at:
        user.reminders_unsubscribed_at = dt.datetime.utcnow()
        db.commit()
        log.info("User %s unsubscribed from reminders", user.id)
    return _page("You're unsubscribed", "You won't get any more registration reminders from Zeckathon.")
