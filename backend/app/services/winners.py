"""Picking each track's winners from the final leaderboard, with a contest's winner rules.

Rules live on the hackathon (``winner_rules``) and are only for organisers; participants
never see them. Two rules exist:

- ``one_per_college_tracks``: across these tracks, a college has at most one winning team.
  A team counts for every college its members study at. When two tracks' candidates share
  a college, the better place wins, then the higher score.
- ``pedigree_tracks``: in these tracks, teams with a member from a pedigree institute
  (IITs, IIMs, NITs, ...) are placed ahead of the others; within each group the
  leaderboard order stays.

Teams whose members have no college on their profile can't be checked; they are flagged.
The result is a suggestion for the organisers, who confirm the winners themselves.
"""
from __future__ import annotations

import re
from typing import Optional

from sqlalchemy.orm import Session

from app.models import Hackathon, HackathonRound, ParticipantProfile, Team, TeamMember

# Pedigree institutes: matched against the normalised college name (lower case, words only).
PEDIGREE_PATTERNS = [
    r"\biit\b", r"\bindian institute of technology\b",
    r"\biim\b", r"\bindian institute of management\b",
    r"\bnit\b", r"\bnational institute of technology\b",
    r"\biiit\b", r"\bindian institute of information technology\b",
    r"\biisc\b", r"\bindian institute of science\b",
    r"\biiser\b", r"\bindian institute of science education and research\b",
    r"\bbits\b", r"\bbirla institute of technology and science\b",
    r"\baiims\b", r"\ball india institute of medical sciences\b",
    r"\bisi\b", r"\bindian statistical institute\b",
    r"\biift\b", r"\bindian institute of foreign trade\b",
    r"\bxlri\b", r"\bfaculty of management studies\b", r"\bfms delhi\b",
    r"\bdelhi technological university\b", r"\bdtu\b", r"\bnsut\b", r"\bnetaji subhas university of technology\b",
    r"\bjadavpur university\b", r"\bnlu\b", r"\bnational law (school|university)\b",
    r"\bspjimr\b", r"\bmdi gurgaon\b", r"\bmanagement development institute\b",
]
_PEDIGREE = re.compile("|".join(PEDIGREE_PATTERNS))
_DROP = {"the", "of", "and", "college", "institute", "university", "engineering", "technology"}


def normalise(college: Optional[str]) -> str:
    """A college name in a form that matches its common spellings ("Siddaganga Institute of
    Technology, Tumakuru" and "siddaganga institute of technology" give the same key)."""
    if not college:
        return ""
    name = college.split(",")[0].lower().replace("&", " and ").replace(".", "")
    name = re.sub(r"[^a-z0-9 ]+", " ", name)
    return re.sub(r"\s+", " ", name).strip()


def college_key(college: Optional[str]) -> str:
    """What two colleges must share to count as the same: the name without filler words."""
    words = [w for w in normalise(college).split() if w not in _DROP]
    return " ".join(words) or normalise(college)


def is_pedigree(college: Optional[str]) -> bool:
    return bool(college) and bool(_PEDIGREE.search(normalise(college)))


def _final_round(db: Session, h: Hackathon) -> int:
    rows = db.query(HackathonRound).filter(HackathonRound.hackathon_id == h.id).all()
    numbers = [r.number for r in rows if (r.kind or "submission") == "submission"]
    return max(numbers, default=1)


def _colleges(db: Session, team_ids: list[int]) -> dict[int, list[str]]:
    members = db.query(TeamMember.team_id, TeamMember.user_id).filter(TeamMember.team_id.in_(team_ids or [0])).all()
    profiles = dict(
        db.query(ParticipantProfile.user_id, ParticipantProfile.college)
        .filter(ParticipantProfile.user_id.in_([u for _, u in members] or [0]))
    )
    out: dict[int, list[str]] = {t: [] for t in team_ids}
    for team_id, user_id in members:
        out[team_id].append((profiles.get(user_id) or "").strip())
    return out


def pick_winners(db: Session, h: Hackathon, round_number: Optional[int] = None) -> dict:
    """Each track's suggested winners on the final submission round, with the rules applied."""
    from app.routers.leaderboard import _build_leaderboard

    rules = h.winner_rules or {}
    places = int(rules.get("places") or len(h.prizes or []) or 3)
    college_tracks = set(rules.get("one_per_college_tracks") or [])
    pedigree_tracks = set(rules.get("pedigree_tracks") or [])
    round_number = round_number or _final_round(db, h)

    # One entry per team: its best submission in the round.
    best: dict[int, object] = {}
    for e in _build_leaderboard(db, h.id, round_number):
        if e.track_id is not None and (e.team_id not in best or e.total_score > best[e.team_id].total_score):
            best[e.team_id] = e
    colleges = _colleges(db, list(best))

    tracks = sorted(h.tracks, key=lambda t: (t.sort_order, t.id))
    ranked: dict[int, list[dict]] = {}
    for t in tracks:
        entries = sorted((e for e in best.values() if e.track_id == t.id), key=lambda e: e.total_score, reverse=True)
        rows = []
        for rank, e in enumerate(entries, start=1):
            names = colleges.get(e.team_id, [])
            known = [c for c in names if c]
            rows.append({
                "team_id": e.team_id, "team_name": e.team_name, "rank": rank,
                "score": e.total_score, "percentage": e.percentage,
                "colleges": sorted(set(known), key=str.lower),
                "keys": {college_key(c) for c in known},
                "missing_college": len(known) < len(names) or not names,
                "pedigree": any(is_pedigree(c) for c in known),
            })
        if t.id in pedigree_tracks:
            rows.sort(key=lambda r: (not r["pedigree"], r["rank"]))
        ranked[t.id] = rows

    winners: dict[int, list[dict]] = {t.id: [] for t in tracks}
    skipped: dict[int, list[dict]] = {t.id: [] for t in tracks}
    cursor = {t.id: 0 for t in tracks}
    used: dict[str, str] = {}  # college key -> "Team X, 1st in HR-Thon"
    names = {t.id: t.name for t in tracks}
    ordinal = lambda n: {1: "1st", 2: "2nd", 3: "3rd"}.get(n, f"{n}th")

    # Place by place, so a 1st place always beats a 2nd place to a shared college.
    for place in range(1, places + 1):
        free = [t.id for t in tracks if t.id not in college_tracks]
        for tid in free:
            rows = ranked[tid]
            if cursor[tid] < len(rows):
                winners[tid].append({**rows[cursor[tid]], "place": place})
                cursor[tid] += 1
        # Tracks under the college rule: the strongest candidate claims its colleges first.
        waiting = [t.id for t in tracks if t.id in college_tracks]
        while waiting:
            candidates = []
            for tid in waiting:
                rows = ranked[tid]
                while cursor[tid] < len(rows) and rows[cursor[tid]]["keys"] & used.keys():
                    r = rows[cursor[tid]]
                    clash = next(k for k in r["keys"] if k in used)
                    skipped[tid].append({**r, "reason": f"Same college as {used[clash]}"})
                    cursor[tid] += 1
                if cursor[tid] < len(rows):
                    candidates.append((rows[cursor[tid]]["percentage"], tid))
            if not candidates:
                break
            _, tid = max(candidates)
            r = ranked[tid][cursor[tid]]
            cursor[tid] += 1
            winners[tid].append({**r, "place": place})
            for k in r["keys"]:
                used[k] = f"{r['team_name']} ({ordinal(place)} in {names[tid]})"
            waiting.remove(tid)
            # Candidates that now clash are skipped on the next pass of the loop.

    def clean(r: dict) -> dict:
        return {k: v for k, v in r.items() if k != "keys"}

    out = []
    for t in tracks:
        rows = ranked[t.id]
        jumped = []
        if t.id in pedigree_tracks:
            by_rank = sorted(rows, key=lambda r: r["rank"])
            for w in winners[t.id]:
                ahead = [r for r in by_rank if r["rank"] < w["rank"] and not r["pedigree"]
                         and r["team_id"] not in {x["team_id"] for x in winners[t.id]}]
                jumped += [{**clean(r), "reason": "Not from a pedigree institute"} for r in ahead
                           if r["team_id"] not in {j["team_id"] for j in jumped}]
        out.append({
            "track_id": t.id, "track_name": t.name,
            "rules": [x for x, on in (("one_per_college", t.id in college_tracks), ("pedigree_first", t.id in pedigree_tracks)) if on],
            "winners": [clean(w) for w in winners[t.id]],
            "skipped": [clean(s) for s in skipped[t.id]] + jumped,
            "teams_ranked": len(rows),
            "missing_college": sum(1 for r in rows if r["missing_college"]),
        })
    return {"round_number": round_number, "places": places, "rules": rules, "tracks": out}
