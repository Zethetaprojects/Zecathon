import api from './client';

export interface ParticipantProfile {
  username: string;
  email: string;
  full_name: string | null;
  mobile: string | null;
  college: string | null;
  course: string | null;
  grad_year: number | null;
  city: string | null;
  photo_path: string | null;
  interests: string[];
  skills: string[];
  linkedin: string | null;
  github: string | null;
  recruiter_visible: boolean;
  whatsapp: boolean;
  setup_done_at: string | null;
  setup_skipped_at: string | null;
  has_cv: boolean;
  cv_filename: string | null;
  cv_uploaded_at: string | null;
  interest_choices: string[];
  skill_choices: string[];
  course_choices: string[];
}

export type ParticipantProfileInput = Partial<Pick<ParticipantProfile,
  'full_name' | 'mobile' | 'college' | 'course' | 'grad_year' | 'city' | 'interests' | 'skills' | 'linkedin' | 'github' |
  'recruiter_visible' | 'whatsapp'>> & { finish?: boolean; skip?: boolean };

export interface TeamMate {
  user_id: number;
  name: string;
  initials: string;
  role: string;
  joined_at: string | null;
  has_cv: boolean;
  is_me: boolean;
}

/** A contest the participant is registered for (they're in a team). */
export interface MyContest {
  hackathon: {
    id: number;
    name: string;
    partner_name: string | null;
    partner_slug: string | null;
    partner_number: number | null;
    start_date: string | null;
    end_date: string | null;
    submission_deadline: string | null;
    judging_at: string | null;
    max_team_members: number | null;
    prize_pool: string | null;
    prizes: string[];
    track_count: number;
    rubric: { tech?: Record<string, number>; non_tech?: Record<string, number> } | null;
  };
  team: { id: number; name: string; join_code: string | null; members: TeamMate[] };
  track: { id: number; name: string; label: string | null; number: number; judging_at: string | null } | null;
  submission_count: number;
}

export const participantsApi = {
  me: () => api.get<ParticipantProfile>('/participants/me'),
  update: (data: ParticipantProfileInput) => api.put<ParticipantProfile>('/participants/me', data),
  uploadPhoto: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api.post<ParticipantProfile>('/participants/me/photo', form, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  contests: () => api.get<MyContest[]>('/participants/contests'),
};
