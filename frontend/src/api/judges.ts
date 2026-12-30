import api from './client';

export interface JudgeProfile {
  username: string;
  email: string;
  must_change_password: boolean;
  has_password: boolean;
  full_name: string | null;
  designation: string | null;
  company: string | null;
  industry: string | null;
  experience: string | null;
  linkedin: string | null;
  bio: string | null;
  photo_path: string | null;
  areas: string[];
  judges_kind: 'tech' | 'non_tech' | 'both' | null;
  availability: string[];
  mobile: string | null;
  city: string | null;
  country: string | null;
  timezone: string | null;
  linked_orgs: string | null;
  show_public: boolean;
  whatsapp: boolean;
  pledge_signed_at: string | null;
  setup_done_at: string | null;
  checklist: Record<string, boolean>;
  area_choices: string[];
}

export type JudgeProfileInput = Partial<Omit<JudgeProfile, 'username' | 'email' | 'must_change_password' | 'has_password' |
  'photo_path' | 'pledge_signed_at' | 'setup_done_at' | 'checklist' | 'area_choices'>> & { pledge?: boolean; finish?: boolean };

/** One track a judge is assigned to (dashboard, Hackathons tab). */
export interface JudgeTrackCard {
  hackathon_id: number;
  hackathon_name: string;
  partner_name: string | null;
  track_id: number | null;
  track_name: string | null;
  start_date: string | null;
  end_date: string | null;
  judging_at: string | null;
  meet_url: string | null;
  ended: boolean;
  /** Finalist teams the judge scores. */
  teams: number;
  scored: number;
  /** How many teams win (prizes), 3 when not set. */
  winners: number;
  reports_open: boolean;
  reports_from: string | null;
}

export interface JudgeBrief {
  onboarding_at: string | null;
  onboarding_url: string | null;
  onboarding_note: string | null;
  statements_at: string | null;
  review_minutes: number;
  pitch_minutes: number;
  qa_minutes: number;
}

export interface JudgeDashboard {
  name: string;
  setup_done: boolean;
  checklist: Record<string, boolean>;
  /** The next track the judge is judging (not ended). */
  current: JudgeTrackCard | null;
  brief: JudgeBrief | null;
  assignments: JudgeTrackCard[];
}

export interface JudgeContest {
  id: number;
  name: string;
  partner_name: string | null;
  start_date: string | null;
  end_date: string | null;
  ended: boolean;
  tracks: JudgeTrackCard[];
}

export interface RubricBand { from: number; to: number; text: string }
export interface RubricCriterion { name: string; max: number; description?: string | null; bands?: RubricBand[] }
export interface JudgeRubric { criteria: RubricCriterion[]; total: number; custom: boolean }

export interface JudgeTeamRow {
  team_id: number;
  name: string;
  members: number;
  submission_id: number | null;
  ai_score: number | null;
  my_score: number | null;
}

export interface JudgeTeams {
  hackathon: { id: number; name: string; partner_name: string | null };
  track: { id: number; name: string } | null;
  tracks: { id: number; name: string }[];
  judging_at: string | null;
  meet_url: string | null;
  winners: number;
  reports_open: boolean;
  reports_from: string | null;
  count: number;
  teams: JudgeTeamRow[];
}

export interface JudgeTeamMember {
  user_id?: number;
  name: string; college: string | null; leader: boolean;
  course?: string | null; grad_year?: number | null; city?: string | null;
}

export interface JudgeTeam {
  hackathon: { id: number; name: string };
  track: { id: number; name: string } | null;
  team: { id: number; name: string; members: JudgeTeamMember[] };
  submission: {
    id: number; type: string; submission_url: string; github_url: string | null; ppt_url: string | null; round_number: number;
    submitted_at?: string | null;
  } | null;
  problem_statement?: { id: number; title: string; description: string | null } | null;
  work?: { id: number; round_number: number; type: string; title: string | null; ai_score: number | null; submitted_at: string | null; judged: boolean }[];
  report: {
    ai_score: number; verdict: string | null; categories: { name: string; score: number; max: number }[];
    strengths: string[]; improvements: string[]; flags: string[]; questions: string[]; summary: string | null;
  } | null;
  games?: { number: number; name: string; score: number | null;
    members: { user_id: number; score: number; played: boolean; games: { name: string; percent: number | null }[] }[] }[];
  interviews?: { user_id: number; round_number: number; title: string; status: string; scoring_status: string | null;
    total: number | null; max_total: number | null; flags: number | null; completed_at: string | null }[];
  rubric: JudgeRubric;
  mine: { score: number; marks: Record<string, number>; comment: string | null } | null;
}

export interface JudgeRubricPage {
  hackathon: { id: number; name: string } | null;
  track: { id: number; name: string } | null;
  tracks: { hackathon_id: number; hackathon_name: string; track_id: number | null; track_name: string | null }[];
  rubric: JudgeRubric;
  files: { kind: 'tech' | 'non_tech'; categories: { name: string; max: number }[] } | null;
}

export interface JudgingSetup {
  brief: JudgeBrief;
  finalists: number[];
  teams: { id: number; name: string; track_id: number | null }[];
  tracks: { id: number; name: string; rubric: RubricCriterion[] | null }[];
  default_rubric: RubricCriterion[];
}

export interface ReportContest {
  id: number;
  name: string;
  tracks: string[];
  start_date: string | null;
}

export interface ReportRow {
  submission_id: number;
  team_name: string;
  track_name: string | null;
  round_number: number;
  type: string;
  ai_score: number | null;
  verdict: string | null;
  my_mark: number | null;
  my_comment: string | null;
  rank: number | null;
  flags: string[];
  needs_review: boolean;
}

export interface JudgeReport {
  hackathon: { id: number; name: string; partner_name: string | null; start_date: string | null; end_date: string | null };
  tracks: string[];
  submissions: ReportRow[];
  scored_by_me: number;
  winners: { rank: number; team_name: string; track_name: string | null }[];
}

export interface ReportDetail {
  submission_id: number;
  team_name: string;
  track_name: string | null;
  type: string;
  submission_url: string;
  github_url: string | null;
  ppt_url: string | null;
  ai_score: number | null;
  verdict: string | null;
  categories: { name: string; score: number; max: number; percent: number | null }[];
  strengths: string[];
  improvements: string[];
  flags: string[];
  questions: string[];
  summary: string | null;
  my_mark: number | null;
  my_comment: string | null;
  rank: number | null;
}

export interface StaffJudge {
  id: number;
  user_id: number;
  username: string;
  email: string;
  name: string;
  designation: string | null;
  company: string | null;
  areas: string[];
  photo_path: string | null;
  mobile: string | null;
  linked_orgs: string | null;
  setup_done: boolean;
  track_id: number | null;
  track_name: string | null;
  status: 'interested' | 'confirmed';
  created_at: string | null;
}

export interface PublicJudge {
  name: string;
  designation: string | null;
  company: string | null;
  photo_path: string | null;
  tracks: string[];
}

/** Save a blob response as a file. */
export function saveBlob(data: Blob, filename: string) {
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const judgesApi = {
  me: () => api.get<JudgeProfile>('/judges/me'),
  update: (data: JudgeProfileInput) => api.put<JudgeProfile>('/judges/me', data),
  uploadPhoto: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api.post<JudgeProfile>('/judges/me/photo', form, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  removePhoto: () => api.delete<JudgeProfile>('/judges/me/photo'),
  tick: (key: string, done: boolean) => api.put<Record<string, boolean>>('/judges/me/checklist', { key, done }),
  dashboard: () => api.get<JudgeDashboard>('/judges/me/dashboard'),
  contests: () => api.get<JudgeContest[]>('/judges/me/hackathons'),
  teams: (hackathonId: number, trackId?: number | null) =>
    api.get<JudgeTeams>(`/judges/me/hackathons/${hackathonId}/teams`, { params: trackId ? { track_id: trackId } : {} }),
  team: (hackathonId: number, teamId: number) => api.get<JudgeTeam>(`/judges/me/hackathons/${hackathonId}/teams/${teamId}`),
  /** The team's AI report or problem statement as a PDF (shown inline on the team page). */
  teamPdf: (hackathonId: number, teamId: number, which: 'report' | 'statement') =>
    api.get<Blob>(`/judges/me/hackathons/${hackathonId}/teams/${teamId}/${which}.pdf`, { responseType: 'blob' }),
  score: (hackathonId: number, teamId: number, marks: Record<string, number>, comment: string) =>
    api.put<{ score: number; marks: Record<string, number>; comment: string | null }>(
      `/judges/me/hackathons/${hackathonId}/teams/${teamId}/score`, { marks, comment }),
  rubric: (hackathonId?: number, trackId?: number | null) =>
    api.get<JudgeRubricPage>('/judges/me/rubric', { params: { ...(hackathonId ? { hackathon_id: hackathonId } : {}), ...(trackId ? { track_id: trackId } : {}) } }),
  reportContests: () => api.get<ReportContest[]>('/judges/me/reports'),
  report: (hackathonId: number) => api.get<JudgeReport>(`/judges/me/reports/${hackathonId}`),
  reportDetail: (hackathonId: number, submissionId: number) =>
    api.get<ReportDetail>(`/judges/me/reports/${hackathonId}/submissions/${submissionId}`),
  exportScores: (hackathonId: number) =>
    api.get<Blob>(`/judges/me/reports/${hackathonId}/export.csv`, { responseType: 'blob' }),
  certificates: () => api.get<{ hackathon_id: number; name: string; date: string | null }[]>('/judges/me/certificates'),
  certificate: (hackathonId: number) =>
    api.get<Blob>(`/judges/me/certificates/${hackathonId}.pdf`, { responseType: 'blob' }),
  logoutAll: () => api.post('/auth/me/logout-all'),

  // organisers
  list: (hackathonId: number) => api.get<StaffJudge[]>(`/hackathons/${hackathonId}/judges`),
  add: (hackathonId: number, login: string, trackId: number | null) =>
    api.post<StaffJudge>(`/hackathons/${hackathonId}/judges`, { login, track_id: trackId }),
  change: (hackathonId: number, id: number, data: { status?: string; track_id?: number | null }) =>
    api.put<StaffJudge>(`/hackathons/${hackathonId}/judges/${id}`, data),
  remove: (hackathonId: number, id: number) => api.delete(`/hackathons/${hackathonId}/judges/${id}`),
  setup: (hackathonId: number) => api.get<JudgingSetup>(`/hackathons/${hackathonId}/judging`),
  saveSetup: (hackathonId: number, data: Partial<JudgeBrief> & { finalists?: number[] }) =>
    api.put<JudgingSetup>(`/hackathons/${hackathonId}/judging`, data),
  saveRubric: (hackathonId: number, trackId: number, criteria: RubricCriterion[] | null) =>
    api.put<JudgingSetup>(`/hackathons/${hackathonId}/judging/tracks/${trackId}/rubric`, { criteria }),
};
