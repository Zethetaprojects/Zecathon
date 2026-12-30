import logging
from datetime import datetime
import datetime as dt
from typing import List

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status, Request
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import (
    RateLimiter,
    _client_ip,
    create_access_token,
    get_current_active_user,
    get_global_settings,
    get_password_hash,
    temporary_password,
    get_role_permissions,
    is_superadmin,
    permissions_for_user,
    require_permission,
    require_superadmin,
    verify_password,
)
from app.database import get_db
from app.models import ConsentRecord, User, UserRole, effective_role_permissions
from app.services import consent, user_merge, zetheta_consent
from app.schemas import (
    AdminPasswordUpdate,
    AdminUserCreate,
    AdminUserOut,
    GlobalSettingsOut,
    GlobalSettingsUpdate,
    MyPermissionsOut,
    PasswordChange,
    Token,
    UserOut,
    UserRoleUpdate,
)

router = APIRouter()
log = logging.getLogger(__name__)

# Rate limits. Many legitimate users can share one IP (a campus Wi-Fi NAT, or
# Cloudflare if real-IP restoration is missing), so per-IP limits are generous
# and the strict limit is per account: 10 login attempts per username per IP in 5 minutes.
LOGIN_PER_IP = RateLimiter("login", _client_ip, max_requests=100, window_seconds=300)
LOGIN_PER_ACCOUNT = RateLimiter("login-account", _client_ip, max_requests=10, window_seconds=300)


@router.post("/register", status_code=status.HTTP_410_GONE)
def register():
    """Retired: accounts are created with ZeTheta (one account for Zeckathon, ZeTheta and its
    games). Signing in with ZeTheta for the first time creates the Zeckathon account."""
    raise HTTPException(
        status_code=status.HTTP_410_GONE,
        detail="Create your account with ZeTheta: use \"Continue with ZeTheta\" on the sign-in page.",
    )


@router.post("/login", response_model=Token)
def login(
    request: Request,
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
    _: bool = Depends(LOGIN_PER_IP),
):
    LOGIN_PER_ACCOUNT.hit(db, f"{_client_ip(request)}|{form_data.username.strip().lower()}")
    login_id = form_data.username.strip()
    user = db.query(User).filter(User.username == login_id).first()
    if user is None and "@" in login_id:
        # Accounts made from an Unstop / Devfolio upload are given their email to log in with.
        user = db.query(User).filter(func.lower(User.email) == login_id.lower()).first()
    if user and not user.has_password:
        raise HTTPException(
            status_code=400,
            detail="This account signs in with ZeTheta. Use \"Continue with ZeTheta\".",
        )
    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(status_code=400, detail="Incorrect username, email or password")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="This account has been deactivated")
    token = create_access_token(data={"sub": user.username})
    return {"access_token": token, "token_type": "bearer"}


@router.get("/me", response_model=UserOut)
def me(current_user: User = Depends(get_current_active_user)):
    return current_user


@router.post("/me/accept-terms", response_model=UserOut)
def accept_terms(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Record that the user accepted the current Terms and Privacy Policy (ZeTheta
    sign-ups and accounts created before the Terms existed are asked once)."""
    if not current_user.accepted_terms_at:
        current_user.accepted_terms_at = datetime.utcnow()
        db.commit()
        db.refresh(current_user)
    return current_user


class ConsentIn(BaseModel):
    version: str
    # Every item key the person ticked (required and optional).
    accepted: list[str]


@router.post("/me/consent", response_model=UserOut)
def give_consent(
    body: ConsentIn,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Record the data consent form. Every required item must be ticked; marketing and
    cookies are optional and can be changed later by sending the form again."""
    if body.version != consent.CURRENT_VERSION:
        raise HTTPException(status_code=409, detail="The consent form has changed. Please reload the page and read it again.")
    ticked = set(body.accepted)
    missing = [k for k in consent.REQUIRED_KEYS if k not in ticked]
    if missing:
        raise HTTPException(status_code=400, detail="Please tick every required item to continue.")
    items = {k: True for k in consent.REQUIRED_KEYS}
    items.update({k: k in ticked for k in consent.OPTIONAL_KEYS})
    now = datetime.utcnow()
    db.add(ConsentRecord(
        user_id=current_user.id, version=body.version, items=items,
        ip=_client_ip(request), user_agent=(request.headers.get("user-agent") or "")[:400] or None,
    ))
    current_user.consent_version = body.version
    current_user.consent_at = now
    current_user.consent_marketing = items["marketing"]
    current_user.consent_cookies = items["cookies"]
    if not current_user.accepted_terms_at:
        current_user.accepted_terms_at = now
    db.commit()
    db.refresh(current_user)
    return current_user


class EmployerSharingIn(BaseModel):
    share: bool


@router.get("/me/employer-sharing")
def get_employer_sharing(current_user: User = Depends(get_current_active_user)):
    """The question about employers on ZeTheta (ZeTheta's wording) and the user's answer."""
    questions = zetheta_consent.current_questions()
    return {
        "version": zetheta_consent.version_tag(questions),
        "questions": [{"key": q["key"], "label": q["label"]} for q in questions],
        "answer": current_user.employer_sharing,
        "answered_at": current_user.employer_sharing_at,
        "zetheta_linked": bool(current_user.zetheta_sub),
        "recorded_on_zetheta": bool(current_user.employer_sharing_synced_at and current_user.employer_sharing_at
                                    and current_user.employer_sharing_synced_at >= current_user.employer_sharing_at),
    }


@router.put("/me/employer-sharing", response_model=UserOut)
def set_employer_sharing(
    body: EmployerSharingIn,
    request: Request,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Yes or no to both questions (they are asked together); recorded on ZeTheta in the background."""
    from app.auth import _client_ip

    current_user.employer_sharing = body.share
    current_user.employer_sharing_at = datetime.utcnow()
    current_user.employer_sharing_ip = _client_ip(request)
    # The wording on screen when they answered (as ZeTheta asks it now).
    current_user.employer_sharing_version = zetheta_consent.version_tag(zetheta_consent.current_questions())
    db.commit()
    db.refresh(current_user)
    background.add_task(zetheta_consent.push_in_background, current_user.id)
    return current_user


@router.get("/me/permissions", response_model=MyPermissionsOut)
def my_permissions(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Effective feature toggles for the current user, used by the frontend to show or hide actions."""
    return MyPermissionsOut(role=current_user.role, permissions=permissions_for_user(current_user, db))


@router.get("/admin/users", response_model=List[UserOut])
def list_users(
    db: Session = Depends(get_db),
    _: User = Depends(require_permission("manage_users")),
):
    return db.query(User).order_by(User.created_at.desc()).all()


def _set_temporary_password(user: User, password: str | None) -> str:
    """Give the account a password the admin hands over; the person must replace it."""
    password = password or temporary_password()
    user.hashed_password = get_password_hash(password)
    user.must_change_password = True
    return password


@router.post("/admin/users", response_model=AdminUserOut, status_code=status.HTTP_201_CREATED)
def admin_create_user(
    payload: AdminUserCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("manage_users")),
):
    """Staff accounts (judges, organisers, admins) are created here; participants sign up
    with ZeTheta. Without a password, a temporary one is made and returned once."""
    if payload.role in (UserRole.superadmin, UserRole.admin) and not is_superadmin(current_user):
        raise HTTPException(status_code=403, detail="Only superadmin can create admin or superadmin users")
    email = payload.email.strip().lower()
    if db.query(User).filter((User.username == payload.username) | (User.email.ilike(email))).first():
        raise HTTPException(status_code=400, detail="Username or email already registered")
    user = User(username=payload.username, email=email, role=payload.role, hashed_password="!")
    temp = _set_temporary_password(user, payload.password)
    db.add(user)
    db.commit()
    db.refresh(user)
    return AdminUserOut.model_validate(user).model_copy(update={"temp_password": temp})


@router.put("/admin/users/{user_id}/password", response_model=AdminUserOut)
def admin_update_password(
    user_id: int,
    payload: AdminPasswordUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("manage_users")),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.role in (UserRole.superadmin, UserRole.admin) and not is_superadmin(current_user) and user.id != current_user.id:
        raise HTTPException(status_code=403, detail="Only superadmin can reset admin or superadmin passwords")
    temp = _set_temporary_password(user, payload.password)
    db.commit()
    db.refresh(user)
    return AdminUserOut.model_validate(user).model_copy(update={"temp_password": temp})


@router.put("/me/password", response_model=UserOut)
def change_my_password(
    payload: PasswordChange,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Change your own Zeckathon password. Participants linked to ZeTheta change theirs on
    ZeTheta, so the two never drift apart."""
    LOGIN_PER_ACCOUNT.hit(db, f"pw-change|{current_user.id}")
    if current_user.zetheta_sub and current_user.role == UserRole.participant:
        raise HTTPException(status_code=400, detail="Your account uses ZeTheta. Change your password on ZeTheta.")
    # The temporary password may be left out (signing in with it proved it); if given, it must match.
    skip = bool(current_user.must_change_password) and current_user.has_password and not payload.current_password
    if not skip and (
        not current_user.has_password or not verify_password(payload.current_password, current_user.hashed_password)
    ):
        raise HTTPException(status_code=400, detail="Your current password is not correct")
    if current_user.has_password and verify_password(payload.new_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Choose a password different from the current one")
    current_user.hashed_password = get_password_hash(payload.new_password)
    current_user.must_change_password = False
    db.commit()
    db.refresh(current_user)
    return current_user


@router.post("/me/logout-all", status_code=204)
def logout_all_devices(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    """Sign this account out everywhere: every token issued before now stops working."""
    import datetime as _dt
    current_user.tokens_valid_after = _dt.datetime.utcnow()
    db.commit()


@router.put("/users/{user_id}/role", response_model=UserOut)
def update_user_role(
    user_id: int,
    payload: UserRoleUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("manage_users")),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if user.id == current_user.id and payload.role != user.role:
        if user.role == UserRole.superadmin:
            raise HTTPException(status_code=400, detail="You cannot demote yourself from superadmin")
        if user.role == UserRole.admin:
            raise HTTPException(status_code=400, detail="You cannot demote yourself from admin")

    if payload.role == UserRole.superadmin or user.role == UserRole.superadmin:
        if not is_superadmin(current_user):
            raise HTTPException(status_code=403, detail="Only superadmin can manage superadmin roles")

    if payload.role == UserRole.admin or user.role == UserRole.admin:
        if not is_superadmin(current_user):
            raise HTTPException(status_code=403, detail="Only superadmin can manage admin roles")

    if user.role == UserRole.admin and payload.role != UserRole.admin:
        if not is_superadmin(current_user):
            other_admin = db.query(User).filter(User.id != user.id, User.role == UserRole.admin).first()
            if not other_admin:
                raise HTTPException(status_code=400, detail="Cannot demote the last admin")

    user.role = payload.role
    db.commit()
    db.refresh(user)
    return user


class MergeIn(BaseModel):
    keep_id: int
    remove_id: int


@router.get("/admin/users/duplicates", response_model=list)
def list_duplicate_users(
    db: Session = Depends(get_db),
    _: User = Depends(require_permission("manage_users")),
):
    """Groups of active accounts that look like the same person."""
    return user_merge.find_duplicates(db)


@router.post("/admin/users/merge", response_model=dict)
def merge_duplicate_users(
    payload: MergeIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_permission("manage_users")),
):
    """Move everything from remove_id to keep_id, then deactivate remove_id."""
    keep, remove = db.get(User, payload.keep_id), db.get(User, payload.remove_id)
    if not keep or not remove:
        raise HTTPException(status_code=404, detail="User not found")
    staff = (UserRole.superadmin, UserRole.admin)
    if (keep.role in staff or remove.role in staff) and not is_superadmin(current_user):
        raise HTTPException(status_code=403, detail="Only superadmin can merge admin accounts")
    if remove.id == current_user.id:
        raise HTTPException(status_code=400, detail="You can't merge away the account you're signed in with")
    try:
        result = user_merge.merge_users(db, keep=keep, remove=remove)
    except user_merge.MergeError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail=str(exc))
    log.info("User %s merged into %s by user id=%s: %s", remove.id, keep.id, current_user.id, result["moved"])
    return result


@router.get("/admin/stats", response_model=dict)
def admin_stats(
    db: Session = Depends(get_db),
    _: User = Depends(require_superadmin),
):
    from sqlalchemy import func
    from app.models import Hackathon, Team, TeamMember, Submission, Evaluation
    users = db.query(User).count()
    return {
        "users": users,
        "users_by_role": {
            "superadmin": db.query(User).filter(User.role == UserRole.superadmin).count(),
            "admin": db.query(User).filter(User.role == UserRole.admin).count(),
            "organizer": db.query(User).filter(User.role == UserRole.organizer).count(),
            "judge": db.query(User).filter(User.role == UserRole.judge).count(),
            "participant": db.query(User).filter(User.role == UserRole.participant).count(),
        },
        "hackathons": db.query(Hackathon).count(),
        "teams": db.query(Team).count(),
        # People in at least one team, each counted once.
        "participants": db.query(func.count(func.distinct(TeamMember.user_id))).scalar() or 0,
        "submissions": db.query(Submission).count(),
        "evaluations": db.query(Evaluation).count(),
    }


IST = dt.timezone(dt.timedelta(hours=5, minutes=30))


@router.get("/admin/signups", response_model=dict)
def admin_signups(
    db: Session = Depends(get_db),
    _: User = Depends(require_permission("view_admin_panel")),
):
    """New accounts per day (India time), for the admin panel. Merged duplicates are left out."""
    now = dt.datetime.now(IST)
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)

    def utc(local: dt.datetime) -> dt.datetime:
        return local.astimezone(dt.timezone.utc).replace(tzinfo=None)

    since = utc(today - dt.timedelta(days=29))
    rows = (
        db.query(User)
        .filter(User.created_at >= since, User.merged_into_id.is_(None))
        .order_by(User.created_at.desc())
        .all()
    )
    days = [(today - dt.timedelta(days=i)).date() for i in range(29, -1, -1)]
    per_day = {d: 0 for d in days}
    for u in rows:
        d = u.created_at.replace(tzinfo=dt.timezone.utc).astimezone(IST).date()
        if d in per_day:
            per_day[d] += 1
    todays = [u for u in rows if u.created_at >= utc(today)]
    return {
        "as_of": now.isoformat(),
        "today": per_day[days[-1]],
        "yesterday": per_day[days[-2]],
        "last_7_days": sum(per_day[d] for d in days[-7:]),
        "last_30_days": sum(per_day.values()),
        "total": db.query(User).filter(User.merged_into_id.is_(None)).count(),
        "today_via_zetheta": sum(1 for u in todays if u.zetheta_sub),
        "daily": [{"date": d.isoformat(), "count": per_day[d]} for d in days[-14:]],
        "today_users": [
            {"id": u.id, "name": u.display_name or u.username, "username": u.username, "role": u.role.value,
             "created_at": u.created_at, "via_zetheta": bool(u.zetheta_sub)}
            for u in todays[:100]
        ],
    }


@router.get("/admin/settings", response_model=GlobalSettingsOut)
def get_settings(
    db: Session = Depends(get_db),
    _: User = Depends(require_superadmin),
):
    gs = get_global_settings(db)
    return GlobalSettingsOut(
        registration_open=gs.registration_open,
        role_permissions=get_role_permissions(db),
    )


@router.put("/admin/settings", response_model=GlobalSettingsOut)
def update_settings(
    payload: GlobalSettingsUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_superadmin),
):
    gs = get_global_settings(db)
    if payload.registration_open is not None:
        gs.registration_open = payload.registration_open
    if payload.role_permissions is not None:
        updated = effective_role_permissions(payload.role_permissions.model_dump())
        # Superadmin always keeps every feature, so it cannot be locked out.
        updated["superadmin"] = {f: True for f in updated["superadmin"]}
        gs.role_permissions = updated
    db.commit()
    db.refresh(gs)
    return GlobalSettingsOut(
        registration_open=gs.registration_open,
        role_permissions=get_role_permissions(db),
    )
