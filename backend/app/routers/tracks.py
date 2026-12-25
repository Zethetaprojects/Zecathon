"""Tracks of a hackathon, and each team's track (docs/tracks.md).

GET    /api/hackathons/{id}/tracks                 anyone: the tracks (team counts for organisers)
POST   /api/hackathons/{id}/tracks                 organiser: add a track
PUT    /api/hackathons/{id}/tracks/{track_id}      organiser: edit a track
DELETE /api/hackathons/{id}/tracks/{track_id}      organiser: remove a track nobody uses
PUT    /api/hackathons/{id}/track-settings         organiser: the deadline for picking
GET    /api/hackathons/{id}/my-track               participant: their team's track and whether it can change
PUT    /api/teams/{team_id}/track                  team member (until locked) or organiser: set the track
"""
import logging
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import get_current_active_user, optional_user, require_permission
from app.database import get_db
from app.models import Hackathon, HackathonRound, JudgeAssignment, ProblemStatement, Team, Track, User
from app.routers.common import can_manage_hackathon, can_see_hackathon
from app.schemas import TeamTrackIn, TrackIn, TrackOut, TrackSettingsIn
from app.services.tracks import lock_reason, user_team

router = APIRouter()
team_router = APIRouter()
log = logging.getLogger(__name__)

MAX_TRACKS = 20


def _hackathon(db: Session, hackathon_id: int) -> Hackathon:
    hackathon = db.get(Hackathon, hackathon_id)
    if not hackathon:
        raise HTTPException(status_code=404, detail="Hackathon not found")
    return hackathon


def _managed(db: Session, hackathon_id: int, user: User) -> Hackathon:
    hackathon = _hackathon(db, hackathon_id)
    if not can_manage_hackathon(user, hackathon):
        raise HTTPException(status_code=403, detail="Only the hackathon organiser or an admin can change its tracks")
    return hackathon


def _track(db: Session, hackathon_id: int, track_id: int) -> Track:
    track = db.query(Track).filter(Track.id == track_id, Track.hackathon_id == hackathon_id).first()
    if not track:
        raise HTTPException(status_code=404, detail="Track not found")
    return track


def _counts(db: Session, hackathon_id: int) -> dict:
    return dict(db.query(Team.track_id, func.count(Team.id)).filter(Team.hackathon_id == hackathon_id,
                                                                      Team.track_id.isnot(None)).group_by(Team.track_id))


def _out(track: Track, counts: dict | None) -> TrackOut:
    out = TrackOut.model_validate(track)
    if counts is not None:
        out.team_count = counts.get(track.id, 0)
    return out


@router.get("/{hackathon_id}/tracks", response_model=List[TrackOut])
def list_tracks(hackathon_id: int, db: Session = Depends(get_db), viewer: Optional[User] = Depends(optional_user)):
    hackathon = _hackathon(db, hackathon_id)
    if not can_see_hackathon(viewer, hackathon):
        raise HTTPException(status_code=404, detail="Hackathon not found")
    counts = _counts(db, hackathon.id)
    return [_out(t, counts) for t in hackathon.tracks]


@router.post("/{hackathon_id}/tracks", response_model=TrackOut, status_code=status.HTTP_201_CREATED)
def add_track(hackathon_id: int, payload: TrackIn, db: Session = Depends(get_db),
              user: User = Depends(require_permission("edit_hackathon"))):
    hackathon = _managed(db, hackathon_id, user)
    if len(hackathon.tracks) >= MAX_TRACKS:
        raise HTTPException(status_code=400, detail=f"A hackathon can have at most {MAX_TRACKS} tracks")
    if any(t.name.lower() == payload.name.lower() for t in hackathon.tracks):
        raise HTTPException(status_code=400, detail="There is already a track with that name")
    order = payload.sort_order if payload.sort_order is not None else max([t.sort_order for t in hackathon.tracks], default=0) + 1
    track = Track(hackathon_id=hackathon.id, name=payload.name, label=payload.label,
                  description=payload.description, sort_order=order, areas=payload.areas,
                  judging_at=payload.judging_at, meet_url=payload.meet_url)
    db.add(track)
    db.commit()
    db.refresh(track)
    log.info("Track %s (%s) added to hackathon %s by user %s", track.id, track.name, hackathon.id, user.id)
    return _out(track, {})


@router.put("/{hackathon_id}/tracks/{track_id}", response_model=TrackOut)
def edit_track(hackathon_id: int, track_id: int, payload: TrackIn, db: Session = Depends(get_db),
               user: User = Depends(require_permission("edit_hackathon"))):
    hackathon = _managed(db, hackathon_id, user)
    track = _track(db, hackathon.id, track_id)
    if any(t.id != track.id and t.name.lower() == payload.name.lower() for t in hackathon.tracks):
        raise HTTPException(status_code=400, detail="There is already a track with that name")
    track.name, track.label, track.description = payload.name, payload.label, payload.description
    for field in ("areas", "judging_at", "meet_url"):
        if field in payload.model_fields_set:
            setattr(track, field, getattr(payload, field))
    if payload.sort_order is not None:
        track.sort_order = payload.sort_order
    db.commit()
    db.refresh(track)
    return _out(track, _counts(db, hackathon.id))


@router.delete("/{hackathon_id}/tracks/{track_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_track(hackathon_id: int, track_id: int, db: Session = Depends(get_db),
                 user: User = Depends(require_permission("edit_hackathon"))):
    hackathon = _managed(db, hackathon_id, user)
    track = _track(db, hackathon.id, track_id)
    if db.query(Team.id).filter(Team.track_id == track.id).first():
        raise HTTPException(status_code=400, detail="Teams are in this track. Move them to another track first.")
    if db.query(ProblemStatement.id).filter(ProblemStatement.track_id == track.id).first():
        raise HTTPException(status_code=400, detail="Problem statements belong to this track. Move or remove them first.")
    for row in db.query(HackathonRound).filter(HackathonRound.hackathon_id == hackathon.id):
        ids = [i for i in (row.track_ids or []) if int(i) != track.id]
        games = {k: v for k, v in (row.track_games or {}).items() if str(k) != str(track.id)}
        if ids != (row.track_ids or []) or games != (row.track_games or {}):
            if row.track_ids and not ids:
                raise HTTPException(status_code=400, detail=f"{row.name or f'Round {row.number}'} is only for this track. Change that round first.")
            row.track_ids, row.track_games = ids or None, games or None
    db.query(JudgeAssignment).filter(JudgeAssignment.track_id == track.id).delete(synchronize_session=False)
    db.delete(track)
    db.commit()
    log.info("Track %s removed from hackathon %s by user %s", track_id, hackathon.id, user.id)


@router.put("/{hackathon_id}/track-settings")
def track_settings(hackathon_id: int, payload: TrackSettingsIn, db: Session = Depends(get_db),
                   user: User = Depends(require_permission("edit_hackathon"))):
    hackathon = _managed(db, hackathon_id, user)
    if "track_deadline" in payload.model_fields_set or not payload.model_fields_set:
        hackathon.track_deadline = payload.track_deadline
    for field in ("judging_at", "judging_meet_url"):
        if field in payload.model_fields_set:
            setattr(hackathon, field, getattr(payload, field))
    db.commit()
    return {"track_deadline": hackathon.track_deadline.isoformat() + "Z" if hackathon.track_deadline else None}


@router.get("/{hackathon_id}/my-track")
def my_track(hackathon_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    hackathon = _hackathon(db, hackathon_id)
    team = user_team(db, hackathon.id, user.id)
    if not team:
        return {"team_id": None, "track_id": None, "can_change": False, "locked_reason": "Join a team first"}
    reason = lock_reason(db, team)
    return {"team_id": team.id, "track_id": team.track_id, "can_change": reason is None, "locked_reason": reason,
            "track_deadline": hackathon.track_deadline.isoformat() + "Z" if hackathon.track_deadline else None}


@team_router.put("/{team_id}/track")
def set_team_track(team_id: int, payload: TeamTrackIn, db: Session = Depends(get_db),
                   user: User = Depends(get_current_active_user)):
    team = db.get(Team, team_id)
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")
    hackathon = team.hackathon
    manager = can_manage_hackathon(user, hackathon)
    member = any(m.user_id == user.id for m in team.members)
    if not (manager or member):
        raise HTTPException(status_code=403, detail="Only the team's members or the hackathon's organisers can pick its track")
    if payload.track_id is not None:
        _track(db, hackathon.id, payload.track_id)
    elif not manager:
        raise HTTPException(status_code=400, detail="Pick a track")
    if payload.track_id == team.track_id:
        return {"team_id": team.id, "track_id": team.track_id}
    if not manager:
        reason = lock_reason(db, team)
        if reason:
            raise HTTPException(status_code=409, detail=f"{reason}, so your track can't change now. Ask the organisers if you need to.")
    old = team.track_id
    team.track_id = payload.track_id
    db.commit()
    log.info("Team %s track %s -> %s by user %s%s", team.id, old, team.track_id, user.id, " (organiser)" if manager else "")
    return {"team_id": team.id, "track_id": team.track_id}
