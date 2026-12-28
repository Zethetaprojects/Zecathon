import api from './client';
import { MyTrack, Track } from '../types';

export interface TrackInput {
  name: string;
  label?: string | null;
  description?: string | null;
  sort_order?: number;
  areas?: string[];
  judging_at?: string | null;
  meet_url?: string | null;
}

/** Expertise areas judges pick from; tracks list the ones they need. */
export const JUDGE_AREAS = [
  'Investing & markets', 'Banking & payments', 'Risk & fraud', 'HR & talent', 'Marketing & strategy',
  'HealthTech', 'Software engineering', 'Data & AI', 'Product & design', 'Entrepreneurship',
];

export interface TrackStatRow {
  track_id: number | null;
  name: string;
  label: string | null;
  teams: number;
  participants: number;
  solo_teams: number;
  new_7d: number;
  share: number;
  /** Teams that picked this track each day (matches TrackStats.days). */
  daily: number[];
}
export interface TrackStats {
  days: string[];
  total_teams: number;
  total_participants: number;
  tracks: TrackStatRow[];
  no_track: TrackStatRow;
}

export const tracksApi = {
  /** Organisers: how teams split across the tracks, and picks per day. */
  stats: (hackathonId: number, days = 14) => api.get<TrackStats>(`/hackathons/${hackathonId}/track-stats?days=${days}`),
  list: (hackathonId: number) => api.get<Track[]>(`/hackathons/${hackathonId}/tracks`),
  add: (hackathonId: number, data: TrackInput) => api.post<Track>(`/hackathons/${hackathonId}/tracks`, data),
  update: (hackathonId: number, trackId: number, data: TrackInput) =>
    api.put<Track>(`/hackathons/${hackathonId}/tracks/${trackId}`, data),
  remove: (hackathonId: number, trackId: number) => api.delete(`/hackathons/${hackathonId}/tracks/${trackId}`),
  setDeadline: (hackathonId: number, trackDeadline: string | null) =>
    api.put(`/hackathons/${hackathonId}/track-settings`, { track_deadline: trackDeadline }),
  /** The final judging session for the whole hackathon. */
  setJudging: (hackathonId: number, judgingAt: string | null, meetUrl: string | null) =>
    api.put(`/hackathons/${hackathonId}/track-settings`, { judging_at: judgingAt, judging_meet_url: meetUrl }),
  mine: (hackathonId: number) => api.get<MyTrack>(`/hackathons/${hackathonId}/my-track`),
  /** A team member (until the track locks) or an organiser (any time). */
  setTeamTrack: (teamId: number, trackId: number | null) =>
    api.put<{ team_id: number; track_id: number | null }>(`/teams/${teamId}/track`, { track_id: trackId }),
};
