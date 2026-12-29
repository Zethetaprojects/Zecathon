import api from './client';
import { Hackathon, ProblemStatement, PublicStats, Rubric, WorklensGuide } from '../types';

export const hackathonsApi = {
  list: () => api.get<Hackathon[]>('/hackathons'),
  publicList: () => api.get<Hackathon[]>('/hackathons/public'),
  publicStats: () => api.get<PublicStats>('/hackathons/public/stats'),
  create: (data: Partial<Hackathon>) => api.post<Hackathon>('/hackathons', data),
  get: (id: number) => api.get<Hackathon>(`/hackathons/${id}`),
  /** No login needed: what anyone may see (no teams or scores). */
  publicGet: (id: number) => api.get<Hackathon>(`/hackathons/public/${id}`),
  publicGetByPartner: (partnerSlug: string, partnerNumber: number) =>
    api.get<Hackathon>(`/hackathons/public/partner/${encodeURIComponent(partnerSlug)}/${partnerNumber}`),
  uploadPartnerLogo: (id: number, data: FormData) =>
    api.post<Hackathon>(`/hackathons/${id}/partner-logo`, data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  update: (id: number, data: Partial<Omit<Hackathon, 'rubric'>> & { rubric?: Partial<Rubric> | null }) =>
    api.put<Hackathon>(`/hackathons/${id}`, data),
  delete: (id: number) => api.delete(`/hackathons/${id}`),
  /** Staff: pin to (or unpin from) the top of the hackathon lists. */
  pin: (id: number, pinned: boolean) => api.put<{ id: number; pinned: boolean }>(`/hackathons/${id}/pin`, { pinned }),
  uploadBanner: (id: number, data: FormData) =>
    api.post<Hackathon>(`/hackathons/${id}/banner`, data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
};

export const problemStatementsApi = {
  upload: (hackathonId: number, data: FormData) =>
    api.post<ProblemStatement>(`/hackathons/${hackathonId}/problem-statements`, data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  /** Only allowed before any team has submitted to the statement (409 otherwise). */
  update: (id: number, data: FormData) =>
    api.put<ProblemStatement>(`/problem-statements/${id}`, data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  delete: (id: number) => api.delete(`/problem-statements/${id}`),
  /** Organisers: notes that make WorkLens mark on this statement's rubric. */
  worklensGuide: (id: number) => api.get<WorklensGuide>(`/problem-statements/${id}/worklens-guide`),
  saveWorklensGuide: (id: number, guide: WorklensGuide) =>
    api.put<WorklensGuide>(`/problem-statements/${id}/worklens-guide`, guide),
};
