"""Fill an EMPTY local database with a contest the size of a big Zeckathon, for load tests.

Never point this at production. Usage (from backend/):
    DATABASE_URL=postgresql+psycopg2://...local... SECRET_KEY=<32+ chars> \\
    PYTHONPATH=. python ../loadtest/seed.py 3000 tokens.json
Writes a login token (6 h) and team id for every participant to tokens.json for journey.js.
"""
import datetime as dt
import json
import random
import sys

from app.auth import create_access_token, get_password_hash
from app.database import Base, SessionLocal, engine
from app.main import _seed_games
from app.models import (Hackathon, HackathonRound, ParticipantProfile, ProblemStatement, Team, TeamMember, Track, User,
                        UserRole)

n = int(sys.argv[1]) if len(sys.argv) > 1 else 3000
out = sys.argv[2] if len(sys.argv) > 2 else "tokens.json"
Base.metadata.create_all(bind=engine)
_seed_games()
db = SessionLocal()
assert db.query(User).count() == 0, "this is for an empty local database"
random.seed(1)
now = dt.datetime.utcnow().replace(microsecond=0)
admin = User(username="admin", email="admin@load.invalid", hashed_password=get_password_hash("secret123"), role=UserRole.superadmin)
db.add(admin); db.flush()
# A live contest like Zeckathon: started an hour ago, 6 tracks, games / statements / interview rounds.
h = Hackathon(name="Load test contest", partner_name="Zetheta", partner_slug="zetheta", partner_number=1,
              start_date=now - dt.timedelta(hours=1), end_date=now + dt.timedelta(days=2), submission_deadline=now + dt.timedelta(days=3),
              max_team_members=3, prize_pool="₹30 Lakhs", prizes=["₹2.5L", "₹1.5L", "₹1L"], created_by=admin.id)
db.add(h); db.flush()
games = ["zone-in", "two-truths-and-ai", "spot-the-phish", "bug-hunt-60", "portfolio-tetris", "escape-theta"]
tracks = []
for i, name in enumerate(["HR-Thon", "Invest-Thon", "Bank-a-Thon", "HealthTech", "Fin-IdeaThon", "Marketing Strategy IdeaThon"]):
    t = Track(hackathon_id=h.id, name=name, label="Ideathon" if "Idea" in name else "Tech", sort_order=i + 1); db.add(t); db.flush(); tracks.append(t)
    db.add(ProblemStatement(hackathon_id=h.id, title=f"{name} problem", description="Build something useful. " * 40, track_id=t.id, round_number=2))
db.add(HackathonRound(hackathon_id=h.id, number=1, name="Games", kind="game", published=True, game_slugs=["prompt-war-games", "virtual-risk-analyzer"],
                      track_games={str(t.id): [g] for t, g in zip(tracks, games)}))
db.add(HackathonRound(hackathon_id=h.id, number=2, name="Problem statements", kind="submission", published=False, open_to="everyone"))
db.add(HackathonRound(hackathon_id=h.id, number=3, name="AI interview", kind="interview", published=False, open_to="everyone"))
hp = get_password_hash("secret123")
users = [User(username=f"p{i:05d}", email=f"p{i:05d}@load.invalid", hashed_password=hp, role=UserRole.participant,
              display_name=f"Participant {i}", accepted_terms_at=now) for i in range(n)]
db.add_all(users); db.flush()
db.add_all([ParticipantProfile(user_id=u.id, full_name=u.display_name, mobile="9876543210", college="College", course="B.Tech / B.E.",
                               grad_year=2027, city="Mumbai", interests=["Data & AI"], skills=["Python"], setup_done_at=now) for u in users])
teams = [Team(hackathon_id=h.id, name=f"Team {k}", join_code=f"LD{k:05d}", track_id=random.choice(tracks).id) for k in range((n + 2) // 3)]
db.add_all(teams); db.flush()
db.add_all([TeamMember(team_id=teams[i // 3].id, user_id=u.id, role="leader" if i % 3 == 0 else "member") for i, u in enumerate(users)])
db.commit()
json.dump({"hackathon": h.id, "bots": [{"t": create_access_token({"sub": u.username}, dt.timedelta(hours=6)), "team": teams[i // 3].id}
                                       for i, u in enumerate(users)]}, open(out, "w"))
print(f"contest {h.id}: {n} participants in {len(teams)} teams; tokens in {out}")
