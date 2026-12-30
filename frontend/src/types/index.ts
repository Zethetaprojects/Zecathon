export type UserRole = 'superadmin' | 'admin' | 'organizer' | 'judge' | 'participant' | 'employer';

export interface User {
  id: number;
  username: string;
  email: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  display_name?: string | null;
  /** Signed in with (or connected to) a ZeTheta account; needed for game scores. */
  zetheta_linked?: boolean;
  /** False for accounts that only sign in with ZeTheta. */
  has_password?: boolean;
  /** An admin set a temporary password: the person must choose their own first. */
  must_change_password?: boolean;
  accepted_terms_at?: string | null;
  consent_version?: string | null;
  consent_at?: string | null;
  consent_marketing?: boolean | null;
  consent_cookies?: boolean | null;
  consent_needed?: boolean;
  has_cv?: boolean;
  cv_filename?: string | null;
  cv_uploaded_at?: string | null;
}

// Feature toggles a superadmin can switch per role (mirrors backend FEATURES).
export type Feature =
  | 'create_hackathon'
  | 'edit_hackathon'
  | 'delete_hackathon'
  | 'manage_problem_statements'
  | 'create_team'
  | 'join_team'
  | 'manage_team_members'
  | 'delete_team'
  | 'submit_project'
  | 'evaluate_submission'
  | 'view_reports'
  | 'view_leaderboard'
  | 'manage_users'
  | 'view_admin_panel'
  | 'view_api_docs'
  | 'participate';

export type Permissions = Partial<Record<Feature, boolean>>;

export interface Rubric {
  tech?: Record<string, number>;
  non_tech?: Record<string, number>;
}

export interface Hackathon {
  id: number;
  name: string;
  description?: string;
  start_date?: string;
  end_date?: string;
  duration_hours?: number;
  banner_path?: string;
  max_participants?: number;
  max_team_members?: number;
  /** ISO time (UTC) after which participants can no longer submit; null = no deadline. */
  submission_deadline?: string | null;
  /** Organiser-written rules shown on the hackathon and submit pages. */
  submission_guidelines?: string | null;
  /** When true each team may submit to only one problem statement. */
  one_statement_per_team?: boolean | null;
  /** Optional partner (e.g. a college); partner hackathons live at /hackathons/{partner_slug}/{partner_number}. */
  partner_name?: string | null;
  partner_slug?: string | null;
  partner_number?: number | null;
  partner_logo_path?: string | null;
  partner_website?: string | null;
  /** Staff switched on assessment-game scores for this hackathon. */
  game_scores_enabled?: boolean | null;
  game_slugs?: string[] | null;
  game_window_start?: string | null;
  game_window_end?: string | null;
  created_by: number;
  created_at: string;
  problem_statements?: ProblemStatement[];
  teams?: Team[];
  rubric?: Rubric;
  problem_statement_count?: number;
  team_count?: number;
  /** Sent to superadmins only. */
  participant_count?: number | null;
  /** Statements exist but are withheld from this viewer until the hackathon starts. */
  problem_statements_hidden?: boolean;
  /** Tracks (docs/tracks.md): each team picks one. Empty = a hackathon without tracks. */
  tracks?: Track[];
  /** After this (UTC) teams can no longer pick or change their track themselves. */
  track_deadline?: string | null;
  /** The final judging session (judges' dashboard); a track may set its own. */
  judging_at?: string | null;
  judging_meet_url?: string | null;
  /** Confirmed judges who agreed to appear on the contest page. */
  judges?: { name: string; designation: string | null; company: string | null; photo_path: string | null; tracks: string[] }[];
  /** Pinned to the top of the hackathon lists by Zeckathon staff. */
  pinned?: boolean;
  private?: boolean; // only admins and invited users see it
  /** Shown to participants, e.g. "₹30 Lakhs", and the per-team prizes in order. */
  prize_pool?: string | null;
  /** One line shown across the contest banner. */
  headline?: string | null;
  prizes?: string[] | null;
}

export interface Track {
  id: number;
  hackathon_id: number;
  name: string;
  /** e.g. "Tech", "Ideathon" */
  label?: string | null;
  description?: string | null;
  sort_order: number;
  team_count?: number | null;
  /** Expertise areas a judge needs (judges' "Matching my expertise"). */
  areas?: string[] | null;
  /** This track's own judging session, if it differs from the hackathon's. */
  judging_at?: string | null;
  meet_url?: string | null;
}

export interface MyTrack {
  team_id: number | null;
  track_id: number | null;
  can_change: boolean;
  locked_reason?: string | null;
  track_deadline?: string | null;
  /** Only the team leader picks the track. */
  is_leader?: boolean;
  leader_name?: string | null;
}

/** Marking notes sent to WorkLens (organisers only); a part that is set turns our rubric on there. */
export interface WorklensGuidePart {
  categories: Record<string, { full_marks?: string; low_marks?: string; where?: string }>;
  rules: string[];
}

export interface WorklensGuide {
  tech?: WorklensGuidePart | null;
  non_tech?: WorklensGuidePart | null;
}

export interface ProblemStatement {
  id: number;
  hackathon_id: number;
  title: string;
  description?: string;
  file_path?: string;
  created_at: string;
  /** Teams that have submitted; edits and deletion are locked once this is above 0. */
  submission_count?: number;
  /** Optional rubric for this statement only; falls back to the hackathon rubric. */
  rubric?: Rubric | null;
  /** Only this track's teams see it (null = every team). */
  track_id?: number | null;
  /** Tied to this round (null = any round); hidden from participants until it opens. */
  round_number?: number | null;
}

export interface Team {
  id: number;
  hackathon_id: number;
  name: string;
  join_code?: string;
  created_at: string;
  members?: TeamMember[];
  track_id?: number | null;
}

export interface TeamMember {
  id: number;
  user_id: number;
  username: string;
  role: string;
  joined_at: string;
  has_cv?: boolean;
}

export type SubmissionType = 'tech' | 'non_tech';
export type SubmissionStatus = 'pending' | 'evaluated' | 'failed' | 'not_assessable';

export interface Worklens {
  status: 'queued' | 'running' | 'done' | 'error';
  score?: number | null;
  verdict?: string | null;
  report_url?: string | null;
  mode?: string | null;
  /** Staff only: what WorkLens asks a person to check. */
  review_reasons?: string[] | null;
  error?: string | null;
  seconds?: number | null;
  requested_by?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
  zetheta_user_ids?: number[] | null;
  zetheta_error?: string | null;
}

export interface Submission {
  id: number;
  team_id: number;
  problem_statement_id: number;
  type: SubmissionType;
  submission_url: string;
  ppt_url?: string;
  github_url?: string;
  status: SubmissionStatus;
  /** 1 = the main round; 2+ = later rounds for shortlisted teams. */
  round_number?: number;
  created_at: string;
  updated_at: string;
  evaluation?: Evaluation;
  /** ZeTheta WorkLens's official score and report (staff see the PDF; the team only the score once published). */
  worklens?: Worklens | null;
  /** Judges' marks; only in the organiser/judge list of a hackathon's submissions. */
  judge_scores?: JudgeScore[];
}

export interface JudgeScore {
  id: number;
  submission_id: number;
  judge_id: number;
  judge_username?: string | null;
  score: number;
  comment?: string | null;
  updated_at: string;
}

export interface HackathonRound {
  number: number;
  name: string;
  instructions?: string | null;
  submission_deadline?: string | null;
  /** Share of the round score from judges' marks (0 = AI only, 100 = judges only). */
  judge_weight: number;
  published: boolean;
  /** Scores and rankings are visible to teams and the public only once this is on. */
  results_published: boolean;
  shortlisted_team_ids?: number[] | null;
  shortlisted_teams?: { id: number; name: string }[] | null;
  submission_count: number;
  /** "submission" (teams submit projects) or "game" (scored from the members' game results). */
  kind?: RoundKind;
  /** AI interview rounds: the round's ZIOS assessment, or null before the questions are drafted. */
  interview?: { status: string; published: boolean; time_limit_min?: number | null; questions?: number | null } | null;
  game_slugs?: string[];
  /** launch: played through a Zeckathon launch token, so ZeTheta isn't needed. */
  /** track_id: null = a common game every team plays; else only that track's teams play it. */
  games?: { slug: string; name: string; skills?: string | null; available: boolean; launch?: boolean; scoring?: GameScoring; track_id?: number | null; settings?: RoundSettingOption[] }[];
  /** Game rounds (staff): per-game settings, {"<slug>": {"timeLimitSeconds": 480}}. */
  game_settings?: Record<string, Record<string, number>>;
  /** After a save: whether each game that keeps its own rounds accepted this one. */
  game_sync?: { slug: string; name: string; ok: boolean; message: string }[] | null;
  /** The tracks this round is for (null = every team). */
  track_ids?: number[] | null;
  /** Game rounds: extra games per track, {"<track id>": [slugs]}. */
  track_games?: Record<string, string[]>;
  /** Rounds 2+: "shortlist" (only shortlisted teams) or "everyone" (no cut). */
  open_to?: 'shortlist' | 'everyone';
  opens_at?: string | null;
  attempt_rule?: AttemptRule;
  /** Game rounds: attempts in this window count. */
  window_start?: string | null;
  window_end?: string | null;
  game_status?: GameStatus | null;
}

export type GameStatus = 'upcoming' | 'live' | 'closed';
export type RoundKind = 'submission' | 'game' | 'interview';
export type AttemptRule = 'best' | 'first';

export interface RoundStatus {
  team_id: number | null;
  rounds: { number: number; name: string; kind?: RoundKind; shortlisted: boolean; open_to?: 'shortlist' | 'everyone' }[];
}

export interface Evaluation {
  id: number;
  submission_id: number;
  total_score: number;
  percentage: number;
  verdict: string;
  raw_score: number;
  multiplier: number;
  authenticity_band: string;
  category_scores: Record<string, number>;
  category_max_points?: Record<string, number>;
  category_explanations?: Record<string, string>;
  review_flags: string[];
  needs_review: boolean;
  evaluated_at: string;
  judge_questions?: string[];
  llm_source?: LlmSource | null;
  overall_assessment?: string;
  key_strengths?: string[];
  areas_for_improvement?: string[];
  /** A judge's note after checking a flagged score (staff only). */
  review_note?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  red_flags?: string[];
  recommendation?: string;
}

// Which scorer produced an evaluation. 'mock' and 'suspected_mock' are not real AI scores.
export type LlmSource = 'gemini' | 'generic' | 'mock' | 'suspected_mock' | 'gate';

export const isFallbackScore = (source?: LlmSource | string | null) =>
  source === 'mock' || source === 'suspected_mock';

export interface LeaderboardEntry {
  team_id: number;
  team_name: string;
  /** Empty for game rounds, which have one entry per team and no submission. */
  problem_statement_id?: number | null;
  problem_statement_title?: string | null;
  submission_id?: number | null;
  type?: SubmissionType | null;
  kind?: RoundKind;
  members_played?: number | null;
  member_count?: number | null;
  total_score: number;
  percentage: number;
  verdict: string;
  needs_review: boolean;
  round_number?: number;
  ai_score?: number | null;
  judge_score?: number | null;
  judge_count?: number;
  awaiting_judges?: boolean;
  track_id?: number | null;
  track_name?: string | null;
}

export interface GameRoundScores {
  round: number;
  window_start?: string | null;
  window_end?: string | null;
  attempt_rule: AttemptRule;
  status: GameStatus;
  teams: {
    team_id: number;
    team_name: string;
    track_id?: number | null;
    score: number;
    members_played: number;
    finished_at?: string | null;
    members: {
      user_id: number;
      username: string;
      zetheta_linked: boolean;
      played: boolean;
      score: number;
      finished_at?: string | null;
      best_percent: Record<string, number | null>;
    }[];
  }[];
}

/** A participant's view of their team in a game round. */
export interface GameProgress {
  round: number;
  team_id: number;
  team_name: string;
  taking_part: boolean;
  status: GameStatus;
  window_start?: string | null;
  window_end?: string | null;
  results_published: boolean;
  team_score: number | null;
  track_id?: number | null;
  /** The games this team plays in the round (common games plus its track's). */
  games?: string[];
  members: {
    user_id: number;
    username: string;
    you: boolean;
    zetheta_linked: boolean;
    played: Record<string, boolean>;
    percent: Record<string, number | null> | null;
    score: number | null;
  }[];
}

export interface TeamReportEntry {
  team_id: number;
  team_name: string;
  problem_statement_id: number;
  problem_statement_title: string;
  submission_id: number;
  type: SubmissionType | string;
  total_score?: number;
  verdict?: string;
  status?: SubmissionStatus | string;
  needs_review?: boolean;
  llm_source?: LlmSource | null;
  round_number?: number;
  /** The brief file the organisers attached to the statement, if any. */
  problem_statement_file?: string | null;
  submission_url?: string | null;
  github_url?: string | null;
  ppt_url?: string | null;
  submitted_at?: string | null;
  review_note?: string | null;
  reviewed_by?: string | null;
}

export interface SubmissionReport extends Submission {
  team_name: string;
  problem_statement_title: string;
  hackathon_name: string;
  problem_statement_description?: string | null;
  problem_statement_file?: string | null;
}

export interface HackathonReportSummary {
  id: number;
  name: string;
  description?: string;
  start_date?: string;
  end_date?: string;
  problem_statement_count: number;
  team_count: number;
  submission_count: number;
  evaluated_count: number;
  average_score?: number;
  top_team_name?: string;
  top_team_score?: number;
  verdict_breakdown: Record<string, number>;
  type_breakdown: Record<string, number>;
}

export interface HackathonReportDetail extends HackathonReportSummary {
  team_entries: TeamReportEntry[];
}

export interface PublicStats {
  total_hackathons: number;
  total_teams: number;
  total_submissions: number;
  total_evaluations: number;
}

// ---------- Assessment games ----------

/** How a game's result becomes a percent on Zeckathon. */
export interface GameScoring {
  /** score: the game's own score out of its maximum. facets: the average of the listed skill scores. */
  method: 'score' | 'facets';
  facets: { key: string; label: string }[];
  /** The organisers' description of how the game scores a run. */
  note?: string | null;
}

export interface Game {
  slug: string;
  name: string;
  description?: string | null;
  skills?: string | null;
  play_url?: string | null;
  /** The game's guest entry; null = no guest mode. */
  guest_url?: string | null;
  available: boolean;
  scoring?: GameScoring;
  /** Settings organisers can give the game per round (e.g. time per match). */
  round_settings?: RoundSettingOption[];
}

/** A per-round setting a game accepts when Zeckathon creates the round on its side. */
export interface RoundSettingOption {
  key: string;
  label?: string;
  min?: number | null;
  max?: number | null;
  default?: number | null;
}

export interface GameAdmin extends Game {
  id: number;
  zetheta_client_id?: string | null;
  /** Hackathon play: Zeckathon sends players here with ?token=<launch token>. */
  launch_url?: string | null;
  /** Last characters of the game's API key, if one was issued. */
  api_key_hint?: string | null;
  /** Games that create each round on their side first: Zeckathon calls this before the first launch. */
  events_url?: string | null;
  /** Last characters of the key Zeckathon sends to events_url. */
  events_key_hint?: string | null;
  /** Facets whose mean is the round score, when the game's own score isn't final. */
  score_facets?: string[];
  /** Shown to players: how the game itself scores a run. */
  scoring_note?: string | null;
  is_active: boolean;
  sort_order: number;
  /** What the game's events API accepts in "config"; null = not declared. */
  event_options?: (RoundSettingOption | { key: 'maxAttemptsPerPlayer' })[] | null;
}

export interface GameAttempt {
  id: number;
  game_slug?: string | null;
  game_name?: string | null;
  activity: string;
  score?: number | null;
  max_score?: number | null;
  percent?: number | null;
  passed?: boolean | null;
  completed: boolean;
  duration_seconds?: number | null;
  occurred_at: string;
  voided: boolean;
  void_reason?: string | null;
  /** "Hackathon · Round 1" when played in a competition; null = practice. */
  competition?: string | null;
}

export interface GameSummary {
  slug: string;
  name: string;
  skills?: string | null;
  play_url?: string | null;
  available: boolean;
  attempts: number;
  best?: GameAttempt | null;
}

export interface PlayerGames {
  user_id: number;
  username: string;
  zetheta_linked: boolean;
  /** Games are off for this player until opens_at (testers excepted). */
  locked?: boolean;
  opens_at?: string | null;
  games: GameSummary[];
  history: GameAttempt[];
}

export interface MemberGameScore {
  user_id: number;
  username: string;
  zetheta_linked: boolean;
  best_percent: Record<string, number | null>;
  score: number;
}

export interface TeamGameScore {
  team_id: number;
  team_name: string;
  score: number;
  members: MemberGameScore[];
}

export interface HackathonGameScores {
  hackathon_id: number;
  games: Game[];
  window_start?: string | null;
  window_end?: string | null;
  teams: TeamGameScore[];
}

export interface SupportMessage {
  id: number;
  email: string;
  message: string;
  user_id?: number | null;
  resolved: boolean;
  created_at: string;
}
