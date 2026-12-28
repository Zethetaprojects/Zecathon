import api from './client';
import { Team, Submission, Evaluation } from '../types';

export const teamsApi = {
  list: (hackathonId: number) => api.get<Team[]>(`/teams?hackathon_id=${hackathonId}`),
  /** Registering for a hackathon: participants pick the team's track here when the hackathon has tracks. */
  create: (hackathonId: number, name: string, trackId?: number | null) =>
    api.post<Team>('/teams', { hackathon_id: hackathonId, name, track_id: trackId ?? null }),
  join: (teamId: number) => api.post<Team>(`/teams/${teamId}/join`),
  joinByCode: (code: string) => api.post<Team>('/teams/join-by-code', { code }),
  addMember: (teamId: number, username: string) =>
    api.post<Team>(`/teams/${teamId}/members`, { username }),
  updateMember: (teamId: number, memberId: number, role: string) =>
    api.patch<Team>(`/teams/${teamId}/members/${memberId}`, { role }),
  removeMember: (teamId: number, memberId: number) =>
    api.delete<Team>(`/teams/${teamId}/members/${memberId}`),
  delete: (teamId: number) => api.delete(`/teams/${teamId}`),
};

export const submissionsApi = {
  create: (data: FormData) =>
    api.post<Submission>('/submissions', data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  get: (id: number) => api.get<Submission>(`/submissions/${id}`),
  listByTeam: (teamId: number) => api.get<Submission[]>(`/submissions?team_id=${teamId}`),
  /** Organisers only: remove a submission so the team can submit again. */
  remove: (id: number) => api.delete(`/submissions/${id}`),
  /** All submissions (with evaluations) in a hackathon; organisers and judges only. */
  listByHackathon: (hackathonId: number) => api.get<Submission[]>(`/submissions/hackathon/${hackathonId}`),
  evaluateTech: (id: number) => api.post<Evaluation>(`/evaluate/tech/${id}`),
  evaluateNonTech: (id: number) => api.post<Evaluation>(`/evaluate/non-tech/${id}`),
  retryTech: (id: number) => api.post<Evaluation>(`/evaluate/tech/${id}/retry`),
  retryNonTech: (id: number) => api.post<Evaluation>(`/evaluate/non-tech/${id}/retry`),
  /** Organisers: score a submission with ZeTheta WorkLens (in the background). */
  runWorklens: (id: number) => api.post<{ queued: number[] }>(`/submissions/${id}/worklens`),
  /** Organisers: WorkLens for every submission without a finished report (optionally one round). */
  runWorklensAll: (hackathonId: number, roundNumber?: number) =>
    api.post<{ queued: number[]; skipped: number }>(`/submissions/hackathon/${hackathonId}/worklens`, null, {
      params: roundNumber ? { round_number: roundNumber } : {},
    }),
  /** Organisers: copy a finished WorkLens report to the members' ZeTheta accounts again. */
  resendWorklens: (id: number) => api.post<{ outcome: string }>(`/submissions/${id}/worklens/zetheta`),
};
