from contextlib import contextmanager
import logging

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker, declarative_base

from app.config import settings

_is_sqlite = settings.database_url.startswith("sqlite")
POOL_SIZE, POOL_OVERFLOW = 5, 5
engine = create_engine(
    settings.database_url,
    connect_args={"check_same_thread": False} if _is_sqlite else {},
    # Postgres allows 100 connections by default; with up to 8 gunicorn workers,
    # 5 + 5 per worker stays under that. pre_ping drops connections Postgres closed.
    **({} if _is_sqlite else {"pool_size": POOL_SIZE, "max_overflow": POOL_OVERFLOW, "pool_pre_ping": True, "pool_recycle": 1800}),
)
# Most requests a worker serves at once (app.main.RequestLimit): one connection each, so
# a request that has started can always get its connection. See RequestLimit for why.
MAX_IN_FLIGHT = POOL_SIZE + POOL_OVERFLOW
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


MIGRATION_SPECS = {
    "games": [
        ("guest_url", "VARCHAR"),
        ("launch_url", "VARCHAR"),
        ("api_key_hash", "VARCHAR"),
        ("api_key_hint", "VARCHAR"),
        ("events_url", "VARCHAR"),
        ("events_key", "VARCHAR"),
        ("score_facets", "JSON"),
        ("scoring_note", "TEXT"),
        ("event_options", "JSON"),
    ],
    "game_attempts": [
        ("user_id", "INTEGER"),
        ("launch_id", "VARCHAR"),
        ("hackathon_id", "INTEGER"),
        ("round_number", "INTEGER"),
        ("data", "JSON"),
        ("zetheta_exported_at", "TIMESTAMP"),
    ],
    "hackathons": [
        ("winner_rules", "JSON"),
        ("private", "BOOLEAN"),
        ("access_user_ids", "JSON"),
        ("rubric", "JSON"),
        ("duration_hours", "INTEGER"),
        ("banner_path", "VARCHAR"),
        ("max_participants", "INTEGER"),
        ("max_team_members", "INTEGER"),
        ("submission_deadline", "TIMESTAMP"),
        ("submission_guidelines", "TEXT"),
        ("one_statement_per_team", "BOOLEAN"),
        ("partner_name", "VARCHAR"),
        ("partner_slug", "VARCHAR"),
        ("partner_number", "INTEGER"),
        ("partner_logo_path", "VARCHAR"),
        ("partner_website", "VARCHAR"),
        ("game_scores_enabled", "BOOLEAN"),
        ("game_slugs", "JSON"),
        ("game_window_start", "TIMESTAMP"),
        ("game_window_end", "TIMESTAMP"),
        ("updated_at", "TIMESTAMP"),
        ("track_deadline", "TIMESTAMP"),
        ("judging_at", "TIMESTAMP"),
        ("judging_meet_url", "VARCHAR"),
        ("judge_brief", "JSON"),
        ("pinned_at", "TIMESTAMP"),
        ("prize_pool", "VARCHAR"),
        ("headline", "VARCHAR"),
        ("prizes", "JSON"),
    ],
    "users": [
        ("tokens_valid_after", "TIMESTAMP"),
        ("zetheta_issuer", "VARCHAR"),
        ("zetheta_sub", "VARCHAR"),
        ("display_name", "VARCHAR"),
        ("accepted_terms_at", "TIMESTAMP"),
        ("must_change_password", "BOOLEAN"),
        ("merged_into_id", "INTEGER"),
        ("merged_zetheta_sub", "VARCHAR"),
        ("cv_path", "VARCHAR"),
        ("cv_filename", "VARCHAR"),
        ("cv_uploaded_at", "TIMESTAMP"),
        ("employer_sharing", "BOOLEAN"),
        ("employer_sharing_at", "TIMESTAMP"),
        ("employer_sharing_ip", "VARCHAR"),
        ("employer_sharing_version", "VARCHAR"),
        ("employer_sharing_synced_at", "TIMESTAMP"),
        ("consent_version", "VARCHAR"),
        ("consent_at", "TIMESTAMP"),
        ("consent_marketing", "BOOLEAN"),
        ("consent_cookies", "BOOLEAN"),
        ("signup_link_id", "INTEGER"),
        ("signup_utm", "JSON"),
        ("reminders_unsubscribed_at", "TIMESTAMP"),
    ],
    "problem_statements": [
        ("worklens_guide", "JSON"),
        ("rubric", "JSON"),
        ("track_id", "INTEGER"),
        ("round_number", "INTEGER"),
    ],
    "teams": [
        ("join_code", "VARCHAR"),
        ("track_id", "INTEGER"),
        ("track_set_at", "TIMESTAMP"),
    ],
    "submissions": [
        ("github_url", "VARCHAR"),
        ("ppt_url", "VARCHAR"),
        ("round_number", "INTEGER"),
    ],
    "hackathon_rounds": [
        ("results_published", "BOOLEAN"),
        ("kind", "VARCHAR"),
        ("game_slugs", "JSON"),
        ("opens_at", "TIMESTAMP"),
        ("published_at", "TIMESTAMP"),
        ("attempt_rule", "VARCHAR"),
        ("track_ids", "JSON"),
        ("track_games", "JSON"),
        ("open_to", "VARCHAR"),
        ("game_settings", "JSON"),
    ],
    "game_events": [
        ("config", "JSON"),
    ],
    "tracks": [
        ("areas", "JSON"),
        ("judging_at", "TIMESTAMP"),
        ("meet_url", "VARCHAR"),
        ("judge_rubric", "JSON"),
    ],
    "judge_scores": [
        ("marks", "JSON"),
    ],
    "worklens_reports": [
        ("review_reasons", "JSON"),
    ],
    "interview_assessments": [
        ("problem_statement_id", "INTEGER"),
    ],
    "evaluations": [
        ("category_max_points", "JSON"),
        ("category_explanations", "JSON"),
        ("judge_questions", "JSON"),
        ("overall_assessment", "TEXT"),
        ("key_strengths", "JSON"),
        ("areas_for_improvement", "JSON"),
        ("review_note", "TEXT"),
        ("reviewed_by", "VARCHAR"),
        ("reviewed_at", "TIMESTAMP"),
        ("llm_source", "VARCHAR"),
    ],
}

# Before llm_source existed, a failed LLM call silently stored the mock scorer's
# output. Those rows have no category explanations and the fallback judge questions.
_MOCK_FINGERPRINT = "%biggest trade-off you made%"


def _sql_type(dialect: str, logical_type: str) -> str:
    """Map a logical column type to a concrete DDL type for SQLite or PostgreSQL."""
    if dialect == "sqlite":
        return {"JSON": "TEXT", "BOOLEAN": "INTEGER", "VARCHAR": "VARCHAR", "INTEGER": "INTEGER"}.get(
            logical_type, logical_type
        )
    return {"JSON": "JSONB"}.get(logical_type, logical_type)


def ensure_columns(engine):
    """Lightweight migration: add missing columns to existing tables.

    Works for both SQLite and PostgreSQL. Only additive changes are supported.
    """
    inspector = inspect(engine)
    dialect = engine.dialect.name
    for table, columns in MIGRATION_SPECS.items():
        try:
            existing = {c["name"] for c in inspector.get_columns(table)}
        except Exception:
            continue
        for col_name, col_type in columns:
            if col_name not in existing:
                with engine.begin() as conn:
                    conn.execute(
                        text(f"ALTER TABLE {table} ADD COLUMN {col_name} {_sql_type(dialect, col_type)}")
                    )

    _flag_legacy_mock_evaluations(engine)

    # Submissions made before rounds existed belong to round 1.
    try:
        with engine.begin() as conn:
            conn.execute(text("UPDATE submissions SET round_number = 1 WHERE round_number IS NULL"))
    except Exception:
        logging.getLogger(__name__).exception("Could not backfill submission round numbers")

    # One Zeckathon account per ZeTheta identity (the column may have been added by ALTER above).
    try:
        with engine.begin() as conn:
            conn.execute(text(
                "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_zetheta_sub ON users(zetheta_sub)"
            ))
    except Exception:
        logging.getLogger(__name__).exception("Could not create the zetheta_sub index")

    # Each partner's hackathons are numbered 1, 2, 3... with no duplicates.
    try:
        with engine.begin() as conn:
            conn.execute(text(
                "CREATE UNIQUE INDEX IF NOT EXISTS idx_hackathons_partner ON hackathons(partner_slug, partner_number)"
            ))
    except Exception:
        logging.getLogger(__name__).exception("Could not create the partner URL index")

    # Ensure unique index on team join codes (existing NULLs are allowed by most DBs).
    try:
        with engine.begin() as conn:
            conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS idx_teams_join_code ON teams(join_code)"))
    except Exception:
        pass


def _flag_legacy_mock_evaluations(engine):
    """Mark legacy evaluations that look like silent mock fallbacks so organisers can re-run them."""
    try:
        if "evaluations" not in inspect(engine).get_table_names():
            return
        cast = "::text" if engine.dialect.name == "postgresql" else ""
        with engine.begin() as conn:
            conn.execute(
                text(
                    f"""
                    UPDATE evaluations
                    SET llm_source = 'suspected_mock', needs_review = :true
                    WHERE llm_source IS NULL
                      AND verdict <> 'NOT ASSESSABLE'
                      AND judge_questions{cast} LIKE :fingerprint
                      AND (category_explanations IS NULL OR category_explanations{cast} IN ('{{}}', 'null'))
                    """
                ),
                {"fingerprint": _MOCK_FINGERPRINT, "true": True},
            )
    except Exception:
        logging.getLogger(__name__).exception("Could not flag legacy mock evaluations")


def _add_user_role_column():
    """Lightweight migration: add role column to users if it doesn't exist."""
    if not settings.database_url.startswith("sqlite"):
        return
    with engine.connect() as conn:
        tables = [row[0] for row in conn.execute(text("SELECT name FROM sqlite_master WHERE type='table'")).fetchall()]
        if "users" not in tables:
            return
        columns = [row[1] for row in conn.execute(text("PRAGMA table_info(users)")).fetchall()]
        if "role" not in columns:
            conn.execute(text("ALTER TABLE users ADD COLUMN role VARCHAR(20) DEFAULT 'participant'"))
            conn.commit()


def _ensure_user_role_enum():
    """Lightweight migration: ensure the PostgreSQL user role enum includes 'superadmin'."""
    if not settings.database_url.startswith("postgresql"):
        return
    try:
        with engine.begin() as conn:
            # Discover the enum type backing the users.role column and add superadmin if missing.
            row = conn.execute(
                text(
                    """
                    SELECT t.typname
                    FROM pg_type t
                    JOIN pg_enum e ON t.oid = e.enumtypid
                    JOIN pg_attribute a ON a.atttypid = t.oid
                    JOIN pg_class c ON c.oid = a.attrelid
                    WHERE c.relname = 'users' AND a.attname = 'role'
                    LIMIT 1
                    """
                )
            ).fetchone()
            if row:
                enum_name = row[0]
                for value in ("superadmin", "employer"):
                    conn.execute(text(f"ALTER TYPE {enum_name} ADD VALUE IF NOT EXISTS '{value}'"))
    except Exception:
        pass


_add_user_role_column()
_ensure_user_role_enum()


async def get_db():
    """One session per request.

    Async on purpose: a sync generator dependency is opened and closed in the thread
    pool. Under load, with every pool thread busy, a request whose client had given up
    could be cancelled while waiting for a thread to close its session, so the session
    was never closed and its connection stayed checked out ("idle in transaction") for
    good. After ten of those a worker had no connections left and every request on it
    hung. Here the close runs on the event loop, and runs even when the request is cancelled."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@contextmanager
def schema_lock(bind):
    """Serialise startup schema changes across workers (a Postgres advisory lock).

    Without it, workers starting together race to create the same tables, columns and
    types, and all but one fail with "already exists". SQLite needs no lock."""
    if bind.dialect.name != "postgresql":
        yield
        return
    with bind.connect() as conn:
        conn.execute(text("SELECT pg_advisory_lock(726354)"))
        conn.commit()
        try:
            yield
        finally:
            conn.execute(text("SELECT pg_advisory_unlock(726354)"))
            conn.commit()
