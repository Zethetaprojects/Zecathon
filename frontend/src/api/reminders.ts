import api from './client';

export type ReminderSegment = 'no_team' | 'no_track_leader' | 'no_track_member';

export interface ReminderStep {
  key: string;
  label: string;
  send_at: string;
  ends_at: string | null;
  state: 'upcoming' | 'open' | 'ended';
  enabled: boolean;
  changed_at: string | null;
  subjects: { no_team: string; no_track: string };
  sent: number;
  failed: number;
  sending: number;
  registered_since: number;
  clicks: number;
}

export interface ReminderOverview {
  contest: { id: number | null; name: string | null; registration_closes: string | null };
  email_enabled: boolean;
  sender: string;
  sender_running: boolean;
  audience: { no_team: number; no_track: number };
  unsubscribed: number;
  marketing_no: number;
  steps: ReminderStep[];
}

export interface ReminderPreview {
  subject: string;
  body: string;
  html: string;
  from: string;
}

export const remindersApi = {
  overview: () => api.get<ReminderOverview>('/reminders'),
  preview: (key: string, segment: ReminderSegment) => api.get<ReminderPreview>(`/reminders/${key}/preview`, { params: { segment } }),
  setEnabled: (key: string, enabled: boolean) => api.put(`/reminders/${key}`, { enabled }),
  test: (key: string, segment: ReminderSegment) => api.post<{ sent_to: string }>(`/reminders/${key}/test`, { segment }),
};
