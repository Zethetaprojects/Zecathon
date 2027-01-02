import datetime as dt
from sqlalchemy import Column, Integer, String, Boolean, Text, DateTime, ForeignKey, Enum, JSON, Float, UniqueConstraint
from sqlalchemy.orm import relationship
import enum

from app.database import Base


class UserRole(str, enum.Enum):
    superadmin = "superadmin"
    admin = "admin"
    organizer = "organizer"
    judge = "judge"
    participant = "participant"
    employer = "employer"


# Granular features that can be toggled per role by a superadmin.
# Global settings management is not a toggle: it is always superadmin-only.
FEATURES = [
    "create_hackathon",
    "edit_hackathon",
    "delete_hackathon",
    "manage_problem_statements",
    "create_team",
    "join_team",
    "manage_team_members",
    "delete_team",
    "submit_project",
    "evaluate_submission",
    "view_reports",
    "view_leaderboard",
    "manage_users",
    "view_admin_panel",
    "view_api_docs",
    "participate",
]


def _default_role_permissions():
    return {
        "superadmin": {f: True for f in FEATURES},
        "admin": {**{f: True for f in FEATURES}, "view_api_docs": False},
        "organizer": {
            "create_hackathon": True,
            "edit_hackathon": True,
            "delete_hackathon": True,
            "manage_problem_statements": True,
            "create_team": True,
            "join_team": True,
            "manage_team_members": True,
            "delete_team": True,
            "submit_project": True,
            "evaluate_submission": True,
            "view_reports": True,
            "view_leaderboard": True,
            "manage_users": False,
            "view_admin_panel": False,
            "view_api_docs": False,
            "participate": True,
        },
        "judge": {
            "create_hackathon": False,
            "edit_hackathon": False,
            "delete_hackathon": False,
            "manage_problem_statements": False,
            "create_team": False,
            "join_team": False,
            "manage_team_members": False,
            "delete_team": False,
            "submit_project": False,
            "evaluate_submission": True,
            "view_reports": True,
            "view_leaderboard": True,
            "manage_users": False,
            "view_admin_panel": False,
            "view_api_docs": False,
            "participate": False,
        },
        "participant": {
            "create_hackathon": False,
            "edit_hackathon": False,
            "delete_hackathon": False,
            "manage_problem_statements": False,
            "create_team": True,
            "join_team": True,
            "manage_team_members": True,
            "delete_team": False,
            "submit_project": True,
            "evaluate_submission": False,
            "view_reports": False,
            "view_leaderboard": True,
            "manage_users": False,
            "view_admin_panel": False,
            "view_api_docs": False,
            "participate": True,
        },
        # Employers can browse public contests and play the assessment games;
        # everything else is off until a superadmin switches it on.
        "employer": {
            **{f: False for f in FEATURES},
            "view_leaderboard": True,
        },
    }


def effective_role_permissions(stored: dict | None) -> dict:
    """Overlay stored toggles on the defaults.

    New features get their default value on databases created before they
    existed, and keys that are no longer features are dropped.
    """
    defaults = _default_role_permissions()
    stored = stored or {}
    result = {}
    for role, role_defaults in defaults.items():
        saved = stored.get(role) or {}
        result[role] = {f: bool(saved.get(f, role_defaults[f])) for f in FEATURES}
    return result


def _default_global_settings():
    return {
        "registration_open": True,
        "role_permissions": _default_role_permissions(),
    }


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String, unique=True, index=True, nullable=False)
    email = Column(String, unique=True, index=True, nullable=False)
    hashed_password = Column(String, nullable=False)
    role = Column(Enum(UserRole), default=UserRole.participant, nullable=False)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=dt.datetime.utcnow)
    # "Sign in with ZeTheta": the account is keyed on (issuer, sub), never on email.
    zetheta_issuer = Column(String, nullable=True)
    zetheta_sub = Column(String, nullable=True, unique=True, index=True)
    # Set when an admin creates the account or resets its password: the person must choose
    # their own password before using the site (the admin knew the temporary one).
    must_change_password = Column(Boolean, nullable=True, default=False)
    display_name = Column(String, nullable=True)
    accepted_terms_at = Column(DateTime, nullable=True)
    # The data consent form (app/services/consent.py): version ticked, when, and the two optional answers.
    consent_version = Column(String, nullable=True)
    consent_at = Column(DateTime, nullable=True)
    consent_marketing = Column(Boolean, nullable=True)
    consent_cookies = Column(Boolean, nullable=True)
    # Employers on ZeTheta may see this participant and their hackathon reports (asked on Zeckathon with
    # ZeTheta's wording; None = not answered yet). Recorded on ZeTheta when linked (synced_at).
    employer_sharing = Column(Boolean, nullable=True)
    employer_sharing_at = Column(DateTime, nullable=True)
    employer_sharing_ip = Column(String, nullable=True)
    employer_sharing_version = Column(String, nullable=True)
    employer_sharing_synced_at = Column(DateTime, nullable=True)
    # Set when an admin merged this (duplicate) account into another: the account is then
    # deactivated. merged_zetheta_sub is the ZeTheta id it had, when the kept account already
    # had its own, so a login with it can say which account to use instead.
    merged_into_id = Column(Integer, nullable=True)
    merged_zetheta_sub = Column(String, nullable=True, index=True)
    # The person's CV: a private file (never under the public /uploads URLs), given only to
    # them, admins, judges and the organisers of contests they take part in.
    cv_path = Column(String, nullable=True)
    cv_filename = Column(String, nullable=True)
    cv_uploaded_at = Column(DateTime, nullable=True)
    # "Log out of all devices": tokens issued before this moment stop working.
    tokens_valid_after = Column(DateTime, nullable=True)
    # The sign-up link (Admin → Sign-up links) that brought this account in, and the UTM tags it carried.
    signup_link_id = Column(Integer, nullable=True)
    signup_utm = Column(JSON, nullable=True)
    # Clicked Unsubscribe in a reminder email (app/services/reminders.py): no more reminders.
    reminders_unsubscribed_at = Column(DateTime, nullable=True)

    @property
    def has_cv(self) -> bool:
        return bool(self.cv_path)

    @property
    def zetheta_linked(self) -> bool:
        return bool(self.zetheta_sub)

    @property
    def has_password(self) -> bool:
        return bool(self.hashed_password) and not self.hashed_password.startswith("!")

    @property
    def consent_needed(self) -> bool:
        from app.services import consent
        return consent.needs_form(self)


class GlobalSettings(Base):
    __tablename__ = "global_settings"

    id = Column(Integer, primary_key=True)
    registration_open = Column(Boolean, default=True, nullable=False)
    role_permissions = Column(JSON, nullable=False, default=_default_role_permissions)


class Hackathon(Base):
    __tablename__ = "hackathons"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    description = Column(Text)
    start_date = Column(DateTime, nullable=True)
    end_date = Column(DateTime, nullable=True)
    rubric = Column(JSON, nullable=True, default=None)  # custom per-hackathon scoring rubric
    duration_hours = Column(Integer, nullable=True)  # hackathon duration from start_date
    banner_path = Column(String, nullable=True)  # uploaded banner image path/URL
    max_participants = Column(Integer, nullable=True)  # overall participant limit
    max_team_members = Column(Integer, nullable=True, default=6)  # max members per team
    # After this moment (UTC) participants can no longer submit. NULL = no deadline.
    submission_deadline = Column(DateTime, nullable=True)
    # Organiser-written rules shown on the hackathon and submit pages.
    submission_guidelines = Column(Text, nullable=True)
    # When true a team may submit to only one problem statement (its chosen track).
    one_statement_per_team = Column(Boolean, nullable=True, default=False)
    # Optional partner (e.g. a college). Partner hackathons are addressed as
    # /hackathons/{partner_slug}/{partner_number}: the n-th hackathon with that partner.
    partner_name = Column(String, nullable=True)
    partner_slug = Column(String, nullable=True, index=True)
    partner_number = Column(Integer, nullable=True)
    partner_logo_path = Column(String, nullable=True)
    partner_website = Column(String, nullable=True)
    # Assessment-game scores can count towards this hackathon (staff toggle, off by default).
    game_scores_enabled = Column(Boolean, nullable=True, default=False)
    game_slugs = Column(JSON, nullable=True)  # which games count; empty/None = none
    game_window_start = Column(DateTime, nullable=True)  # only attempts in this window count
    game_window_end = Column(DateTime, nullable=True)
    # Tracks: after this moment (UTC) teams can no longer pick or change their track themselves.
    track_deadline = Column(DateTime, nullable=True)
    # Final judging session (judges' dashboard); a track may set its own.
    judging_at = Column(DateTime, nullable=True)
    judging_meet_url = Column(String, nullable=True)
    # The judges' brief (app/services/judging.py BRIEF_FIELDS): onboarding call, when statements are
    # released, the judging afternoon's timings, and the finalist team ids judges score.
    judge_brief = Column(JSON, nullable=True)
    # Pinned to the top of the hackathon lists (staff); the latest pin comes first. NULL = not pinned.
    pinned_at = Column(DateTime, nullable=True)
    # Shown to participants (contest page, hackathon list): e.g. "₹30 Lakhs" and the
    # per-team prizes in order, e.g. ["₹2.5L", "₹1.5L", "₹1L"]. Empty = not shown.
    prize_pool = Column(String, nullable=True)
    # One line shown across the contest banner (e.g. internships and stipends on offer).
    headline = Column(String, nullable=True)
    prizes = Column(JSON, nullable=True)
    # Organiser-only rules for picking winners (app/services/winners.py), e.g.
    # {"one_per_college_tracks": [1, 2, 3], "pedigree_tracks": [4]}. Never shown to participants.
    winner_rules = Column(JSON, nullable=True)
    # A private contest is seen only by Zeckathon admins, the organiser who created it and the
    # users listed in access_user_ids: it is left out of every list, page and sitemap for anyone else.
    private = Column(Boolean, nullable=True, default=False)
    access_user_ids = Column(JSON, nullable=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime, default=dt.datetime.utcnow)
    updated_at = Column(DateTime, nullable=True, default=dt.datetime.utcnow, onupdate=dt.datetime.utcnow)

    owner = relationship("User")
    problem_statements = relationship("ProblemStatement", back_populates="hackathon", cascade="all, delete-orphan")
    teams = relationship("Team", back_populates="hackathon", cascade="all, delete-orphan")
    rounds = relationship("HackathonRound", back_populates="hackathon", cascade="all, delete-orphan",
                          order_by="HackathonRound.number")
    tracks = relationship("Track", back_populates="hackathon", cascade="all, delete-orphan",
                          order_by="Track.sort_order")


class Track(Base):
    """One track of a hackathon (e.g. HR-Thon). A team picks one; the track decides its
    track games, the problem statements it sees and its interview questions (docs/tracks.md)."""

    __tablename__ = "tracks"

    id = Column(Integer, primary_key=True, index=True)
    hackathon_id = Column(Integer, ForeignKey("hackathons.id"), nullable=False, index=True)
    name = Column(String, nullable=False)
    label = Column(String, nullable=True)  # e.g. "Tech", "Ideathon"
    description = Column(Text, nullable=True)
    sort_order = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, default=dt.datetime.utcnow)
    # Expertise areas a judge needs for this track (judges' "Matching my expertise").
    areas = Column(JSON, nullable=True)
    # This track's judging session; empty means the hackathon's own.
    judging_at = Column(DateTime, nullable=True)
    meet_url = Column(String, nullable=True)
    # What judges score in this track: [{"name", "max", "description", "bands": [{"from", "to", "text"}]}],
    # adding up to 1000. Empty = the platform default (app/services/judging.py DEFAULT_JUDGE_RUBRIC).
    judge_rubric = Column(JSON, nullable=True)

    hackathon = relationship("Hackathon", back_populates="tracks")


class JudgeProfile(Base):
    """What a judge tells us in the judges' panel setup (docs/judges-portal.md)."""

    __tablename__ = "judge_profiles"

    user_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    full_name = Column(String, nullable=True)
    designation = Column(String, nullable=True)
    company = Column(String, nullable=True)
    industry = Column(String, nullable=True)
    experience = Column(String, nullable=True)  # a band, e.g. "10-15 years"
    linkedin = Column(String, nullable=True)
    bio = Column(Text, nullable=True)
    photo_path = Column(String, nullable=True)
    areas = Column(JSON, nullable=True)  # up to 4 expertise areas
    judges_kind = Column(String, nullable=True)  # tech | non_tech | both
    availability = Column(JSON, nullable=True)
    mobile = Column(String, nullable=True)  # only the Zeckathon team sees it
    city = Column(String, nullable=True)
    country = Column(String, nullable=True)
    timezone = Column(String, nullable=True)
    linked_orgs = Column(Text, nullable=True)  # colleges or companies they're close to
    show_public = Column(Boolean, nullable=False, default=True)
    whatsapp = Column(Boolean, nullable=False, default=True)
    pledge_signed_at = Column(DateTime, nullable=True)
    setup_done_at = Column(DateTime, nullable=True)
    checklist = Column(JSON, nullable=True)  # {"guide": true, "meet": true}
    updated_at = Column(DateTime, default=dt.datetime.utcnow, onupdate=dt.datetime.utcnow)

    user = relationship("User")


class ParticipantProfile(Base):
    """A participant's profile (docs/participants-portal.md): set up on first sign-in,
    shown to organisers and, if they agree, to recruiters."""

    __tablename__ = "participant_profiles"

    user_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    full_name = Column(String, nullable=True)
    mobile = Column(String, nullable=True)
    college = Column(String, nullable=True)
    course = Column(String, nullable=True)
    grad_year = Column(Integer, nullable=True)
    city = Column(String, nullable=True)
    photo_path = Column(String, nullable=True)
    interests = Column(JSON, nullable=True)  # up to 3 tracks they're interested in
    skills = Column(JSON, nullable=True)
    linkedin = Column(String, nullable=True)
    github = Column(String, nullable=True)
    recruiter_visible = Column(Boolean, nullable=False, default=True)
    whatsapp = Column(Boolean, nullable=False, default=True)
    setup_done_at = Column(DateTime, nullable=True)
    setup_skipped_at = Column(DateTime, nullable=True)
    updated_at = Column(DateTime, default=dt.datetime.utcnow, onupdate=dt.datetime.utcnow)

    user = relationship("User")


class JudgeAssignment(Base):
    """A judge on a hackathon (one track, or the whole contest when track_id is empty).

    "interested" when the judge asks to judge it; "confirmed" once the organisers agree.
    """

    __tablename__ = "judge_assignments"

    id = Column(Integer, primary_key=True, index=True)
    hackathon_id = Column(Integer, ForeignKey("hackathons.id"), nullable=False, index=True)
    track_id = Column(Integer, ForeignKey("tracks.id"), nullable=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    status = Column(String, nullable=False, default="interested")
    created_at = Column(DateTime, default=dt.datetime.utcnow)
    updated_at = Column(DateTime, default=dt.datetime.utcnow, onupdate=dt.datetime.utcnow)

    user = relationship("User")
    track = relationship("Track")


class HackathonRound(Base):
    """Settings for one round of a hackathon.

    Round 1 is the hackathon itself (its start time and submission deadline); a
    row for it exists only once the organiser names it or sets its judge weight.
    Rounds 2, 3... are open only to the teams on their shortlist, and only after
    the organiser publishes the shortlist.
    """

    __tablename__ = "hackathon_rounds"
    __table_args__ = (UniqueConstraint("hackathon_id", "number", name="uq_round_number"),)

    id = Column(Integer, primary_key=True, index=True)
    hackathon_id = Column(Integer, ForeignKey("hackathons.id"), nullable=False, index=True)
    number = Column(Integer, nullable=False)
    name = Column(String, nullable=True)
    instructions = Column(Text, nullable=True)
    submission_deadline = Column(DateTime, nullable=True)  # ignored for round 1 (the hackathon's own deadline applies)
    # Share of the round score that comes from judges' marks (0 = AI score only, 100 = judges only).
    judge_weight = Column(Integer, nullable=False, default=0)
    # Shortlisted teams learn they advanced, and may submit, only once this is set.
    published = Column(Boolean, nullable=False, default=False)
    # Scores and rankings for this round stay with organisers and judges until the
    # organiser publishes the results (so scores can be checked and corrected first).
    results_published = Column(Boolean, nullable=True, default=False)
    # "submission" (teams submit projects) or "game" (members play assessment games
    # and the round is scored from their game results). NULL = submission.
    kind = Column(String, nullable=True, default="submission")
    game_slugs = Column(JSON, nullable=True)  # game rounds: the games that count
    # Game rounds: attempts between opens_at and the round's deadline count. NULL
    # opens_at = from the hackathon's start (round 1) or from when the round was published.
    opens_at = Column(DateTime, nullable=True)
    published_at = Column(DateTime, nullable=True)
    attempt_rule = Column(String, nullable=True, default="best")  # "best" or "first" attempt per game
    # Tracks: the tracks this round is for (None = every team), extra games per track on top of
    # game_slugs ({"<track id>": [slugs]}), and who takes part in rounds 2+ ("shortlist" or "everyone").
    track_ids = Column(JSON, nullable=True)
    track_games = Column(JSON, nullable=True)
    # Game rounds: per-game settings sent when the round is created on the game's side,
    # {"<slug>": {"timeLimitSeconds": 480}} (keys from Game.event_options).
    game_settings = Column(JSON, nullable=True)
    open_to = Column(String, nullable=True, default="shortlist")
    created_at = Column(DateTime, default=dt.datetime.utcnow)

    hackathon = relationship("Hackathon", back_populates="rounds")

    @property
    def is_game(self) -> bool:
        return self.kind == "game"

    @property
    def is_interview(self) -> bool:
        return self.kind == "interview"
    shortlist = relationship("RoundShortlist", back_populates="round", cascade="all, delete-orphan")


class RoundShortlist(Base):
    __tablename__ = "round_shortlists"
    __table_args__ = (UniqueConstraint("round_id", "team_id", name="uq_round_team"),)

    id = Column(Integer, primary_key=True, index=True)
    round_id = Column(Integer, ForeignKey("hackathon_rounds.id"), nullable=False, index=True)
    team_id = Column(Integer, ForeignKey("teams.id"), nullable=False, index=True)
    created_at = Column(DateTime, default=dt.datetime.utcnow)

    round = relationship("HackathonRound", back_populates="shortlist")
    team = relationship("Team", back_populates="shortlists")


class ProblemStatement(Base):
    __tablename__ = "problem_statements"

    id = Column(Integer, primary_key=True, index=True)
    hackathon_id = Column(Integer, ForeignKey("hackathons.id"), nullable=False)
    title = Column(String, nullable=False)
    description = Column(Text)
    file_path = Column(String, nullable=True)
    # Optional scoring rubric for this statement only ({"tech": {...}, "non_tech": {...}});
    # falls back to the hackathon rubric, then the platform default.
    rubric = Column(JSON, nullable=True)
    # Set = ZeTheta WorkLens marks submissions on this statement's rubric instead of its own
    # categories: {"tech": {"categories": {name: {"full_marks", "low_marks", "where"}}, "rules": []}, "non_tech": {...}}.
    # Organisers only; never part of the participant API.
    worklens_guide = Column(JSON, nullable=True)
    # Tracks: only teams in this track see it (None = every team); tied to one round (None = any
    # round), in which case participants see it only once that round opens.
    track_id = Column(Integer, ForeignKey("tracks.id"), nullable=True)
    round_number = Column(Integer, nullable=True)
    created_at = Column(DateTime, default=dt.datetime.utcnow)

    hackathon = relationship("Hackathon", back_populates="problem_statements")
    submissions = relationship("Submission", back_populates="problem_statement", cascade="all, delete-orphan")

    @property
    def submission_count(self) -> int:
        """Once a team has submitted, the statement is locked against edits and deletion."""
        return len(self.submissions)


class Team(Base):
    __tablename__ = "teams"

    id = Column(Integer, primary_key=True, index=True)
    hackathon_id = Column(Integer, ForeignKey("hackathons.id"), nullable=False)
    name = Column(String, nullable=False)
    join_code = Column(String, nullable=True, unique=True)  # copyable team invite code
    track_id = Column(Integer, ForeignKey("tracks.id"), nullable=True)
    # When the team last picked or changed its track (track analytics); at registration for new teams.
    track_set_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=dt.datetime.utcnow)

    hackathon = relationship("Hackathon", back_populates="teams")
    members = relationship("TeamMember", back_populates="team", cascade="all, delete-orphan")
    submissions = relationship("Submission", back_populates="team")
    shortlists = relationship("RoundShortlist", back_populates="team", cascade="all, delete-orphan")


class TeamMember(Base):
    __tablename__ = "team_members"

    id = Column(Integer, primary_key=True, index=True)
    team_id = Column(Integer, ForeignKey("teams.id"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    role = Column(String, default="member")  # leader or member
    joined_at = Column(DateTime, default=dt.datetime.utcnow)

    team = relationship("Team", back_populates="members")
    user = relationship("User")

    @property
    def username(self) -> str | None:
        return self.user.username if self.user else None

    @property
    def has_cv(self) -> bool:
        return bool(self.user and self.user.cv_path)


class SubmissionType(str, enum.Enum):
    tech = "tech"
    non_tech = "non_tech"


class SubmissionStatus(str, enum.Enum):
    pending = "pending"
    evaluated = "evaluated"
    failed = "failed"
    not_assessable = "not_assessable"


class Submission(Base):
    __tablename__ = "submissions"

    id = Column(Integer, primary_key=True, index=True)
    team_id = Column(Integer, ForeignKey("teams.id"), nullable=False)
    problem_statement_id = Column(Integer, ForeignKey("problem_statements.id"), nullable=False)
    type = Column(Enum(SubmissionType), nullable=False)
    submission_url = Column(String, nullable=False)  # GitHub URL or uploaded file path/URL
    github_url = Column(String, nullable=True)     # optional GitHub for non-tech submissions
    ppt_url = Column(String, nullable=True)  # optional PPT for non-tech
    status = Column(Enum(SubmissionStatus), default=SubmissionStatus.pending)
    round_number = Column(Integer, nullable=False, default=1)  # 1 = the main round
    created_at = Column(DateTime, default=dt.datetime.utcnow)
    updated_at = Column(DateTime, default=dt.datetime.utcnow, onupdate=dt.datetime.utcnow)

    team = relationship("Team", back_populates="submissions")
    problem_statement = relationship("ProblemStatement", back_populates="submissions")
    evaluation = relationship("Evaluation", back_populates="submission", uselist=False, cascade="all, delete-orphan")
    judge_scores = relationship("JudgeScore", back_populates="submission", cascade="all, delete-orphan")
    worklens = relationship("WorklensReport", back_populates="submission", uselist=False, cascade="all, delete-orphan")


class WorklensReport(Base):
    """ZeTheta WorkLens's official score and PDF report for one team submission.

    The same report counts for every member of the team; it is copied to each member's
    ZeTheta account (ZT² score; employers see the PDF there).
    """
    __tablename__ = "worklens_reports"

    id = Column(Integer, primary_key=True, index=True)
    submission_id = Column(Integer, ForeignKey("submissions.id"), unique=True, nullable=False)
    status = Column(String, nullable=False, default="queued")  # queued, running, done, error
    score = Column(Float, nullable=True)  # percentage 0-100
    verdict = Column(String, nullable=True)
    report_url = Column(String, nullable=True)  # the PDF (staff and employers only)
    mode = Column(String, nullable=True)  # tech-repo or document
    categories = Column(JSON, nullable=True)
    review_reasons = Column(JSON, nullable=True)  # what WorkLens asks a person to check
    error = Column(Text, nullable=True)
    seconds = Column(Float, nullable=True)
    requested_by = Column(String, nullable=True)  # username, or "auto"
    started_at = Column(DateTime, nullable=True)
    finished_at = Column(DateTime, nullable=True)
    # ZeTheta copies: user ids that ZeTheta has, and the last refusal/outage, if any
    zetheta_user_ids = Column(JSON, nullable=True)
    zetheta_error = Column(String, nullable=True)
    created_at = Column(DateTime, default=dt.datetime.utcnow)

    submission = relationship("Submission", back_populates="worklens")


class Evaluation(Base):
    __tablename__ = "evaluations"

    id = Column(Integer, primary_key=True, index=True)
    submission_id = Column(Integer, ForeignKey("submissions.id"), unique=True, nullable=False)
    total_score = Column(Integer, nullable=False)
    percentage = Column(Float, nullable=False)
    verdict = Column(String, nullable=False)
    raw_score = Column(Integer, nullable=False)
    multiplier = Column(Float, nullable=False)
    authenticity_band = Column(String, nullable=False)
    category_scores = Column(JSON, default=dict)
    category_max_points = Column(JSON, default=dict)  # max points per rubric category
    category_explanations = Column(JSON, default=dict)  # per-rubric explanation text
    review_flags = Column(JSON, default=list)
    judge_questions = Column(JSON, default=list)  # suggested questions for the judging panel
    overall_assessment = Column(Text, nullable=True)  # the scorer's short written summary
    key_strengths = Column(JSON, default=list)
    areas_for_improvement = Column(JSON, default=list)
    # A judge's or organiser's note after checking a flagged score; resolving the
    # review clears needs_review. Internal: never shown to the team.
    review_note = Column(Text, nullable=True)
    reviewed_by = Column(String, nullable=True)  # username
    reviewed_at = Column(DateTime, nullable=True)
    needs_review = Column(Boolean, default=False)
    # Which scorer produced this evaluation: gemini, generic, mock, gate (admissibility reject),
    # suspected_mock (legacy rows that match the old silent fallback), or NULL (legacy).
    llm_source = Column(String, nullable=True)
    evaluated_at = Column(DateTime, default=dt.datetime.utcnow)

    submission = relationship("Submission", back_populates="evaluation")


class JudgeScore(Base):
    """One judge's mark for one submission, out of 1000."""

    __tablename__ = "judge_scores"
    __table_args__ = (UniqueConstraint("submission_id", "judge_id", name="uq_judge_submission"),)

    id = Column(Integer, primary_key=True, index=True)
    submission_id = Column(Integer, ForeignKey("submissions.id"), nullable=False, index=True)
    judge_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    score = Column(Integer, nullable=False)
    comment = Column(Text, nullable=True)
    # Marks per judge-rubric criterion ({"Live task": 520, "Questions": 310}) when scored from the judges' panel.
    marks = Column(JSON, nullable=True)
    created_at = Column(DateTime, default=dt.datetime.utcnow)
    updated_at = Column(DateTime, default=dt.datetime.utcnow, onupdate=dt.datetime.utcnow)

    submission = relationship("Submission", back_populates="judge_scores")
    judge = relationship("User")

    @property
    def judge_username(self) -> str | None:
        return self.judge.username if self.judge else None


class RateLimitEvent(Base):
    """One attempt against a rate-limited action. Stored in the database so the
    limit is shared across all gunicorn workers."""

    __tablename__ = "rate_limit_events"

    id = Column(Integer, primary_key=True)
    key = Column(String, nullable=False, index=True)
    action = Column(String, nullable=False, index=True)
    created_at = Column(DateTime, default=dt.datetime.utcnow, nullable=False, index=True)


class Game(Base):
    """An assessment game hosted on its own site. Players sign in there with ZeTheta;
    results reach us through ZeTheta's signed results webhook and are matched to the
    game by the game's ZeTheta OAuth client id."""

    __tablename__ = "games"

    id = Column(Integer, primary_key=True)
    slug = Column(String, unique=True, nullable=False, index=True)
    name = Column(String, nullable=False)
    description = Column(Text, nullable=True)
    skills = Column(String, nullable=True)
    play_url = Column(String, nullable=True)  # None = not launched yet ("coming soon")
    # Where "Play without saving" goes: the game's guest entry. None = the game has no guest mode.
    guest_url = Column(String, nullable=True)
    zetheta_client_id = Column(String, nullable=True, unique=True, index=True)
    # Hackathon play: Zeckathon sends the player to launch_url?token=<signed launch token>, and
    # the game reports scores to /api/games/round-results with its API key (stored hashed).
    launch_url = Column(String, nullable=True)
    api_key_hash = Column(String, nullable=True, index=True)
    api_key_hint = Column(String, nullable=True)  # last characters, to tell keys apart
    # Games that need each round created on their side first: Zeckathon calls
    # POST <events_url> with events_key before the first launch, and puts the game's event id
    # in the launch token. events_key is sent to the game, so it is kept as is (never returned).
    events_url = Column(String, nullable=True)
    events_key = Column(String, nullable=True)
    # The round settings the game accepts in the events API's "config", e.g.
    # [{"key": "timeLimitSeconds", "label": "Time per match (seconds)", "min": 60, "max": 600, "default": 300}].
    # Organisers set them per round. None = not declared: only {"maxAttemptsPerPlayer": 1} is sent,
    # for first-attempt rounds (the original contract). Once declared, only listed keys are sent;
    # list {"key": "maxAttemptsPerPlayer"} to keep receiving that one.
    event_options = Column(JSON, nullable=True)
    # Facets (from a result's data.facets, "ratio" scale 0-1) whose mean is the round score,
    # for games whose reported score isn't final. Empty = use the reported score.
    score_facets = Column(JSON, nullable=True)
    # Shown to players: how the game itself scores a run (what it measures, what counts).
    scoring_note = Column(Text, nullable=True)
    is_active = Column(Boolean, nullable=False, default=True)
    sort_order = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, default=dt.datetime.utcnow)


class GameAttempt(Base):
    """One game result forwarded by ZeTheta. Keyed on the player's ZeTheta `sub`, so
    results played before the player linked their Zeckathon account still show up."""

    __tablename__ = "game_attempts"

    id = Column(Integer, primary_key=True)
    zetheta_result_id = Column(String, unique=True, nullable=False, index=True)
    zetheta_sub = Column(String, nullable=False, index=True)
    client_id = Column(String, nullable=False, index=True)
    client_name = Column(String, nullable=True)
    activity = Column(String, nullable=False)
    score = Column(Float, nullable=True)
    max_score = Column(Float, nullable=True)
    passed = Column(Boolean, nullable=True)
    completed = Column(Boolean, nullable=False, default=True)
    duration_seconds = Column(Integer, nullable=True)
    occurred_at = Column(DateTime, nullable=False, index=True)
    received_at = Column(DateTime, default=dt.datetime.utcnow, nullable=False)
    voided = Column(Boolean, nullable=False, default=False)
    void_reason = Column(Text, nullable=True)
    # Results reported by a game for a Zeckathon launch (hackathon play). zetheta_sub is then
    # "zk:<user id>", client_id "zeckathon:<game slug>".
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    launch_id = Column(String, nullable=True, index=True)
    hackathon_id = Column(Integer, nullable=True, index=True)
    round_number = Column(Integer, nullable=True)
    data = Column(JSON, nullable=True)  # extra detail the game sent (facets etc.)
    # When a launched result was copied to the player's ZeTheta account (None = not yet:
    # the player hasn't linked ZeTheta, or ZeTheta couldn't be reached).
    zetheta_exported_at = Column(DateTime, nullable=True)

    @property
    def percent(self) -> float | None:
        if self.score is None or not self.max_score:
            return None
        return round(max(0.0, min(100.0, self.score / self.max_score * 100)), 2)

    @property
    def counts(self) -> bool:
        return self.completed and not self.voided and self.percent is not None


class GameLaunch(Base):
    """One "Play" from a hackathon game round: the player, the round (the game's event
    instance) and the team. Its id is the launch token's jti."""

    __tablename__ = "game_launches"

    id = Column(String, primary_key=True)
    game_id = Column(Integer, ForeignKey("games.id"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    hackathon_id = Column(Integer, ForeignKey("hackathons.id"), nullable=False, index=True)
    round_number = Column(Integer, nullable=False)
    team_id = Column(Integer, ForeignKey("teams.id"), nullable=True)
    created_at = Column(DateTime, default=dt.datetime.utcnow, nullable=False)
    expires_at = Column(DateTime, nullable=False)


class GameEvent(Base):
    """A hackathon round created on a game's side (its own event id), for games with events_url."""

    __tablename__ = "game_events"
    __table_args__ = (UniqueConstraint("game_id", "hackathon_id", "round_number", name="uq_game_event_round"),)

    id = Column(Integer, primary_key=True)
    game_id = Column(Integer, ForeignKey("games.id"), nullable=False, index=True)
    hackathon_id = Column(Integer, ForeignKey("hackathons.id"), nullable=False, index=True)
    round_number = Column(Integer, nullable=False)
    external_id = Column(String, nullable=False)
    name = Column(String, nullable=True)
    ends_at = Column(DateTime, nullable=True)
    attempt_rule = Column(String, nullable=True)
    config = Column(JSON, nullable=True)  # the "config" last sent to the game
    created_at = Column(DateTime, default=dt.datetime.utcnow, nullable=False)


class SigningKey(Base):
    """RSA key Zeckathon signs launch tokens with; the public half is served as a JWKS."""

    __tablename__ = "signing_keys"

    id = Column(Integer, primary_key=True)
    kid = Column(String, unique=True, nullable=False)
    private_pem = Column(Text, nullable=False)
    created_at = Column(DateTime, default=dt.datetime.utcnow, nullable=False)


class LoginCode(Base):
    """Single-use, short-lived code handed to the SPA after a ZeTheta sign-in. The SPA
    swaps it for an access token, so tokens never travel in a URL."""

    __tablename__ = "login_codes"

    id = Column(Integer, primary_key=True)
    code_hash = Column(String, unique=True, nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    expires_at = Column(DateTime, nullable=False)
    used = Column(Boolean, nullable=False, default=False)


class SupportMessage(Base):
    __tablename__ = "support_messages"

    id = Column(Integer, primary_key=True)
    email = Column(String, nullable=False)
    message = Column(Text, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    resolved = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=dt.datetime.utcnow, nullable=False)


class InterviewAssessment(Base):
    """The ZIOS assessment behind an "AI interview" round: one problem statement, drafted by
    ZIOS into question sets that organisers review and publish. A round has at most one live
    assessment; one that failed to draft is kept (replaced=True) when the organiser retries."""

    __tablename__ = "interview_assessments"

    id = Column(Integer, primary_key=True)
    hackathon_id = Column(Integer, ForeignKey("hackathons.id"), nullable=False, index=True)
    round_number = Column(Integer, nullable=False)
    # Tracks: the bank for teams that submitted on this statement (None = the round-wide bank).
    problem_statement_id = Column(Integer, ForeignKey("problem_statements.id"), nullable=True)
    zios_id = Column(String, nullable=False, unique=True)
    external_ref = Column(String, nullable=False)
    title = Column(String, nullable=False)
    status = Column(String, nullable=False, default="generating")  # generating/drafted/failed/archived
    error = Column(Text, nullable=True)
    published = Column(Boolean, nullable=False, default=False)  # every set published
    config = Column(JSON, nullable=True)  # set_count, questions_per_set, points, time_limit_min...
    test_mode = Column(Boolean, nullable=False, default=True)
    replaced = Column(Boolean, nullable=False, default=False)
    last_evaluation_id = Column(String, nullable=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=dt.datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=dt.datetime.utcnow, onupdate=dt.datetime.utcnow)


class InterviewInvite(Base):
    """One participant's ZIOS interview in an AI interview round (one person on one set)."""

    __tablename__ = "interview_invites"
    __table_args__ = (UniqueConstraint("assessment_id", "user_id", name="uq_interview_invite_user"),)

    id = Column(Integer, primary_key=True)
    assessment_id = Column(Integer, ForeignKey("interview_assessments.id"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    team_id = Column(Integer, ForeignKey("teams.id"), nullable=True)
    zios_interview_id = Column(String, nullable=True, unique=True)
    kit_id = Column(String, nullable=True)
    set_label = Column(String, nullable=True)
    # The candidate's link. ZIOS returns it once, so it is kept; only its owner is given it.
    invite_link = Column(Text, nullable=True)
    expires_at = Column(DateTime, nullable=True)
    status = Column(String, nullable=False, default="invited")
    error = Column(Text, nullable=True)
    started_at = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    time_expired = Column(Boolean, nullable=True)
    scoring_status = Column(String, nullable=True)
    total = Column(Integer, nullable=True)
    max_total = Column(Integer, nullable=True)
    flag_count = Column(Integer, nullable=True)
    created_at = Column(DateTime, default=dt.datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=dt.datetime.utcnow, onupdate=dt.datetime.utcnow)

    assessment = relationship("InterviewAssessment")
    user = relationship("User")
    team = relationship("Team")


class ZiosDelivery(Base):
    """ZIOS webhook deliveries already handled (they arrive at least once)."""

    __tablename__ = "zios_deliveries"

    id = Column(String, primary_key=True)
    event = Column(String, nullable=False)
    received_at = Column(DateTime, default=dt.datetime.utcnow, nullable=False)


class PartnerLaunch(Base):
    """A "Play" started by a partner site (the ZeTheta ATS) rather than a Zeckathon player.
    Holds no personal data: the player is the partner's pseudonym and an anonymous code."""

    __tablename__ = "partner_game_launches"

    id = Column(String, primary_key=True)  # = launch token jti / launchId the game reports
    partner = Column(String, nullable=False, default="ats")
    game_id = Column(Integer, ForeignKey("games.id"), nullable=False, index=True)
    ref = Column(String, nullable=False, index=True)  # the partner's own launch id
    player = Column(String, nullable=False)
    event_key = Column(String, nullable=False)  # the partner's round id, e.g. ats-j8-r3
    created_at = Column(DateTime, default=dt.datetime.utcnow, nullable=False)
    expires_at = Column(DateTime, nullable=False)


class PartnerEvent(Base):
    """A round created on a game's side for a partner round (games with an events API)."""

    __tablename__ = "partner_game_events"
    __table_args__ = (UniqueConstraint("game_id", "event_key", name="uq_partner_game_event"),)

    id = Column(Integer, primary_key=True)
    game_id = Column(Integer, ForeignKey("games.id"), nullable=False, index=True)
    event_key = Column(String, nullable=False)
    external_id = Column(String, nullable=False)
    name = Column(String, nullable=False)
    ends_at = Column(DateTime, nullable=False)


class PartnerResult(Base):
    """A score a game reported for a partner launch, kept until the partner has it."""

    __tablename__ = "partner_game_results"
    __table_args__ = (UniqueConstraint("launch_id", "external_id", name="uq_partner_game_result"),)

    id = Column(Integer, primary_key=True)
    launch_id = Column(String, ForeignKey("partner_game_launches.id"), nullable=False, index=True)
    external_id = Column(String, nullable=False, default="")
    score = Column(Float, nullable=False)
    max_score = Column(Float, nullable=False)
    completed = Column(Boolean, nullable=False, default=True)
    passed = Column(Boolean, nullable=True)
    duration_seconds = Column(Integer, nullable=True)
    occurred_at = Column(DateTime, nullable=False)
    data = Column(JSON, nullable=True)
    delivered_at = Column(DateTime, nullable=True)
    attempts = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, default=dt.datetime.utcnow, nullable=False)


class ParticipantImport(Base):
    """An organiser's bulk upload of people registered on Unstop or Devfolio
    (app/services/participant_import.py): accounts, teams and a welcome email."""

    __tablename__ = "participant_imports"

    id = Column(Integer, primary_key=True, index=True)
    hackathon_id = Column(Integer, ForeignKey("hackathons.id"), nullable=False, index=True)
    source = Column(String, nullable=False)  # unstop | devfolio
    filename = Column(String, nullable=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime, default=dt.datetime.utcnow)
    send_email = Column(Boolean, nullable=False, default=True)
    subject = Column(String, nullable=True)
    body = Column(Text, nullable=True)
    rows = relationship("ParticipantImportRow", back_populates="import_", cascade="all, delete-orphan",
                        order_by="ParticipantImportRow.row_no")


class ParticipantImportRow(Base):
    """One person from an upload: what happened to them and to their welcome email.
    Passwords are never stored: a new account gets its temporary password when the email goes out."""

    __tablename__ = "participant_import_rows"

    id = Column(Integer, primary_key=True, index=True)
    import_id = Column(Integer, ForeignKey("participant_imports.id"), nullable=False, index=True)
    row_no = Column(Integer, nullable=False)
    email = Column(String, nullable=True)
    name = Column(String, nullable=True)
    team_name = Column(String, nullable=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    team_id = Column(Integer, ForeignKey("teams.id"), nullable=True)
    # created (new account) | added (existing account joined a team) | already (was registered) | error
    outcome = Column(String, nullable=False)
    message = Column(String, nullable=True)
    # none (no email) | pending | sending | sent | failed
    email_status = Column(String, nullable=False, default="none", index=True)
    email_error = Column(String, nullable=True)
    claimed_at = Column(DateTime, nullable=True)
    sent_at = Column(DateTime, nullable=True)
    import_ = relationship("ParticipantImport", back_populates="rows")


class ConsentRecord(Base):
    """One submission of the data consent form: what was ticked, under which version, from where."""
    __tablename__ = "consent_records"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    version = Column(String, nullable=False)
    items = Column(JSON, nullable=False)  # {key: true/false} for every required and optional item
    ip = Column(String, nullable=True)
    user_agent = Column(String, nullable=True)
    created_at = Column(DateTime, default=dt.datetime.utcnow)


class SignupLink(Base):
    """A trackable sign-up link (zeckathon.com/join/<slug>), made in Admin → Sign-up links. A click
    sets a 30-day cookie; an account created with ZeTheta while it is set is tagged with the link."""
    __tablename__ = "signup_links"

    id = Column(Integer, primary_key=True, index=True)
    slug = Column(String, unique=True, index=True, nullable=False)
    name = Column(String, nullable=False)
    # Optional: the link opens this contest's page, and its report counts registrations for it.
    hackathon_id = Column(Integer, ForeignKey("hackathons.id"), nullable=True)
    utm_source = Column(String, nullable=True)
    utm_medium = Column(String, nullable=True)
    utm_campaign = Column(String, nullable=True)
    valid_from = Column(DateTime, nullable=True)
    valid_to = Column(DateTime, nullable=True)
    is_active = Column(Boolean, nullable=False, default=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=dt.datetime.utcnow)


class SignupLinkClick(Base):
    """One visit to a sign-up link. No personal data: which link, when, and the referring site."""
    __tablename__ = "signup_link_clicks"

    id = Column(Integer, primary_key=True, index=True)
    link_id = Column(Integer, ForeignKey("signup_links.id"), nullable=False, index=True)
    referer = Column(String, nullable=True)
    created_at = Column(DateTime, default=dt.datetime.utcnow, index=True)


class ReminderStep(Base):
    """On/off switch for one email of the registration reminder series (app/services/reminders.py).
    The emails themselves are defined in code; a missing row means off."""
    __tablename__ = "reminder_steps"

    key = Column(String, primary_key=True)
    enabled = Column(Boolean, default=False, nullable=False)
    changed_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    changed_at = Column(DateTime, nullable=True)


class ReminderSend(Base):
    """One reminder email to one person. The unique pair means nobody gets the same reminder
    twice, even with several server processes sending."""
    __tablename__ = "reminder_sends"
    __table_args__ = (UniqueConstraint("step_key", "user_id", name="uq_reminder_step_user"),)

    id = Column(Integer, primary_key=True)
    step_key = Column(String, nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    segment = Column(String, nullable=True)  # no_team | no_track
    status = Column(String, default="sending", nullable=False)  # sending | sent | failed
    error = Column(String, nullable=True)
    created_at = Column(DateTime, default=dt.datetime.utcnow)
    sent_at = Column(DateTime, nullable=True)
