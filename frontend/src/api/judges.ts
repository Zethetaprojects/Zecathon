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

export interface JudgeSession {
  hackathon_id: number;
  hackathon_name: string;
  partner_name: string | null;
  track_id: number | null;
  track_name: string | null;
  judging_at: string | null;
  meet_url: string | null;
  teams: number;
  reports_from: string | null;
  reports_ready: boolean;
}

export interface JudgeContestRow {
  hackathon_id: number;
  hackathon_name: string;
  track_id: number | null;
  track_name: string | null;
  status: 'confirmed' | 'interested' | 'completed';
  date: string | null;
  scored: number;
}

export interface OpenTrack {
  hackathon_id: number;
  hackathon_name: string;
  track_id: number;
  track_name: string;
  date: string | null;
  areas: string[];
}

export interface JudgeDashboard {
  name: string;
  setup_done: boolean;
  checklist: Record<string, boolean>;
  next_session: JudgeSession | null;
  sessions: JudgeSession[];
  contests: JudgeContestRow[];
  open_for_you: OpenTrack[];
  /** False when nothing matched the judge's expertise and open_for_you lists every open track. */
  open_matched: boolean;
  /** The next upcoming contest, for the top card before a session is booked. */
  next_contest: { hackathon_id: number; name: string; partner_name: string | null; start_date: string | null; end_date: string | null; judging_at: string | null; tracks: number } | null;
}

export interface JudgeContest {
  id: number;
  name: string;
  partner_name: string | null;
  start_date: string | null;
  end_date: string | null;
  judging_at: string | null;
  ended: boolean;
  pinned: boolean;
  status: 'interested' | 'confirmed' | null;
  tracks: { id: number; name: string; label: string | null; areas: string[]; match: boolean; status: 'interested' | 'confirmed' | null }[];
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
  interest: (hackathonId: number, trackId: number | null) =>
    api.post('/judges/me/interest', { hackathon_id: hackathonId, track_id: trackId }),
  withdraw: (hackathonId: number, trackId: number | null) =>
    api.delete('/judges/me/interest', { params: { hackathon_id: hackathonId, ...(trackId ? { track_id: trackId } : {}) } }),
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
};
