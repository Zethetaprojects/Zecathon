"""Support page "Send a message" form, and the staff inbox for it."""

import datetime as dt
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy.orm import Session

from app.auth import RateLimiter, _client_ip, decode_access_token, get_current_active_user, is_platform_admin
from app.database import get_db
from app.models import SupportMessage, User

router = APIRouter()

SEND_PER_IP = RateLimiter("support-message", _client_ip, max_requests=5, window_seconds=3600)


class SupportMessageIn(BaseModel):
    email: EmailStr
    message: str = Field(min_length=5, max_length=5000)


class SupportMessageOut(BaseModel):
    id: int
    email: str
    message: str
    user_id: Optional[int] = None
    resolved: bool
    created_at: dt.datetime

    model_config = ConfigDict(from_attributes=True)


def _optional_user(request: Request, db: Session) -> Optional[User]:
    header = request.headers.get("authorization", "")
    if not header.lower().startswith("bearer "):
        return None
    username = decode_access_token(header[7:].strip())
    return db.query(User).filter(User.username == username).first() if username else None


@router.post("/messages", status_code=201)
def send_message(payload: SupportMessageIn, request: Request, db: Session = Depends(get_db),
                 _: bool = Depends(SEND_PER_IP)):
    user = _optional_user(request, db)
    db.add(SupportMessage(email=str(payload.email), message=payload.message.strip(),
                          user_id=user.id if user else None))
    db.commit()
    return {"status": "received"}


def _require_staff(user: User = Depends(get_current_active_user)) -> User:
    if not is_platform_admin(user):
        raise HTTPException(status_code=403, detail="Staff only")
    return user


@router.get("/messages", response_model=List[SupportMessageOut])
def list_messages(include_resolved: bool = False, db: Session = Depends(get_db), _: User = Depends(_require_staff)):
    q = db.query(SupportMessage)
    if not include_resolved:
        q = q.filter(SupportMessage.resolved.is_(False))
    return q.order_by(SupportMessage.created_at.desc()).limit(500).all()


@router.put("/messages/{message_id}/resolve", response_model=SupportMessageOut)
def resolve_message(message_id: int, resolved: bool = True, db: Session = Depends(get_db),
                    _: User = Depends(_require_staff)):
    msg = db.get(SupportMessage, message_id)
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found")
    msg.resolved = resolved
    db.commit()
    db.refresh(msg)
    return msg
