import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.database import engine, Base, ensure_columns, _ensure_user_role_enum, schema_lock
from app.logger import setup_logging
from app.routers import auth, hackathons, problem_statements, teams, submissions, evaluate, leaderboard, reports, rounds
from app.routers import cv, game_launch, games, interviews, judges, participants, partner_games, seo, support, tracks, zetheta_auth


def _seed_games():
    from app.database import SessionLocal
    from app.services.games import seed_games

    db = SessionLocal()
    try:
        seed_games(db)
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    setup_logging()
    settings.validate_production()
    # Gunicorn starts several workers at once; they take turns changing the schema.
    with schema_lock(engine):
        Base.metadata.create_all(bind=engine)
        ensure_columns(engine)
        _ensure_user_role_enum()
        _seed_games()
    os.makedirs(settings.upload_dir, exist_ok=True)
    logger = logging.getLogger("app.main")
    logger.info("ZECKATHON backend startup complete (environment=%s)", settings.environment)
    yield
    logger.info("ZECKATHON backend shutdown")


app = FastAPI(
    title="Hackathon Evaluation Platform",
    version="0.1.0",
    lifespan=lifespan,
    docs_url=None if settings.disable_api_docs else "/api/docs",
    redoc_url=None if settings.disable_api_docs else "/api/redoc",
    openapi_url=None if settings.disable_api_docs else "/api/openapi.json",
)

_cors_origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()] or ["*"]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# File types a browser could execute as a page if opened directly.
_ACTIVE_UPLOAD_SUFFIXES = (".svg", ".html", ".htm", ".xml", ".xhtml")


@app.middleware("http")
async def upload_security_headers(request: Request, call_next):
    """Uploaded files are user content served from the app's own origin, so make
    sure the browser never runs scripts from them (they could read the login token)."""
    path = request.url.path
    if path.startswith("/uploads/private/"):
        # CVs live here; they are only given out by /api/users/{id}/cv, after a permission check.
        from fastapi.responses import JSONResponse
        return JSONResponse({"detail": "Not Found"}, status_code=404)
    response = await call_next(request)
    if path.startswith("/uploads/"):
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Content-Security-Policy"] = "script-src 'none'; base-uri 'none'; form-action 'none'"
        if path.lower().endswith(_ACTIVE_UPLOAD_SUFFIXES):
            response.headers["Content-Disposition"] = "attachment"
    return response


app.include_router(zetheta_auth.router, prefix="/api/auth/zetheta", tags=["auth"])
app.include_router(auth.router, prefix="/api/auth", tags=["auth"])
app.include_router(cv.router, prefix="/api", tags=["cv"])
app.include_router(game_launch.router, prefix="/api/games", tags=["games"])
app.include_router(partner_games.router, prefix="/api/partner/ats", tags=["games"])
app.include_router(games.router, prefix="/api/games", tags=["games"])
app.include_router(support.router, prefix="/api/support", tags=["support"])
app.include_router(seo.router, prefix="/api/seo", tags=["seo"])
app.include_router(hackathons.router, prefix="/api/hackathons", tags=["hackathons"])
app.include_router(rounds.router, prefix="/api/hackathons", tags=["rounds"])
app.include_router(tracks.router, prefix="/api/hackathons", tags=["tracks"])
app.include_router(tracks.team_router, prefix="/api/teams", tags=["tracks"])
app.include_router(judges.router, prefix="/api/judges", tags=["judges"])
app.include_router(participants.router, prefix="/api/participants", tags=["participants"])
app.include_router(judges.staff_router, prefix="/api/hackathons", tags=["judges"])
app.include_router(interviews.router, prefix="/api/hackathons", tags=["interviews"])
app.include_router(interviews.webhook_router, prefix="/api/zios", tags=["interviews"])
app.include_router(problem_statements.router, prefix="/api/problem-statements", tags=["problem-statements"])
app.include_router(teams.router, prefix="/api/teams", tags=["teams"])
app.include_router(rounds.judge_router, prefix="/api/submissions", tags=["rounds"])
app.include_router(submissions.router, prefix="/api/submissions", tags=["submissions"])
app.include_router(evaluate.router, prefix="/api/evaluate", tags=["evaluate"])
app.include_router(leaderboard.router, prefix="/api/leaderboard", tags=["leaderboard"])
app.include_router(reports.router, prefix="/api/reports", tags=["reports"])

os.makedirs(settings.upload_dir, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=settings.upload_dir), name="uploads")


@app.get("/api/health")
def health():
    return {"status": "ok"}
