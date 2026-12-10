"""Participants' CVs. A CV is personal data: it is stored outside the public /uploads URLs
and given only to its owner, admins, judges, and the organisers of contests the person is
in a team of."""
import datetime as dt
import logging
import os
import re
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from sqlalchemy.orm import Session

from app.auth import get_current_active_user, is_platform_admin
from app.config import settings
from app.database import get_db
from app.models import Hackathon, Team, TeamMember, User, UserRole
from app.schemas import UserOut

router = APIRouter()
log = logging.getLogger(__name__)

MAX_CV_BYTES = 5 * 1024 * 1024
# Extension -> (content type, how the file must start). DOCX is a zip; DOC is an OLE file.
CV_TYPES = {
    ".pdf": ("application/pdf", (b"%PDF",)),
    ".docx": ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", (b"PK\x03\x04",)),
    ".doc": ("application/msword", (b"\xd0\xcf\x11\xe0",)),
}


def cv_dir() -> Path:
    # Inside the uploads volume so it is kept and backed up; /uploads/private/ is never served
    # (see main.upload_security_headers).
    return Path(settings.upload_dir) / "private" / "cv"


def _file(user: User) -> Path | None:
    if not user.cv_path:
        return None
    path = (cv_dir() / Path(user.cv_path).name).resolve()
    return path if path.is_file() else None


def remove_cv_file(user: User) -> None:
    path = _file(user)
    if path:
        try:
            os.remove(path)
        except OSError:
            log.warning("Could not delete CV file for user id=%s", user.id)


def can_see_cv(viewer: User, owner: User, db: Session) -> bool:
    if viewer.id == owner.id or is_platform_admin(viewer) or viewer.role == UserRole.judge:
        return True
    if viewer.role != UserRole.organizer:
        return False
    return bool(
        db.query(TeamMember.id)
        .join(Team, TeamMember.team_id == Team.id)
        .join(Hackathon, Team.hackathon_id == Hackathon.id)
        .filter(TeamMember.user_id == owner.id, Hackathon.created_by == viewer.id)
        .first()
    )


@router.put("/me/cv", response_model=UserOut)
async def upload_cv(file: UploadFile = File(...), db: Session = Depends(get_db),
                    user: User = Depends(get_current_active_user)):
    ext = Path(file.filename or "").suffix.lower()
    if ext not in CV_TYPES:
        raise HTTPException(status_code=400, detail="Upload your CV as a PDF or Word file (.pdf, .docx or .doc).")
    data = await file.read(MAX_CV_BYTES + 1)
    if len(data) > MAX_CV_BYTES:
        raise HTTPException(status_code=413, detail="Your CV must be 5 MB or smaller.")
    if not data.startswith(CV_TYPES[ext][1]):
        raise HTTPException(status_code=400, detail=f"That file isn't a real {ext[1:].upper()} file. Export your CV again and retry.")
    folder = cv_dir()
    os.makedirs(folder, exist_ok=True)
    name = f"{user.id}-{uuid.uuid4().hex}{ext}"
    with open(folder / name, "wb") as fh:
        fh.write(data)
    remove_cv_file(user)
    original = re.sub(r"[^\w.\- ()]+", "_", Path(file.filename or f"cv{ext}").name)[:120] or f"cv{ext}"
    user.cv_path, user.cv_filename, user.cv_uploaded_at = name, original, dt.datetime.utcnow()
    db.commit()
    db.refresh(user)
    log.info("User id=%s uploaded a CV (%s bytes)", user.id, len(data))
    return user


@router.delete("/me/cv", response_model=UserOut)
def delete_cv(db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    remove_cv_file(user)
    user.cv_path = user.cv_filename = user.cv_uploaded_at = None
    db.commit()
    db.refresh(user)
    return user


@router.get("/users/{user_id}/cv")
def download_cv(user_id: int, db: Session = Depends(get_db), viewer: User = Depends(get_current_active_user)):
    owner = db.get(User, user_id)
    if not owner or not can_see_cv(viewer, owner, db):
        raise HTTPException(status_code=404, detail="No CV found")
    path = _file(owner)
    if not path:
        raise HTTPException(status_code=404, detail="No CV found")
    if viewer.id != owner.id:
        log.info("CV of user id=%s opened by user id=%s", owner.id, viewer.id)
    media = CV_TYPES.get(path.suffix.lower(), ("application/octet-stream",))[0]
    return FileResponse(path, media_type=media, filename=owner.cv_filename or path.name,
                        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})
