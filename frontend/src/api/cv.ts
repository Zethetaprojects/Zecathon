import api from './client';
import { User } from '../types';

// CVs are private: they are fetched with the login token and opened from memory,
// never through a public link.
export const cvApi = {
  upload: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api.put<User>('/me/cv', form, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  remove: () => api.delete<User>('/me/cv'),
  /** Open someone's CV in a new tab (PDF) or download it (Word). */
  open: async (userId: number, filename = 'cv') => {
    const tab = window.open('', '_blank');
    try {
      const res = await api.get<Blob>(`/users/${userId}/cv`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      if (res.data.type === 'application/pdf' && tab) {
        tab.location.href = url;
      } else {
        tab?.close();
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      tab?.close();
      throw err;
    }
  },
};
