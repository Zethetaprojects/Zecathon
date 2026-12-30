"""Games stay off until the event starts (15 January 2027, India time), except for testers.

Before then nobody else sees a way to play: the games list carries no play links, the profile
hides its games section, and launching a game from a contest round is refused. Staff (admins,
superadmins), the test accounts below (plus GAMES_TESTERS) and anyone playing inside a test
contest (GAMES_TEST_HACKATHONS) can still play. Games open by themselves at GAMES_OPEN_AT.
"""
from __future__ import annotations

import datetime as dt
from typing import Optional

from app.config import settings
from app.models import User, UserRole

# The demo contest's testers (zkdemo1-7) and the game-integration tester.
DEFAULT_TESTERS = {f"zkdemo{i}" for i in range(1, 8)} | {"escape_theta_tester"}


def opens_at() -> dt.datetime:
    """When games open for everyone, as naive UTC."""
    at = dt.datetime.fromisoformat(settings.games_open_at)
    if at.tzinfo:
        at = at.astimezone(dt.timezone.utc).replace(tzinfo=None)
    return at


def open_for_all(now: Optional[dt.datetime] = None) -> bool:
    return (now or dt.datetime.utcnow()) >= opens_at()


def _testers() -> set:
    extra = {t.strip().lower() for t in (settings.games_testers or "").split(",") if t.strip()}
    return {t.lower() for t in DEFAULT_TESTERS} | extra


def test_hackathons() -> set:
    return {int(x) for x in (settings.games_test_hackathons or "").split(",") if x.strip().isdigit()}


def may_play(user: Optional[User], hackathon_id: Optional[int] = None, now: Optional[dt.datetime] = None) -> bool:
    if open_for_all(now):
        return True
    if hackathon_id is not None and hackathon_id in test_hackathons():
        return True
    if user is None:
        return False
    if user.role in (UserRole.admin, UserRole.superadmin):
        return True
    names = _testers()
    return (user.username or "").lower() in names or (user.email or "").lower() in names or str(user.id) in names
