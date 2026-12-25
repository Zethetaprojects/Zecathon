"""Assessment games: catalogue, webhook signature checks and best-attempt scoring.

Games live on their own sites. Players sign in there with ZeTheta, games post results to
ZeTheta's Results API, and ZeTheta forwards each new result here through a signed
webhook. Results are matched to a game by the game's ZeTheta OAuth client id, and to a
player by their ZeTheta `sub`.
"""

import datetime as dt
import re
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
    "bug-hunt-60": "https://bughunt-60.zetheta.online",
    "spot-the-phish": "https://spot-the-phish.zetheta.online",
    "prompt-war-games": "https://pwg.zetheta.online",
    "escape-theta": "https://escaperoom.zetheta.online",
    "portfolio-tetris": "https://portfolio-tetris.zetheta.online",
}

# Each game's guest entry, for "Play without saving to Zeckathon". Prompt War Games and
# Portfolio Tetris have no guest mode (they need a ZeTheta / school sign-in), so none.
DEFAULT_GUEST_URLS = {
    "bug-hunt-60": "https://bughunt-60.zetheta.online",            # plays without signing in
    "spot-the-phish": "https://spot-the-phish.zetheta.online/auth/login",  # "Continue as Guest"
    "escape-theta": "https://escaperoom.zetheta.online",           # opens on the Guest tab
}


# Round settings a game's events API accepts (see Game.event_options), as the game's team gave them.
DEFAULT_EVENT_OPTIONS = {
    # Prompt Wars, 24 Dec 2026: one prompt round per attempt; time per match 60-600 s, default 300.
    # It rejects unknown fields (422), so maxAttemptsPerPlayer must not be sent.
    "prompt-war-games": [{"key": "timeLimitSeconds", "label": "Time per match (seconds)", "min": 60, "max": 600, "default": 300}],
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
        if game.event_options is None and DEFAULT_EVENT_OPTIONS.get(slug):
            game.event_options = DEFAULT_EVENT_OPTIONS[slug]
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


def facet_label(key: str) -> str:
    """fluidReasoning / p2_accuracy -> "Fluid reasoning" / "P2 accuracy"."""
    words = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", key).replace("_", " ").replace("-", " ").split()
    text = " ".join(words).lower()
    return text[:1].upper() + text[1:]


def scoring_info(game: Game) -> dict:
    """How a game's result becomes a percent on Zeckathon, for players to read."""
    facets = game.score_facets or []
    return {
        "method": "facets" if facets else "score",
        "facets": [{"key": f, "label": facet_label(f)} for f in facets],
        "note": game.scoring_note or None,
    }


def launch_client_id(game: Game) -> str:
    """client_id stored on results a game reports straight to Zeckathon (hackathon play)."""
    return f"zeckathon:{game.slug}"


def player_ids(user) -> list[str]:
    """Every id a player's results are stored under: their ZeTheta sub, and "zk:<id>" for
    results games report straight to Zeckathon."""
    return [i for i in (getattr(user, "zetheta_sub", None), f"zk:{user.id}") if i]


def games_by_client(db: Session) -> dict[str, Game]:
    games = db.query(Game).all()
    out = {launch_client_id(g): g for g in games}
    out.update({g.zetheta_client_id: g for g in games if g.zetheta_client_id})
    return out


def better(a: GameAttempt, b: GameAttempt | None, rule: str = "best") -> bool:
    """Whether attempt a should count instead of b."""
    if b is None:
        return True
    if rule == "first":
        return a.occurred_at < b.occurred_at
    return a.percent > b.percent or (a.percent == b.percent and a.occurred_at < b.occurred_at)


def for_player(picked: dict, ids: list[str], slug: str, rule: str = "best") -> GameAttempt | None:
    """The counting attempt for one player and game across all their ids."""
    chosen = None
    for i in ids:
        a = picked.get((i, slug))
        if a is not None and better(a, chosen, rule):
            chosen = a
    return chosen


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
    include=None,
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
        if include is not None and not include(a):
            continue
        key = (a.zetheta_sub, game.slug)
        if better(a, best.get(key), rule):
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
    include=None,
    slugs_for=None,
) -> list[dict]:
    """Game scores for teams, as percents (0-100).

    A member's score is the mean, over the counted games, of their counting attempt's
    percent (a game they have not played counts as 0). A team's score is the mean of its
    members' scores, so every member's play matters. Teams are returned best first.

    slugs_for(team) -> (slugs, slots) gives a team its own games (tracks) and how many games
    its score is averaged over; by default every team plays `slugs`.
    """
    subs = [i for t in teams for m in t.members if m.user for i in player_ids(m.user)]
    picked = pick_by_game(attempts_for(db, subs), games_by_client(db),
                          window_start=window_start, window_end=window_end, rule=rule, include=include)
    out = []
    for t in teams:
        own, slots = slugs_for(t) if slugs_for else (slugs, len(slugs))
        members = []
        for m in t.members:
            u = m.user
            if not u:
                continue
            ids = player_ids(u)
            chosen = {s: for_player(picked, ids, s, rule) for s in own}
            per = {s: (a.percent if a else None) for s, a in chosen.items()}
            score = round(sum(v or 0 for v in per.values()) / slots, 2) if slots else 0.0
            counted = [a for a in chosen.values() if a]
            members.append({"user_id": u.id, "username": u.username, "zetheta_linked": bool(u.zetheta_sub),
                            "best_percent": per, "score": score, "played": bool(counted),
                            "finished_at": max((a.occurred_at for a in counted), default=None)})
        team_score = round(sum(m["score"] for m in members) / len(members), 2) if members else 0.0
        done = [m["finished_at"] for m in members if m["finished_at"]]
        out.append({"team_id": t.id, "team_name": t.name, "track_id": getattr(t, "track_id", None),
                    "score": team_score, "members": members,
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
