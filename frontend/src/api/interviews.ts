import api from './client';

// AI interview rounds (ZIOS assessment mode). Every call goes through Zeckathon's server,
// which holds the ZIOS key; the browser never talks to ZIOS except through the candidate link.

export interface RubricLine {
  id?: string;
  text: string;
  points: number;
}

export interface Question {
  id: string;
  position: number;
  category: 'general' | 'problem';
  topic?: string | null;
  prompt: string;
  time_limit_sec?: number | null;
  followups?: string[];
  rubric: RubricLine[];
  updated_at?: string;
}

export interface QuestionSet {
  kit_id: string;
  set_label: string;
  status: 'draft' | 'published' | 'archived';
  latest_version: number | null;
  settings?: { time_limit_min?: number; screenshot_interval_sec?: number; narration_enabled?: boolean };
  narration?: 'pending' | 'ready' | 'failed' | 'disabled' | null;
  questions: Question[];
}

export interface AssessmentConfig {
  set_count?: number;
  questions_per_set?: number;
  points_per_question?: number;
  include_general_question?: boolean;
  time_limit_min?: number;
  instructions?: string | null;
}

export interface Assessment {
  id: number;
  zios_id: string;
  title: string;
  status: 'generating' | 'drafted' | 'failed' | 'archived';
  error?: string | null;
  published: boolean;
  test_mode: boolean;
  config: AssessmentConfig;
  last_evaluation_id?: string | null;
  created_at: string;
}

export interface InterviewState {
  configured: boolean;
  test_mode: boolean;
  round: { number: number; name: string; status: 'upcoming' | 'live' | 'closed' };
  assessment: Assessment | null;
  sets: QuestionSet[];
  error?: string | null;
  can_edit: boolean;
  problem_statements: { id: number; title: string; description: string; track_id?: number | null; round_number?: number | null }[];
  hackathon_name: string;
  /** Tracks: the bank shown (a problem statement id; null = the round-wide bank). */
  bank?: number | null;
  banks?: { problem_statement_id: number | null; status: string; published: boolean }[];
  /** How many of the round's teams submitted on each statement before this round. */
  statement_teams?: Record<string, number>;
}

export interface Candidate {
  id: number | null;
  user_id: number;
  name: string;
  has_cv?: boolean;
  team_id: number | null;
  team: string | null;
  status: string;
  set_label?: string | null;
  kit_id?: string | null;
  error?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  time_expired?: boolean;
  scoring_status?: string | null;
  total?: number | null;
  max_total?: number | null;
  flag_count?: number | null;
  expires_at?: string | null;
  interview_id?: string | null;
  outside_round?: boolean;
}

export interface NewAssessment {
  title: string;
  problem_statement: string;
  set_count: number;
  questions_per_set: number;
  points_per_question: number;
  include_general_question: boolean;
  time_limit_min: number;
  instructions?: string | null;
  /** A bank for one problem statement's teams (tracks); null = round-wide. */
  problem_statement_id?: number | null;
}

export type Stage = 'transcription' | 'scoring' | 'behaviour';

export interface EvaluationProgress {
  evaluation_id: string;
  stages: Stage[];
  total: number;
  counts: { queued?: number; running?: number; completed?: number; partial?: number; failed?: number };
  created_at: string;
  completed_at: string | null;
}

export interface MyInterview {
  round_status: 'upcoming' | 'live' | 'closed';
  ready: boolean;
  can_start: boolean;
  reason: string | null;
  status: string;
  completed_at: string | null;
  time_limit_min: number | null;
  questions: number | null;
  set_label: string | null;
}

export interface QuestionEdit {
  prompt?: string;
  rubric?: RubricLine[];
  topic?: string;
  category?: 'general' | 'problem';
  time_limit_sec?: number | null;
  followups?: string[];
  expected_updated_at?: string;
}

// The result is ZIOS's own JSON (docs 05); only the parts the result page reads are typed.
export interface Evidence { quote: string; start_ms?: number; end_ms?: number }
export interface Criterion {
  criterion_id: string; text: string; marks: number | null; max_marks: number;
  rationale?: string | null; coverage?: 'addressed' | 'partial' | 'not_addressed' | null; evidence?: Evidence[];
}
export interface TimelineEvent { kind: 'flag' | 'screenshot' | 'looking_away' | 'long_pause'; offset_ms: number | null; end_ms?: number; label?: string; signal?: string }
export interface ResultQuestion {
  question_id: string; position: number; prompt: string; category?: string; marks: number | null; max_marks: number;
  answered: boolean; criteria: Criterion[]; transcript?: string | null;
  transcript_quality?: { avg_confidence: number; low_confidence_ratio: number; check_audio: boolean } | null;
  timeline?: { duration_ms: number; approximate: boolean; events: TimelineEvent[] } | null;
}
export interface SummaryPoint { text: string; question_id: string; quote: { text: string; start_ms?: number; end_ms?: number } | null }
export interface InterviewResult {
  interview_id: string; set_label?: string; status: string;
  stages: Partial<Record<Stage, string>>;
  total: number | null; max_total: number | null;
  questions: ResultQuestion[];
  summary?: { overview: string; strengths: SummaryPoint[]; gaps: SummaryPoint[] } | null;
  cohort?: { size: number; percentile: number; set_size?: number | null; set_percentile?: number | null;
    set_averages?: { kit_id: string; set_label: string; size: number; average_percent: number }[] } | null;
  integrity?: { flags: { signal: string; occurred_at: string; disposition: string; summary?: string }[]; counts?: { total: number } };
  behaviour?: { questions: { question_id: string; metrics: Record<string, number | null>;
    reliability?: { level: string; reasons: string[]; affects: string[] } }[] } | null;
  reviewed_by_human?: boolean;
  media_expires_at?: string | null;
  media_expired?: boolean;
}
export interface ResultResponse {
  candidate: Candidate;
  result: InterviewResult | null;
  evaluation: { stages: Partial<Record<Stage, string>>; runs: { answers?: Record<string, { done: number; failed: number; total: number }> }[] } | null;
  notice: 'not_completed' | 'erased' | null;
}
export interface Media {
  unavailable?: string;
  data: { kind: string; question_id: string; url: string; duration_sec?: number }[];
  screenshots: { taken_at: string; url: string }[];
  media_expired?: boolean;
  media_expires_at?: string | null;
}

const base = (h: number, n: number) => `/hackathons/${h}/rounds/${n}/interview`;
/** ?ps=<id> picks one problem statement's bank (tracks); absent = the round-wide bank. */
const bank = (ps?: number | null) => (ps != null ? { ps } : {});

export const interviewsApi = {
  state: (h: number, n: number, ps?: number | null) => api.get<InterviewState>(base(h, n), { params: bank(ps) }),
  create: (h: number, n: number, data: NewAssessment) => api.post<Assessment>(base(h, n), data),
  addQuestion: (h: number, n: number, kit: string, data: QuestionEdit) =>
    api.post<{ question: Question }>(`${base(h, n)}/kits/${kit}/questions`, data),
  editQuestion: (h: number, n: number, kit: string, q: string, data: QuestionEdit) =>
    api.patch<{ question: Question }>(`${base(h, n)}/kits/${kit}/questions/${q}`, data),
  deleteQuestion: (h: number, n: number, kit: string, q: string) => api.delete(`${base(h, n)}/kits/${kit}/questions/${q}`),
  reorder: (h: number, n: number, kit: string, ids: string[]) =>
    api.post(`${base(h, n)}/kits/${kit}/reorder`, { question_ids: ids }),
  regenerateQuestion: (h: number, n: number, kit: string, q: string, instruction: string, expected?: string) =>
    api.post<{ question: Question; previous: Question }>(`${base(h, n)}/kits/${kit}/questions/${q}/regenerate`, {
      instruction: instruction || undefined, expected_updated_at: expected,
    }),
  regenerateSet: (h: number, n: number, kit: string, instruction: string) =>
    api.post<{ questions: Question[]; previous: Question[] }>(`${base(h, n)}/kits/${kit}/regenerate`, { instruction: instruction || undefined }),
  kitSettings: (h: number, n: number, kit: string, data: { time_limit_min?: number; screenshot_interval_sec?: number; narration_enabled?: boolean }) =>
    api.patch(`${base(h, n)}/kits/${kit}/settings`, data),
  publish: (h: number, n: number, ps?: number | null) =>
    api.post<{ assessment: Assessment; sets: QuestionSet[] }>(`${base(h, n)}/publish`, undefined, { params: bank(ps) }),
  candidates: (h: number, n: number, sync = false, ps?: number | null) =>
    api.get<{ assessment: Assessment | null; candidates: Candidate[] }>(`${base(h, n)}/candidates`, {
      params: { ...(sync ? { sync: true } : {}), ...bank(ps) },
    }),
  invite: (h: number, n: number, userIds?: number[], ps?: number | null) =>
    api.post<{ created: number; errors: { user_id: number; name: string; error: string }[] }>(
      `${base(h, n)}/invite`, { user_ids: userIds ?? null }, { params: bank(ps) }),
  reissue: (h: number, n: number, id: number) => api.post<Candidate>(`${base(h, n)}/invites/${id}/reissue`),
  cancel: (h: number, n: number, id: number) => api.post<Candidate>(`${base(h, n)}/invites/${id}/cancel`),
  credits: (h: number, n: number) =>
    api.get<{ test_mode: boolean; balance?: number; prices?: Record<string, number> }>(`${base(h, n)}/credits`),
  evaluate: (h: number, n: number, stages: Stage[], inviteIds?: number[], ps?: number | null) =>
    api.post<{ evaluation_id: string; queued: number; credits_charged: number; skipped: { name: string; reason: string }[] }>(
      `${base(h, n)}/evaluate`, { stages, invite_ids: inviteIds ?? null }, { params: bank(ps) }),
  evaluation: (h: number, n: number, ps?: number | null) =>
    api.get<EvaluationProgress | null>(`${base(h, n)}/evaluation`, { params: bank(ps) }),
  result: (h: number, n: number, id: number) => api.get<ResultResponse>(`${base(h, n)}/invites/${id}/result`),
  media: (h: number, n: number, id: number) => api.get<Media>(`${base(h, n)}/invites/${id}/media`),
  me: (h: number, n: number) => api.get<MyInterview>(`${base(h, n)}/me`),
  start: (h: number, n: number) => api.post<{ url: string }>(`${base(h, n)}/me/start`),
};
