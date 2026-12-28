"""Organisers bulk-upload people registered on Unstop / Devfolio (app/services/participant_import.py)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.auth import get_current_active_user
from app.database import get_db
from app.models import Hackathon, ParticipantImport, User
from app.routers.common import can_manage_hackathon
from app.services import mailer
from app.services import participant_import as pi

router = APIRouter()
MAX_BYTES = 10 * 1024 * 1024


def _managed(db: Session, hackathon_id: int, user: User) -> Hackathon:
    h = db.get(Hackathon, hackathon_id)
    if not h:
        raise HTTPException(status_code=404, detail="Hackathon not found")
    if not can_manage_hackathon(user, h):
        raise HTTPException(status_code=403, detail="Only this hackathon's organisers can upload participants")
    return h


def _source(source: str) -> str:
    source = (source or "").strip().lower()
    if source not in pi.SOURCES:
        raise HTTPException(status_code=400, detail="Source must be Unstop or Devfolio")
    return source


async def _parse(file: UploadFile) -> tuple[str, pi.Parsed]:
    data = await file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=400, detail="The file is larger than 10 MB")
    try:
        return file.filename or "upload", pi.parse(file.filename or "", data)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:  # noqa: BLE001
        raise HTTPException(status_code=400, detail="Could not read the file. Upload the CSV or Excel export as downloaded.")


@router.get("/{hackathon_id}/imports/template")
def template(hackathon_id: int, source: str = "unstop", db: Session = Depends(get_db),
             user: User = Depends(get_current_active_user)):
    _managed(db, hackathon_id, user)
    return {**pi.default_template(_source(source)), "email_enabled": mailer.enabled(), "sender": mailer.sender()}


@router.post("/{hackathon_id}/imports/preview")
async def preview(hackathon_id: int, source: str = Form(...), file: UploadFile = File(...),
                  db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    h = _managed(db, hackathon_id, user)
    name, parsed = await _parse(file)
    return pi.run_import(db, h, parsed, source=_source(source), actor=user, filename=name, send_email=True,
                         subject="", body="", dry_run=True)


@router.post("/{hackathon_id}/imports")
async def create(hackathon_id: int, source: str = Form(...), send_email: bool = Form(True),
                 subject: str = Form(pi.DEFAULT_SUBJECT), body: str = Form(pi.DEFAULT_BODY),
                 file: UploadFile = File(...), db: Session = Depends(get_db),
                 user: User = Depends(get_current_active_user)):
    h = _managed(db, hackathon_id, user)
    if send_email and "{password}" not in body:
        raise HTTPException(status_code=400, detail="The email must include {password} so new accounts get their login")
    name, parsed = await _parse(file)
    return pi.run_import(db, h, parsed, source=_source(source), actor=user, filename=name, send_email=send_email,
                         subject=subject.strip()[:200] or pi.DEFAULT_SUBJECT, body=body, dry_run=False)


@router.get("/{hackathon_id}/imports")
def list_imports(hackathon_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    _managed(db, hackathon_id, user)
    if pi.has_pending(db):
        pi.kick()  # picks up again after a restart or the hourly Gmail-limit pause
    imps = (db.query(ParticipantImport).filter(ParticipantImport.hackathon_id == hackathon_id)
            .order_by(ParticipantImport.id.desc()).all())
    return [pi.import_out(db, i) for i in imps]


def _import(db: Session, hackathon_id: int, import_id: int) -> ParticipantImport:
    imp = db.get(ParticipantImport, import_id)
    if not imp or imp.hackathon_id != hackathon_id:
        raise HTTPException(status_code=404, detail="Upload not found")
    return imp


@router.get("/{hackathon_id}/imports/{import_id}")
def get_import(hackathon_id: int, import_id: int, db: Session = Depends(get_db),
               user: User = Depends(get_current_active_user)):
    _managed(db, hackathon_id, user)
    imp = _import(db, hackathon_id, import_id)
    return {**pi.import_out(db, imp), "rows": [pi.row_out(r) for r in imp.rows]}


@router.post("/{hackathon_id}/imports/{import_id}/resend-failed")
def resend_failed(hackathon_id: int, import_id: int, db: Session = Depends(get_db),
                  user: User = Depends(get_current_active_user)):
    _managed(db, hackathon_id, user)
    return {"queued": pi.resend_failed(db, _import(db, hackathon_id, import_id))}
