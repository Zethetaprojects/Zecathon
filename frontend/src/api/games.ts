import api from './client';
import { Game, GameAdmin, GameAttempt, HackathonGameScores, PlayerGames } from '../types';

export interface HackathonGameSettings {
  enabled: boolean;
  slugs: string[];
  window_start?: string | null;
  window_end?: string | null;
}

export const gamesApi = {
  list: () => api.get<Game[]>('/games'),
  mine: () => api.get<PlayerGames>('/games/me'),
  // Staff only
  forUser: (userId: number) => api.get<PlayerGames>(`/games/users/${userId}`),
  adminList: () => api.get<GameAdmin[]>('/games/admin/games'),
  adminUpdate: (slug: string, data: Partial<Omit<GameAdmin, 'slug' | 'id' | 'available'>>) =>
    api.put<GameAdmin>(`/games/admin/games/${slug}`, data),
  voidAttempt: (attemptId: number, voided: boolean, reason?: string) =>
    api.put<GameAttempt>(`/games/attempts/${attemptId}/void`, { voided, reason }),
  setHackathonSettings: (hackathonId: number, data: HackathonGameSettings) =>
    api.put<HackathonGameSettings>(`/games/hackathons/${hackathonId}/settings`, data),
  // Staff, and this hackathon's organisers and judges
  hackathonTeams: (hackathonId: number) => api.get<HackathonGameScores>(`/games/hackathons/${hackathonId}/teams`),
};
