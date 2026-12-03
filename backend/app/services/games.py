"""Assessment games: catalogue, webhook signature checks and best-attempt scoring.

Games live on their own sites. Players sign in there with ZeTheta, games post results to
ZeTheta's Results API, and ZeTheta forwards each new result here through a signed
webhook. Results are matched to a game by the game's ZeTheta OAuth client id, and to a
player by their ZeTheta `sub`.
"""

import datetime as dt
import hashlib
import hmac
import logging
import time
from collections import defaultdict
from typing import Iterable

from sqlalchemy.orm import Session

from app.config import settings
from app.models import Game, GameAttempt

log = logging.getLogger(__name__)

SIGNATURE_MAX_AGE = 300  # seconds

DEFAULT_GAMES = [
    ("bug-hunt-60", "Bug Hunt 60", "Debugging and attention to detail",
     "Find and fix as many bugs as you can in 60 seconds."),
    ("spot-the-phish", "Spot the Phish", "Fraud and risk detection",
     "Tell genuine messages from phishing attempts before they cost you."),
    ("two-truths-and-ai", "Two Truths and AI", "Domain expertise, quick thinking",
     "Two statements are true, one was made up by an AI. Spot it."),
    ("prompt-war-games", "Prompt War Games", "Prompting, AI-assisted analysis",
     "Out-prompt the competition to get the best answer from an AI."),
    ("virtual-risk-analyzer", "Virtual Risk Analyzer", "Probability, risk judgement",
     "Size up risky scenarios and make the call."),
    ("zone-in", "Zone In", "Workplace judgement, prioritisation",
     "Juggle a busy workday and prioritise what matters."),
    ("escape-theta", "Escape Theta", "Logical analysis, problem solving",
     "Solve logic puzzles to escape the room."),
    ("portfolio-tetris", "Portfolio Tetris", "Investment judgement, decision making",
     "Fit the right assets into a portfolio under pressure."),
]


# Live game sites. Used only to fill a game's play URL while it is empty, so a URL
# staff set in Admin -> Games always wins.
DEFAULT_PLAY_URLS = {
    "bug-hunt-60": "https://bughunt-60.zetheta.me",
    "spot-the-phish": "https://spot-the-phish.zetheta.me",
    "prompt-war-games": "https://pwg.zetheta.me",
    "escape-theta": "https://escaperoom.zetheta.me",
    "portfolio-tetris": "https://portfolio-tetris.zetheta.me",
}

# Each game's guest entry, for "Play without saving to Zeckathon". Prompt War Games and
# Portfolio Tetris have no guest mode (they need a ZeTheta / school sign-in), so none.
DEFAULT_GUEST_URLS = {
    "bug-hunt-60": "https://bughunt-60.zetheta.me",            # plays without signing in
    "spot-the-phish": "https://spot-the-phish.zetheta.me/auth/login",  # "Continue as Guest"
    "escape-theta": "https://escaperoom.zetheta.me",           # opens on the Guest tab
}


def seed_games(db: Session) -> None:
    """Insert missing catalogue games and fill empty play / guest URLs. Never overwrites staff edits."""
    existing = {g.slug: g for g in db.query(Game).all()}
    changed = False
    for order, (slug, name, skills, description) in enumerate(DEFAULT_GAMES):
        game = existing.get(slug)
        if game is None:
            game = Game(slug=slug, name=name, skills=skills, description=description, sort_order=order)
            db.add(game)
            changed = True
        if not game.play_url and DEFAULT_PLAY_URLS.get(slug):
            game.play_url = DEFAULT_PLAY_URLS[slug]
            changed = True
        if not game.guest_url and DEFAULT_GUEST_URLS.get(slug):
            game.guest_url = DEFAULT_GUEST_URLS[slug]
            changed = True
    if changed:
        db.commit()


def webhook_enabled() -> bool:
    return bool(settings.zetheta_results_webhook_secret)


def verify_signature(raw_body: bytes, timestamp: str | None, signature: str | None, now: float | None = None) -> bool:
    """X-Zetheta-Signature: sha256=hex(HMAC_SHA256(secret, f"{timestamp}.{body}"))."""
    if not timestamp or not signature or not signature.startswith("sha256="):
        return False
    try:
        ts = int(timestamp)
    except ValueError:
        return False
    if abs((now or time.time()) - ts) > SIGNATURE_MAX_AGE:
        return False
    given = signature[len("sha256="):].strip().lower()
    message = timestamp.encode() + b"." + raw_body
    for secret in (settings.zetheta_results_webhook_secret, settings.zetheta_results_webhook_secret_previous):
        if secret:
            expected = hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()
            if hmac.compare_digest(expected, given):
                return True
    return False


def parse_time(value: str | None) -> dt.datetime:
    """ISO 8601 (any offset) -> naive UTC, like every other timestamp we store."""
    if not value:
        return dt.datetime.utcnow()
    parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo:
        parsed = parsed.astimezone(dt.timezone.utc).replace(tzinfo=None)
    return parsed


def games_by_client(db: Session) -> dict[str, Game]:
    return {g.zetheta_client_id: g for g in db.query(Game).filter(Game.zetheta_client_id.isnot(None)).all()}


def attempts_for(db: Session, subs: Iterable[str]) -> list[GameAttempt]:
    subs = [s for s in subs if s]
    if not subs:
        return []
    return (
        db.query(GameAttempt)
        .filter(GameAttempt.zetheta_sub.in_(subs))
        .order_by(GameAttempt.occurred_at.desc())
        .all()
    )


def best_by_game(
    attempts: Iterable[GameAttempt],
    client_map: dict[str, Game],
    *,
    window_start: dt.datetime | None = None,
    window_end: dt.datetime | None = None,
) -> dict[tuple[str, str], GameAttempt]:
    """Best counting attempt per (sub, game slug). Best = highest percent; ties go to the earlier attempt."""
    return pick_by_game(attempts, client_map, window_start=window_start, window_end=window_end, rule="best")


def pick_by_game(
    attempts: Iterable[GameAttempt],
    client_map: dict[str, Game],
    *,
    window_start: dt.datetime | None = None,
    window_end: dt.datetime | None = None,
    rule: str = "best",
) -> dict[tuple[str, str], GameAttempt]:
    """The counting attempt per (sub, game slug) inside the window.

    rule "best": the highest percent (ties go to the earlier attempt).
    rule "first": the earliest counting attempt, so replaying cannot improve the score.
    """
    best: dict[tuple[str, str], GameAttempt] = {}
    for a in attempts:
        game = client_map.get(a.client_id)
        if not game or not a.counts:
            continue
        if window_start and a.occurred_at < window_start:
            continue
        if window_end and a.occurred_at > window_end:
            continue
        key = (a.zetheta_sub, game.slug)
        cur = best.get(key)
        if cur is None:
            best[key] = a
        elif rule == "first":
            if a.occurred_at < cur.occurred_at:
                best[key] = a
        elif a.percent > cur.percent or (a.percent == cur.percent and a.occurred_at < cur.occurred_at):
            best[key] = a
    return best


def team_scores(
    db: Session,
    teams,
    slugs: list[str],
    *,
    window_start: dt.datetime | None = None,
    window_end: dt.datetime | None = None,
    rule: str = "best",
) -> list[dict]:
    """Game scores for teams, as percents (0-100).

    A member's score is the mean, over the counted games, of their counting attempt's
    percent (a game they have not played counts as 0). A team's score is the mean of its
    members' scores, so every member's play matters. Teams are returned best first.
    """
    subs = [m.user.zetheta_sub for t in teams for m in t.members if m.user and m.user.zetheta_sub]
    picked = pick_by_game(attempts_for(db, subs), games_by_client(db),
                          window_start=window_start, window_end=window_end, rule=rule)
    out = []
    for t in teams:
        members = []
        for m in t.members:
            u = m.user
            if not u:
                continue
            per = {s: (picked[(u.zetheta_sub, s)].percent if u.zetheta_sub and (u.zetheta_sub, s) in picked else None)
                   for s in slugs}
            score = round(sum(v or 0 for v in per.values()) / len(slugs), 2) if slugs else 0.0
            counted = [picked[(u.zetheta_sub, s)] for s in slugs if u.zetheta_sub and (u.zetheta_sub, s) in picked]
            members.append({"user_id": u.id, "username": u.username, "zetheta_linked": bool(u.zetheta_sub),
                            "best_percent": per, "score": score, "played": bool(counted),
                            "finished_at": max((a.occurred_at for a in counted), default=None)})
        team_score = round(sum(m["score"] for m in members) / len(members), 2) if members else 0.0
        done = [m["finished_at"] for m in members if m["finished_at"]]
        out.append({"team_id": t.id, "team_name": t.name, "score": team_score, "members": members,
                    "members_played": sum(1 for m in members if m["played"]),
                    # When the team's last counted attempt happened: equal scores rank the earlier team higher.
                    "finished_at": max(done) if done else None})
    far = dt.datetime.max
    out.sort(key=lambda x: (-x["score"], x["finished_at"] or far, x["team_name"].lower()))
    return out


def attempt_counts(attempts: Iterable[GameAttempt], client_map: dict[str, Game]) -> dict[tuple[str, str], int]:
    counts: dict[tuple[str, str], int] = defaultdict(int)
    for a in attempts:
        game = client_map.get(a.client_id)
        if game and not a.voided:
            counts[(a.zetheta_sub, game.slug)] += 1
    return counts
