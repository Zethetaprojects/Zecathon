import api from './client';
import { MyTrack, Track } from '../types';

export interface TrackInput {
  name: string;
  label?: string | null;
  description?: string | null;
  sort_order?: number;
}

export const tracksApi = {
  list: (hackathonId: number) => api.get<Track[]>(`/hackathons/${hackathonId}/tracks`),
  add: (hackathonId: number, data: TrackInput) => api.post<Track>(`/hackathons/${hackathonId}/tracks`, data),
  update: (hackathonId: number, trackId: number, data: TrackInput) =>
    api.put<Track>(`/hackathons/${hackathonId}/tracks/${trackId}`, data),
  remove: (hackathonId: number, trackId: number) => api.delete(`/hackathons/${hackathonId}/tracks/${trackId}`),
  setDeadline: (hackathonId: number, trackDeadline: string | null) =>
    api.put(`/hackathons/${hackathonId}/track-settings`, { track_deadline: trackDeadline }),
  mine: (hackathonId: number) => api.get<MyTrack>(`/hackathons/${hackathonId}/my-track`),
  /** A team member (until the track locks) or an organiser (any time). */
  setTeamTrack: (teamId: number, trackId: number | null) =>
    api.put<{ team_id: number; track_id: number | null }>(`/teams/${teamId}/track`, { track_id: trackId }),
};
