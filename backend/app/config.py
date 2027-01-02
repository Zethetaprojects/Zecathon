import os
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent

DEFAULT_SECRET_KEY = "change-me-in-production"


class Settings(BaseSettings):
    # "production" turns on startup safety checks (see validate_production).
    environment: str = "development"
    database_url: str = "sqlite:///./hackathon.db"
    secret_key: str = DEFAULT_SECRET_KEY
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 60
    # Optional generic LLM endpoint; leave empty unless you run one.
    ai_backend_url: str = ""
    ai_backend_token: str = ""
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    # Per-request timeout for LLM calls, in seconds. Keep below the gunicorn/nginx timeouts.
    llm_timeout_seconds: int = 60
    github_token: str = ""
    upload_dir: str = "uploads"
    max_upload_size: int = 20 * 1024 * 1024  # 20 MB
    disable_api_docs: bool = False
    # Comma-separated list of allowed CORS origins, or "*".
    cors_origins: str = "*"
    # Games are off until the event starts, except for testers (services/games_gate.py).
    games_open_at: str = "2027-01-15T00:00:00+05:30"
    games_testers: str = ""  # extra usernames, emails or user ids, comma-separated
    games_test_hackathons: str = "46,49"  # test contests whose players may play now

    # Public address of this site (scheme + host, no trailing slash). Used to build the
    # ZeTheta redirect URI and to send users back to the app after signing in.
    # Empty in development = derive it from the incoming request.
    public_base_url: str = ""
    # Canonical public address used in sitemaps (search engines index this host).
    site_url: str = "https://www.zeckathon.com"
    # ZeTheta WorkLens (official per-team score and PDF report). Empty URL or key = off.
    # Outgoing email (Google Workspace SMTP with an app password). Empty host = email off.
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    mail_from: str = ""
    mail_from_name: str = "Zeckathon"
    mail_reply_to: str = ""
    # Seconds between emails in a bulk send (Gmail limits how fast and how many per day).
    mail_send_interval: float = 1.2
    # Registration reminder emails (app/services/reminders.py): the contest they're about, and
    # whether this server runs the sender (each email must still be switched on in the admin page).
    reminders_hackathon_id: int = 37
    reminders_sender: bool = True
    worklens_url: str = ""  # e.g. https://worklens.zetheta.online
    worklens_api_key: str = ""
    worklens_auto: bool = False  # run WorkLens on every new submission
    worklens_timeout_seconds: int = 700
    worklens_concurrency: int = 2

    # "Sign in with ZeTheta" (OpenID Connect). Empty client id = button disabled.
    zetheta_issuer: str = ""  # e.g. https://34.100.229.153.sslip.io (no trailing slash)
    # Other addresses of the same ZeTheta server (comma-separated). Result webhooks may name
    # any of them as their issuer, e.g. https://zetheta.online.
    zetheta_other_issuers: str = ""
    zetheta_client_id: str = ""  # zt_...
    zetheta_client_secret: str = ""  # zts_... (server-side only)
    # ZeTheta account type -> Zeckathon role for NEW accounts. ZeTheta admins are never
    # made Zeckathon admins automatically; a superadmin promotes people by hand.
    zetheta_role_map: str = "candidate:participant,employer:employer,college:organizer,admin:participant"

    # Game results pushed by ZeTheta (X-Zetheta-Signature). Empty = webhook disabled.
    zetheta_results_webhook_secret: str = ""
    # Accepted alongside the current secret while rotating it.
    zetheta_results_webhook_secret_previous: str = ""

    # ZeTheta ATS (hiring) plays ZeTheta games through Zeckathon. Empty key = off.
    # The ATS sends only an anonymous player id and code; scores are passed back to it.
    ats_partner_key: str = ""  # the ATS sends it as X-Partner-Key
    ats_results_url: str = ""  # e.g. https://ats.zetheta.online/api/games/zeckathon-results
    ats_webhook_secret: str = ""  # signs the scores sent to ats_results_url

    # ZIOS AI video interviews (assessment mode), used by "AI interview" rounds. Empty = off.
    zios_api: str = ""  # e.g. https://interview-api.zetheta.online (no trailing slash)
    zios_key: str = ""  # zios_test_... or zios_live_... (server-side only)
    # Signs events sent to each interview's callback_url (the key's webhook secret).
    zios_webhook_secret: str = ""
    # Signs events sent to a company endpoint registered for /api/zios/webhook, if any.
    zios_endpoint_secret: str = ""

    # ZECATHON_ENV_FILE points at a different (or nonexistent) .env file. Scripts use it to
    # ignore backend/.env, because on Windows an env var set to "" is dropped, not blanked.
    model_config = SettingsConfigDict(
        env_file=os.environ.get("ZECATHON_ENV_FILE", str(BASE_DIR / ".env")),
        env_file_encoding="utf-8",
    )

    @property
    def is_production(self) -> bool:
        return self.environment.strip().lower() == "production"

    def validate_production(self) -> None:
        """Refuse to start a production server with unsafe defaults."""
        if not self.is_production:
            return
        if not self.secret_key or self.secret_key == DEFAULT_SECRET_KEY or len(self.secret_key) < 32:
            raise RuntimeError(
                "SECRET_KEY is missing, too short, or still the default. "
                "Set a random value of at least 32 characters before starting in production."
            )
        if self.database_url.startswith("sqlite"):
            raise RuntimeError("DATABASE_URL points to SQLite; production must use PostgreSQL.")


settings = Settings()
