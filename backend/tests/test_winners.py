"""Winner rules: one winning team per college across some tracks, pedigree institutes first in others."""
import itertools

import pytest

from app.models import Hackathon, ParticipantProfile, Team, TeamMember, Track, User
from app.routers import leaderboard
from app.schemas import LeaderboardEntry
from app.services import winners

_ids = itertools.count(1)


@pytest.fixture
def contest(db, monkeypatch):
    owner = User(username=f"wo{next(_ids)}", email=f"wo{next(_ids)}@example.com", hashed_password="x")
    db.add(owner)
    db.flush()
    h = Hackathon(name="Winners test", description="x", prizes=["1L", "50k", "25k"], created_by=owner.id)
    db.add(h)
    db.flush()
    tracks = {}
    for i, name in enumerate(["HR-Thon", "Invest-Thon", "Bank-a-Thon", "HealthTech", "Fin-IdeaThon"]):
        t = Track(hackathon_id=h.id, name=name, sort_order=i)
        db.add(t)
        db.flush()
        tracks[name] = t
    scores = []

    def team(track: str, name: str, score: int, *colleges):
        t = Team(hackathon_id=h.id, name=name, track_id=tracks[track].id)
        db.add(t)
        db.flush()
        for college in colleges or (None,):
            n = next(_ids)
            u = User(username=f"w{n}", email=f"w{n}@example.com", hashed_password="x")
            db.add(u)
            db.flush()
            db.add(TeamMember(team_id=t.id, user_id=u.id))
            db.add(ParticipantProfile(user_id=u.id, college=college))
        scores.append((t, score))
        return t

    def fake_board(db_, hackathon_id, round_number=None, track=None):
        return [LeaderboardEntry(team_id=t.id, team_name=t.name, total_score=s, percentage=s / 10, verdict="GOOD",
                                 needs_review=False, track_id=t.track_id) for t, s in scores]

    monkeypatch.setattr(leaderboard, "_build_leaderboard", fake_board)
    db.commit()
    return {"h": h, "tracks": tracks, "team": team}


def _result(db, h):
    return {t["track_name"]: t for t in winners.pick_winners(db, h)["tracks"]}


def test_college_names_match_common_spellings():
    assert winners.college_key("Siddaganga Institute of Technology, Tumakuru") == winners.college_key("siddaganga institute of technology")
    assert winners.college_key("R.M.K Engineering College") == winners.college_key("RMK Engineering College")
    assert winners.college_key("IIT Bombay") != winners.college_key("IIT Delhi")
    assert winners.is_pedigree("IIT Bombay") and winners.is_pedigree("National Institute of Technology, Trichy")
    assert winners.is_pedigree("BITS Pilani") and winners.is_pedigree("IIFT KOLKATA")
    assert not winners.is_pedigree("Vidyalankar Institute of Technology")
    assert not winners.is_pedigree("Nitte Meenakshi Institute")  # "nit" only as a word


def test_one_winner_per_college_across_tracks(db, contest):
    team, tracks, h = contest["team"], contest["tracks"], contest["h"]
    team("HR-Thon", "HR A", 900, "Alpha College")
    team("HR-Thon", "HR B", 800, "Alpha College")  # same college as HR A: skipped
    team("HR-Thon", "HR C", 700, "Beta College")
    team("HR-Thon", "HR D", 600, "Gamma College")
    team("Invest-Thon", "Inv A", 950, "Beta College")  # beats HR C to Beta (both 1st/3rd: place 1 first)
    team("Invest-Thon", "Inv B", 850, "Delta College", "Alpha College")  # one member from Alpha: skipped
    team("Invest-Thon", "Inv C", 750, "Epsilon College")
    team("Invest-Thon", "Inv D", 650, "Zeta College")
    team("Fin-IdeaThon", "Idea A", 900, "Alpha College")  # no rule here
    h.winner_rules = {"one_per_college_tracks": [tracks[n].id for n in ("HR-Thon", "Invest-Thon", "Bank-a-Thon")]}
    db.commit()

    r = _result(db, h)
    assert [w["team_name"] for w in r["HR-Thon"]["winners"]] == ["HR A", "HR D"]
    assert {s["team_name"] for s in r["HR-Thon"]["skipped"]} == {"HR B", "HR C"}
    assert "Same college as Inv A" in next(s["reason"] for s in r["HR-Thon"]["skipped"] if s["team_name"] == "HR C")
    assert [w["team_name"] for w in r["Invest-Thon"]["winners"]] == ["Inv A", "Inv C", "Inv D"]
    assert [w["place"] for w in r["Invest-Thon"]["winners"]] == [1, 2, 3]
    assert [w["team_name"] for w in r["Fin-IdeaThon"]["winners"]] == ["Idea A"]

    every = [w for t in r.values() if "one_per_college" in t["rules"] for w in t["winners"]]
    keys = [winners.college_key(c) for w in every for c in w["colleges"]]
    assert len(keys) == len(set(keys))


def test_first_place_beats_later_place_to_a_shared_college(db, contest):
    team, tracks, h = contest["team"], contest["tracks"], contest["h"]
    team("HR-Thon", "HR 1", 990, "Omega College")
    team("HR-Thon", "HR 2", 980, "Shared College")
    team("Bank-a-Thon", "Bank 1", 500, "Shared College")
    h.winner_rules = {"one_per_college_tracks": [tracks["HR-Thon"].id, tracks["Bank-a-Thon"].id]}
    db.commit()
    r = _result(db, h)
    assert [w["team_name"] for w in r["Bank-a-Thon"]["winners"]] == ["Bank 1"]
    assert [w["team_name"] for w in r["HR-Thon"]["winners"]] == ["HR 1"]
    assert r["HR-Thon"]["skipped"][0]["team_name"] == "HR 2"


def test_pedigree_teams_first_in_healthtech(db, contest):
    team, tracks, h = contest["team"], contest["tracks"], contest["h"]
    team("HealthTech", "Plain 1", 950, "Vidyalankar Institute of Technology")
    team("HealthTech", "IIT team", 700, "IIT Madras")
    team("HealthTech", "Plain 2", 650, "Some College")
    team("HealthTech", "Mixed", 600, "Some College", "AIIMS Delhi")
    h.winner_rules = {"pedigree_tracks": [tracks["HealthTech"].id]}
    db.commit()
    r = _result(db, h)["HealthTech"]
    assert [w["team_name"] for w in r["winners"]] == ["IIT team", "Mixed", "Plain 1"]
    assert [w["pedigree"] for w in r["winners"]] == [True, True, False]
    assert {s["team_name"] for s in r["skipped"]} == {"Plain 2"}


def test_missing_college_is_flagged(db, contest):
    team, tracks, h = contest["team"], contest["tracks"], contest["h"]
    team("HR-Thon", "No college", 900)
    team("HR-Thon", "Half", 800, "Alpha College", "")
    h.winner_rules = {"one_per_college_tracks": [tracks["HR-Thon"].id]}
    db.commit()
    r = _result(db, h)["HR-Thon"]
    assert r["missing_college"] == 2
    assert [w["missing_college"] for w in r["winners"]] == [True, True]


def test_rules_endpoints_are_organiser_only(auth_client, participant_client, db):
    hid = auth_client.post("/api/hackathons", json={"name": "Rules", "description": "x"}).json()["id"]
    track = auth_client.post(f"/api/hackathons/{hid}/tracks", json={"name": "HR-Thon"})
    assert track.status_code in (200, 201), track.text
    tid = track.json()["id"]
    r = auth_client.put(f"/api/leaderboard/{hid}/winner-rules", json={"one_per_college_tracks": [tid], "pedigree_tracks": []})
    assert r.status_code == 200 and r.json()["one_per_college_tracks"] == [tid]
    assert auth_client.put(f"/api/leaderboard/{hid}/winner-rules", json={"pedigree_tracks": [999999]}).status_code == 400
    assert auth_client.get(f"/api/leaderboard/{hid}/winners").status_code == 200
    assert participant_client.get(f"/api/leaderboard/{hid}/winners").status_code in (403, 404)
    assert participant_client.get(f"/api/leaderboard/{hid}/winner-rules").status_code in (403, 404)
    # Never in what participants and the public get about the contest.
    assert "winner_rules" not in participant_client.get(f"/api/hackathons/public/{hid}").text
