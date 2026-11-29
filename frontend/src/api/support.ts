import api from './client';
import { SupportMessage } from '../types';

export const supportApi = {
  /** Public: anyone can send a support message (signed-in users get their token attached). */
  sendMessage: (data: { email: string; message: string }) => api.post('/support/messages', data),
  // Staff only
  list: (includeResolved = false) =>
    api.get<SupportMessage[]>('/support/messages', { params: { include_resolved: includeResolved } }),
  resolve: (id: number, resolved = true) =>
    api.put<SupportMessage>(`/support/messages/${id}/resolve`, null, { params: { resolved } }),
};
