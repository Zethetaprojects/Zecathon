import api from './client';

export interface SignupLink {
  id: number;
  slug: string;
  name: string;
  hackathon_id: number | null;
  hackathon_name: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  valid_from: string | null;
  valid_to: string | null;
  is_active: boolean;
  live: boolean;
  created_at: string | null;
  clicks: number;
  clicks_7d: number;
  signups: number;
  registered: number;
  teams: number;
}

export interface SignupLinkFields {
  name?: string;
  slug?: string;
  hackathon_id?: number | null;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  valid_from?: string;
  valid_to?: string;
  is_active?: boolean;
}

export const signupLinksApi = {
  /** Public: a visit to /join/<slug>. Sets the 30-day cookie; says which contest to open. */
  click: (slug: string, data: { referrer?: string; utm_source?: string; utm_medium?: string; utm_campaign?: string }) =>
    api.post<{ hackathon_id: number | null; utm: Record<string, string> }>(`/signup-links/${encodeURIComponent(slug)}/click`, data),
  // Admin
  list: () => api.get<SignupLink[]>('/signup-links'),
  create: (data: SignupLinkFields) => api.post<SignupLink>('/signup-links', data),
  bulk: (data: SignupLinkFields & { names: string[]; name_template: string }) => api.post<SignupLink[]>('/signup-links/bulk', data),
  update: (id: number, data: SignupLinkFields) => api.patch<SignupLink>(`/signup-links/${id}`, data),
  remove: (id: number) => api.delete(`/signup-links/${id}`),
  signupsCsv: (id: number) => api.get<Blob>(`/signup-links/${id}/signups.csv`, { responseType: 'blob' }),
};
