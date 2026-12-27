import api from './client';
import { LeaderboardEntry } from '../types';

/** Organiser-only rules for picking winners (backend app/services/winners.py). */
export interface WinnerRules {
  one_per_college_tracks: number[];
  pedigree_tracks: number[];
  places?: number | null;
}

export interface WinnerRow {
  team_id: number;
  team_name: string;
  rank: number;
  score: number;
  percentage: number;
  colleges: string[];
  missing_college: boolean;
  pedigree: boolean;
  place?: number;
  reason?: string;
}

export interface TrackWinners {
  track_id: number;
  track_name: string;
  rules: ('one_per_college' | 'pedigree_first')[];
  winners: WinnerRow[];
  skipped: WinnerRow[];
  teams_ranked: number;
  missing_college: number;
}

export const leaderboardApi = {
  /** Without a round, the latest round that has scores. */
  get: (hackathonId: number, round?: number) =>
    api.get<LeaderboardEntry[]>(`/leaderboard/${hackathonId}`, { params: round ? { round } : undefined }),
  getPublic: (hackathonId: number, round?: number) =>
    api.get<LeaderboardEntry[]>(`/leaderboard/public/${hackathonId}`, { params: round ? { round } : undefined }),
  winners: (hackathonId: number) =>
    api.get<{ round_number: number; places: number; tracks: TrackWinners[] }>(`/leaderboard/${hackathonId}/winners`),
  winnerRules: (hackathonId: number) => api.get<WinnerRules>(`/leaderboard/${hackathonId}/winner-rules`),
  setWinnerRules: (hackathonId: number, rules: WinnerRules) =>
    api.put<WinnerRules>(`/leaderboard/${hackathonId}/winner-rules`, rules),
};
