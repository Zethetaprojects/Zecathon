"""Assessment games: catalogue, the player's own scores, staff tools, the ZeTheta results
webhook, and game scores counted towards hackathons.

Who sees game scores: the player and Zeckathon staff (admin, superadmin). When staff
switch game scores on for a hackathon, that hackathon's organisers and judges also see
the scores of its teams (participants are told on the hackathon page).
"""

import datetime as dt
import json
import logging
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.auth import get_current_active_user, is_platform_admin
from app.database import get_db
from app.models import Game, GameAttempt, Hackathon, Team, TeamMember, User, UserRole
from app.routers.common import can_access_hackathon, can_manage_hackathon
from app.services import games as svc
from app.services import zetheta_oidc

router = APIRouter()
log = logging.getLogger(__name__)


# ---------- schemas ----------

class GameOut(BaseModel):
    slug: str
    name: str
    description: Optional[str] = None
    skills: Optional[str] = None
    play_url: Optional[str] = None
    guest_url: Optional[str] = None
    available: bool

    @classmethod
    def of(cls, g: Game) -> "GameOut":
        return cls(slug=g.slug, name=g.name, description=g.description, skills=g.skills,
                   play_url=g.play_url, guest_url=g.guest_url,
                   available=bool(g.play_url and g.is_active))


class GameAdminOut(GameOut):
    id: int
    zetheta_client_id: Optional[str] = None
    is_active: bool
    sort_order: int


class GameAdminUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    description: Optional[str] = Field(None, max_length=2000)
    skills: Optional[str] = Field(None, max_length=200)
    play_url: Optional[str] = Field(None, max_length=500)
    guest_url: Optional[str] = Field(None, max_length=500)
    zetheta_client_id: Optional[str] = Field(None, max_length=200)
    is_active: Optional[bool] = None
    sort_order: Optional[int] = None

    @field_validator("play_url", "guest_url")
    @classmethod
    def https_url(cls, v: Optional[str]) -> Optional[str]:
        if v in (None, ""):
            return v
        if not (v.startswith("https://") or v.startswith("http://localhost") or v.startswith("http://127.0.0.1")):
            raise ValueError("must be an https:// address")
        return v


class AttemptOut(BaseModel):
    id: int
    game_slug: Optional[str] = None
    game_name: Optional[str] = None
    activity: str
    score: Optional[float] = None
    max_score: Optional[float] = None
    percent: Optional[float] = None
    passed: Optional[bool] = None
    completed: bool
    duration_seconds: Optional[int] = None
    occurred_at: dt.datetime
    voided: bool
    void_reason: Optional[str] = None


class GameSummary(BaseModel):
    slug: str
    name: str
    skills: Optional[str] = None
    play_url: Optional[str] = None
    available: bool
    attempts: int
    best: Optional[AttemptOut] = None


class PlayerGamesOut(BaseModel):
    user_id: int
    username: str
    zetheta_linked: bool
    games: List[GameSummary]
    history: List[AttemptOut]


class VoidIn(BaseModel):
    voided: bool
    reason: Optional[str] = Field(None, max_length=500)


class HackathonGameSettings(BaseModel):
    enabled: bool
    slugs: List[str] = []
    window_start: Optional[dt.datetime] = None
    window_end: Optional[dt.datetime] = None


class MemberGameScore(BaseModel):
    user_id: int
    username: str
    zetheta_linked: bool
    best_percent: dict[str, Optional[float]]
    score: float  # mean of best percents over the counted games; a game not played = 0


class TeamGameScore(BaseModel):
    team_id: int
    team_name: str
    score: float  # mean of member scores
    members: List[MemberGameScore]


class HackathonGameScoresOut(BaseModel):
    hackathon_id: int
    games: List[GameOut]
    window_start: Optional[dt.datetime] = None
    window_end: Optional[dt.datetime] = None
    teams: List[TeamGameScore]


# ---------- helpers ----------

def _require_staff(user: User = Depends(get_current_active_user)) -> User:
    if not is_platform_admin(user):
        raise HTTPException(status_code=403, detail="Staff only")
    return user


def _attempt_out(a: GameAttempt, client_map: dict[str, Game]) -> AttemptOut:
    g = client_map.get(a.client_id)
    return AttemptOut(
        id=a.id, game_slug=g.slug if g else None, game_name=g.name if g else (a.client_name or None),
        activity=a.activity, score=a.score, max_score=a.max_score, percent=a.percent, passed=a.passed,
        completed=a.completed, duration_seconds=a.duration_seconds, occurred_at=a.occurred_at,
        voided=a.voided, void_reason=a.void_reason,
    )


def _player_games(db: Session, user: User) -> PlayerGamesOut:
    games = db.query(Game).filter(Game.is_active.is_(True)).order_by(Game.sort_order, Game.id).all()
    client_map = svc.games_by_client(db)
    attempts = svc.attempts_for(db, [user.zetheta_sub]) if user.zetheta_sub else []
    best = svc.best_by_game(attempts, client_map)
    counts = svc.attempt_counts(attempts, client_map)
    sub = user.zetheta_sub or ""
    summaries = [
        GameSummary(
            slug=g.slug, name=g.name, skills=g.skills, play_url=g.play_url, available=bool(g.play_url),
            attempts=counts.get((sub, g.slug), 0),
            best=_attempt_out(best[(sub, g.slug)], client_map) if (sub, g.slug) in best else None,
        )
        for g in games
    ]
    return PlayerGamesOut(
        user_id=user.id, username=user.username, zetheta_linked=bool(user.zetheta_sub),
        games=summaries, history=[_attempt_out(a, client_map) for a in attempts[:200]],
    )


# ---------- catalogue and the player's own scores ----------

@router.get("", response_model=List[GameOut])
def list_games(db: Session = Depends(get_db)):
    games = db.query(Game).filter(Game.is_active.is_(True)).order_by(Game.sort_order, Game.id).all()
    return [GameOut.of(g) for g in games]


@router.get("/me", response_model=PlayerGamesOut)
def my_games(db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return _player_games(db, user)


@router.get("/users/{user_id}", response_model=PlayerGamesOut)
def user_games(user_id: int, db: Session = Depends(get_db), _: User = Depends(_require_staff)):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return _player_games(db, user)


# ---------- staff tools ----------

@router.get("/admin/games", response_model=List[GameAdminOut])
def admin_list_games(db: Session = Depends(get_db), _: User = Depends(_require_staff)):
    games = db.query(Game).order_by(Game.sort_order, Game.id).all()
    return [GameAdminOut(**GameOut.of(g).model_dump(), id=g.id, zetheta_client_id=g.zetheta_client_id,
                         is_active=g.is_active, sort_order=g.sort_order) for g in games]


@router.put("/admin/games/{slug}", response_model=GameAdminOut)
def admin_update_game(slug: str, payload: GameAdminUpdate, db: Session = Depends(get_db),
                      _: User = Depends(_require_staff)):
    game = db.query(Game).filter(Game.slug == slug).first()
    if not game:
        raise HTTPException(status_code=404, detail="Game not found")
    data = payload.model_dump(exclude_unset=True)
    for field in ("play_url", "guest_url", "zetheta_client_id"):
        if field in data and data[field] == "":
            data[field] = None
    for k, v in data.items():
        setattr(game, k, v)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Another game already uses that ZeTheta client id")
    db.refresh(game)
    return GameAdminOut(**GameOut.of(game).model_dump(), id=game.id, zetheta_client_id=game.zetheta_client_id,
                        is_active=game.is_active, sort_order=game.sort_order)


@router.put("/attempts/{attempt_id}/void", response_model=AttemptOut)
def void_attempt(attempt_id: int, payload: VoidIn, db: Session = Depends(get_db), staff: User = Depends(_require_staff)):
    """Exclude a suspicious attempt from best scores (or restore it). Nothing is deleted."""
    attempt = db.get(GameAttempt, attempt_id)
    if not attempt:
        raise HTTPException(status_code=404, detail="Attempt not found")
    attempt.voided = payload.voided
    attempt.void_reason = (payload.reason or f"Voided by {staff.username}") if payload.voided else None
    db.commit()
    log.info("Game attempt %s %s by %s", attempt.id, "voided" if payload.voided else "restored", staff.username)
    return _attempt_out(attempt, svc.games_by_client(db))


# ---------- results webhook from ZeTheta ----------

class ResultEvent(BaseModel):
    event: str
    id: str = Field(min_length=1, max_length=200)
    issuer: str
    sub: str = Field(min_length=1, max_length=200)
    client_id: str = Field(min_length=1, max_length=200)
    client_name: Optional[str] = Field(None, max_length=200)
    activity: str = Field(min_length=1, max_length=200)
    score: Optional[float] = None
    maxScore: Optional[float] = None
    passed: Optional[bool] = None
    completed: Optional[bool] = True
    durationSeconds: Optional[int] = Field(None, ge=0, le=604800)
    occurredAt: Optional[str] = None
    externalId: Optional[str] = None
    createdAt: Optional[str] = None


@router.post("/results")
async def zetheta_result_webhook(request: Request, db: Session = Depends(get_db)):
    if not svc.webhook_enabled():
        raise HTTPException(status_code=404, detail="Not found")
    raw = await request.body()
    if len(raw) > 64 * 1024:
        raise HTTPException(status_code=413, detail="Payload too large")
    if not svc.verify_signature(raw, request.headers.get("x-zetheta-timestamp"),
                                request.headers.get("x-zetheta-signature")):
        raise HTTPException(status_code=401, detail="Bad signature")
    try:
        event = ResultEvent.model_validate(json.loads(raw))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid body: {exc}")
    if event.event != "result.created":
        return {"status": "ignored"}
    if zetheta_oidc.issuer() and event.issuer.rstrip("/") != zetheta_oidc.issuer():
        raise HTTPException(status_code=400, detail="Unknown issuer")
    if db.query(GameAttempt.id).filter(GameAttempt.zetheta_result_id == event.id).first():
        return {"status": "duplicate"}
    try:
        occurred = svc.parse_time(event.occurredAt)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid occurredAt")
    db.add(GameAttempt(
        zetheta_result_id=event.id, zetheta_sub=event.sub, client_id=event.client_id,
        client_name=event.client_name, activity=event.activity, score=event.score, max_score=event.maxScore,
        passed=event.passed, completed=event.completed if event.completed is not None else True,
        duration_seconds=event.durationSeconds, occurred_at=occurred,
    ))
    try:
        db.commit()
    except IntegrityError:  # the same result delivered twice at the same moment
        db.rollback()
        return {"status": "duplicate"}
    return {"status": "recorded"}


# ---------- game scores in hackathons ----------

def _hackathon(db: Session, hackathon_id: int) -> Hackathon:
    h = db.get(Hackathon, hackathon_id)
    if not h:
        raise HTTPException(status_code=404, detail="Hackathon not found")
    return h


@router.put("/hackathons/{hackathon_id}/settings", response_model=HackathonGameSettings)
def set_hackathon_game_settings(hackathon_id: int, payload: HackathonGameSettings,
                                db: Session = Depends(get_db), _: User = Depends(_require_staff)):
    h = _hackathon(db, hackathon_id)
    known = {slug for (slug,) in db.query(Game.slug).all()}
    unknown = [s for s in payload.slugs if s not in known]
    if unknown:
        raise HTTPException(status_code=400, detail=f"Unknown games: {', '.join(unknown)}")
    if payload.enabled and not payload.slugs:
        raise HTTPException(status_code=400, detail="Pick at least one game")

    def naive(v):
        return v.astimezone(dt.timezone.utc).replace(tzinfo=None) if v and v.tzinfo else v

    start, end = naive(payload.window_start), naive(payload.window_end)
    if start and end and end <= start:
        raise HTTPException(status_code=400, detail="The window must end after it starts")
    h.game_scores_enabled = payload.enabled
    h.game_slugs = list(dict.fromkeys(payload.slugs))
    h.game_window_start, h.game_window_end = start, end
    db.commit()
    return HackathonGameSettings(enabled=bool(h.game_scores_enabled), slugs=h.game_slugs or [],
                                 window_start=h.game_window_start, window_end=h.game_window_end)


@router.get("/hackathons/{hackathon_id}/teams", response_model=HackathonGameScoresOut)
def hackathon_team_game_scores(hackathon_id: int, db: Session = Depends(get_db),
                               user: User = Depends(get_current_active_user)):
    h = _hackathon(db, hackathon_id)
    allowed = is_platform_admin(user) or can_manage_hackathon(user, h) or (
        user.role == UserRole.judge and can_access_hackathon(user, h)
    )
    if not allowed:
        raise HTTPException(status_code=403, detail="Only this hackathon's organisers, judges and staff can see game scores")
    if not h.game_scores_enabled or not h.game_slugs:
        raise HTTPException(status_code=409, detail="Game scores are not switched on for this hackathon")

    games = db.query(Game).filter(Game.slug.in_(h.game_slugs)).order_by(Game.sort_order).all()
    slugs = [g.slug for g in games]
    teams = (
        db.query(Team).filter(Team.hackathon_id == h.id)
        .options(selectinload(Team.members).selectinload(TeamMember.user)).all()
    )
    subs = [m.user.zetheta_sub for t in teams for m in t.members if m.user and m.user.zetheta_sub]
    best = svc.best_by_game(svc.attempts_for(db, subs), svc.games_by_client(db),
                            window_start=h.game_window_start, window_end=h.game_window_end)

    out = []
    for t in teams:
        members = []
        for m in t.members:
            u = m.user
            if not u:
                continue
            per = {s: (best[(u.zetheta_sub, s)].percent if u.zetheta_sub and (u.zetheta_sub, s) in best else None)
                   for s in slugs}
            score = round(sum(v or 0 for v in per.values()) / len(slugs), 2) if slugs else 0.0
            members.append(MemberGameScore(user_id=u.id, username=u.username,
                                           zetheta_linked=bool(u.zetheta_sub), best_percent=per, score=score))
        team_score = round(sum(m.score for m in members) / len(members), 2) if members else 0.0
        out.append(TeamGameScore(team_id=t.id, team_name=t.name, score=team_score, members=members))
    out.sort(key=lambda x: (-x.score, x.team_name.lower()))
    return HackathonGameScoresOut(hackathon_id=h.id, games=[GameOut.of(g) for g in games],
                                  window_start=h.game_window_start, window_end=h.game_window_end, teams=out)
