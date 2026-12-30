import api from './client';
import { Permissions, User, UserRole } from '../types';

export const authApi = {
  /** Employers on ZeTheta: the question (ZeTheta's wording) and the user's answer. */
  employerSharing: () =>
    api.get<{ version: string; questions: { key: string; label: string }[]; answer: boolean | null; answered_at: string | null;
      zetheta_linked: boolean; recorded_on_zetheta: boolean }>('/auth/me/employer-sharing'),
  setEmployerSharing: (share: boolean) => api.put('/auth/me/employer-sharing', { share }),
  login: (data: { username: string; password: string }) => {
    const form = new URLSearchParams();
    form.append('username', data.username);
    form.append('password', data.password);
    return api.post<{ access_token: string; token_type: string }>('/auth/login', form, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
  },
  me: () => api.get<User>('/auth/me'),
  myPermissions: () => api.get<{ role: UserRole; permissions: Permissions }>('/auth/me/permissions'),
  acceptTerms: () => api.post<User>('/auth/me/accept-terms'),
  giveConsent: (version: string, accepted: string[]) => api.post<User>('/auth/me/consent', { version, accepted }),
  changePassword: (current_password: string, new_password: string) =>
    api.put<User>('/auth/me/password', { current_password, new_password }),

  // Sign in with ZeTheta. Starting a sign-in is a full-page navigation to
  // /api/auth/zetheta/start; these are the XHR parts of the flow.
  /** Sign out everywhere: tokens issued before now stop working. */
  logoutAll: () => api.post('/auth/me/logout-all'),
  zethetaConfig: () => api.get<{ enabled: boolean }>('/auth/zetheta/config'),
  zethetaExchange: (code: string) =>
    api.post<{ access_token: string; token_type: string }>('/auth/zetheta/exchange', { code }),
  /** Signed-in users connecting their ZeTheta account; returns the URL to send the browser to. */
  zethetaLinkStart: () => api.post<{ url: string }>('/auth/zetheta/link-start'),
};

/** Full-page navigation into the ZeTheta sign-in flow. */
export function startZethetaSignIn(next = '/dashboard', prompt?: 'create' | 'login') {
  const params = new URLSearchParams({ next });
  if (prompt) params.set('prompt', prompt);
  window.location.href = `/api/auth/zetheta/start?${params.toString()}`;
}
