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
  /** Whether this visitor may play now (games open for everyone on the event's first day). */
  access: () => api.get<{ open: boolean; opens_at: string }>('/games/access'),
  // Staff only
  forUser: (userId: number) => api.get<PlayerGames>(`/games/users/${userId}`),
  adminList: () => api.get<GameAdmin[]>('/games/admin/games'),
  adminUpdate: (slug: string, data: Partial<Omit<GameAdmin, 'slug' | 'id' | 'available'>>) =>
    api.put<GameAdmin>(`/games/admin/games/${slug}`, data),
  voidAttempt: (attemptId: number, voided: boolean, reason?: string) =>
    api.put<GameAttempt>(`/games/attempts/${attemptId}/void`, { voided, reason }),
  /** Start a game for a live hackathon game round; returns the URL to send the player to. */
  launch: (hackathonId: number, round: number, game: string) =>
    api.post<{ url: string; launch_id: string; expires_at: string }>('/games/launch', { hackathon_id: hackathonId, round, game }),
  issueApiKey: (slug: string) => api.post<{ api_key: string; hint: string }>(`/games/admin/games/${slug}/api-key`),
  issueEventsKey: (slug: string) => api.post<{ events_key: string; hint: string }>(`/games/admin/games/${slug}/events-key`),
  setHackathonSettings: (hackathonId: number, data: HackathonGameSettings) =>
    api.put<HackathonGameSettings>(`/games/hackathons/${hackathonId}/settings`, data),
  // Staff, and this hackathon's organisers and judges
  hackathonTeams: (hackathonId: number) => api.get<HackathonGameScores>(`/games/hackathons/${hackathonId}/teams`),
};
