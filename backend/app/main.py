import asyncio
import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.database import MAX_IN_FLIGHT, engine, Base, ensure_columns, _ensure_user_role_enum, schema_lock
from app.logger import setup_logging
from app.routers import auth, hackathons, problem_statements, teams, submissions, evaluate, leaderboard, reports, rounds
from app.routers import cv, game_launch, games, interviews, judges, participants, partner_games, seo, support, tracks, zetheta_auth, participant_imports, signup_links, reminders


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
    if settings.reminders_sender and settings.is_production:
        from app.services import reminders as reminder_mail
        reminder_mail.start_loop()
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


class UploadSecurityHeaders:
    """Uploaded files are user content served from the app's own origin, so make
    sure the browser never runs scripts from them (they could read the login token).

    A plain ASGI middleware, not @app.middleware("http"): with that (BaseHTTPMiddleware),
    a client that disconnected mid-request could cancel the request before its database
    session was closed. Under load each such request leaked a pooled connection ("idle in
    transaction") until the worker had none left and every request on it timed out."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "") if scope["type"] == "http" else ""
        if not path.startswith("/uploads/"):
            return await self.app(scope, receive, send)
        if path.startswith("/uploads/private/"):
            # CVs live here; they are only given out by /api/users/{id}/cv, after a permission check.
            from fastapi.responses import JSONResponse
            return await JSONResponse({"detail": "Not Found"}, status_code=404)(scope, receive, send)

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                headers = [(k, v) for k, v in message.get("headers", [])
                           if k.lower() not in (b"x-content-type-options", b"content-security-policy", b"content-disposition")
                           or (k.lower() == b"content-disposition" and not path.lower().endswith(_ACTIVE_UPLOAD_SUFFIXES))]
                headers += [(b"x-content-type-options", b"nosniff"),
                            (b"content-security-policy", b"script-src 'none'; base-uri 'none'; form-action 'none'")]
                if path.lower().endswith(_ACTIVE_UPLOAD_SUFFIXES):
                    headers.append((b"content-disposition", b"attachment"))
                message = {**message, "headers": headers}
            await send(message)

        return await self.app(scope, receive, send_with_headers)


app.add_middleware(UploadSecurityHeaders)


class RequestLimit:
    """At most MAX_IN_FLIGHT API requests per worker at once; the rest wait here.

    Without it, a burst of traffic deadlocked a worker. Each sync route and dependency runs
    in a 40-thread pool, and a request keeps its database connection (10 per worker) from
    its first query until it ends. Under load all 40 threads sat waiting for a connection,
    while the 10 connections belonged to requests waiting for a thread. Every waiter timed
    out after 30 s and the next queued request took its place, so the worker stayed stuck
    for minutes after the burst (the load test: 2,500 users, then 8 in 10 requests hanging).

    With no more requests in progress than connections, a started request always gets its
    connection. Waiting here costs no thread; after WAIT_SECONDS the client gets a quick
    503 and retries (the frontend does this for GETs) rather than hanging."""

    WAIT_SECONDS = 15
    EXEMPT = ("/api/health",)

    def __init__(self, app, limit: int = MAX_IN_FLIGHT):
        self.app = app
        self.limit = limit
        self.slots = None  # made inside the worker's event loop, on first use

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or not scope["path"].startswith("/api/") or scope["path"] in self.EXEMPT:
            return await self.app(scope, receive, send)
        if self.slots is None:
            self.slots = asyncio.Semaphore(self.limit)
        try:
            await asyncio.wait_for(self.slots.acquire(), self.WAIT_SECONDS)
        except asyncio.TimeoutError:
            from fastapi.responses import JSONResponse
            busy = JSONResponse({"detail": "Zeckathon is very busy right now. Please try again in a few seconds."},
                                status_code=503, headers={"Retry-After": "3"})
            return await busy(scope, receive, send)
        try:
            await self.app(scope, receive, send)
        finally:
            self.slots.release()


app.add_middleware(RequestLimit)


app.include_router(zetheta_auth.router, prefix="/api/auth/zetheta", tags=["auth"])
app.include_router(auth.router, prefix="/api/auth", tags=["auth"])
app.include_router(cv.router, prefix="/api", tags=["cv"])
app.include_router(game_launch.router, prefix="/api/games", tags=["games"])
app.include_router(partner_games.router, prefix="/api/partner/ats", tags=["games"])
app.include_router(games.router, prefix="/api/games", tags=["games"])
app.include_router(support.router, prefix="/api/support", tags=["support"])
app.include_router(signup_links.router, prefix="/api/signup-links", tags=["signup-links"])
app.include_router(reminders.router, prefix="/api/reminders", tags=["reminders"])
app.include_router(seo.router, prefix="/api/seo", tags=["seo"])
app.include_router(hackathons.router, prefix="/api/hackathons", tags=["hackathons"])
app.include_router(rounds.router, prefix="/api/hackathons", tags=["rounds"])
app.include_router(tracks.router, prefix="/api/hackathons", tags=["tracks"])
app.include_router(tracks.team_router, prefix="/api/teams", tags=["tracks"])
app.include_router(participant_imports.router, prefix="/api/hackathons", tags=["imports"])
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
