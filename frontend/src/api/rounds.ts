import api from './client';
import { AttemptRule, Evaluation, GameProgress, GameRoundScores, HackathonRound, JudgeScore, RoundKind, RoundStatus } from '../types';

export interface RoundSettings {
  name?: string | null;
  instructions?: string | null;
  submission_deadline?: string | null;
  judge_weight?: number;
  published?: boolean;
  results_published?: boolean;
  kind?: RoundKind;
  game_slugs?: string[];
  opens_at?: string | null;
  attempt_rule?: AttemptRule;
  track_ids?: number[] | null;
  track_games?: Record<string, string[]>;
  open_to?: 'shortlist' | 'everyone';
  game_settings?: Record<string, Record<string, number>>;
}

export const roundsApi = {
  list: (hackathonId: number) => api.get<HackathonRound[]>(`/hackathons/${hackathonId}/rounds`),
  publicList: (hackathonId: number) => api.get<HackathonRound[]>(`/hackathons/public/${hackathonId}/rounds`),
  myStatus: (hackathonId: number) => api.get<RoundStatus>(`/hackathons/${hackathonId}/rounds/my-status`),
  add: (hackathonId: number, data: RoundSettings) => api.post<HackathonRound>(`/hackathons/${hackathonId}/rounds`, data),
  update: (hackathonId: number, number: number, data: RoundSettings) =>
    api.put<HackathonRound>(`/hackathons/${hackathonId}/rounds/${number}`, data),
  remove: (hackathonId: number, number: number) => api.delete(`/hackathons/${hackathonId}/rounds/${number}`),
  gameScores: (hackathonId: number, number: number) =>
    api.get<GameRoundScores>(`/hackathons/${hackathonId}/rounds/${number}/game-scores`),
  myGameProgress: (hackathonId: number, number: number) =>
    api.get<GameProgress>(`/hackathons/${hackathonId}/rounds/${number}/my-game-progress`),
  setShortlist: (hackathonId: number, number: number, teamIds: number[]) =>
    api.put<HackathonRound>(`/hackathons/${hackathonId}/rounds/${number}/shortlist`, { team_ids: teamIds }),
};

export const judgeApi = {
  list: (submissionId: number) => api.get<JudgeScore[]>(`/submissions/${submissionId}/judge-scores`),
  set: (submissionId: number, score: number, comment?: string) =>
    api.put<JudgeScore>(`/submissions/${submissionId}/judge-score`, { score, comment: comment || null }),
  remove: (submissionId: number) => api.delete(`/submissions/${submissionId}/judge-score`),
  /** Record that a flagged score was checked; clears the "needs review" flag. */
  resolveReview: (submissionId: number, note: string) =>
    api.put<Evaluation>(`/submissions/${submissionId}/review`, { note }),
  reopenReview: (submissionId: number) => api.delete<Evaluation>(`/submissions/${submissionId}/review`),
};
