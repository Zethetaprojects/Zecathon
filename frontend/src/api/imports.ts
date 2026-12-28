import api from './client';

export type ImportSource = 'unstop' | 'devfolio';

export interface ImportSummary {
  rows: number;
  created: number;
  added: number;
  already: number;
  errors: number;
  teams: number;
  email_pending: number;
  email_sent: number;
  email_failed: number;
}

export interface ImportRow {
  row: number;
  email: string | null;
  name: string | null;
  team: string | null;
  outcome: 'created' | 'added' | 'already' | 'error';
  message: string | null;
  email_status: 'none' | 'pending' | 'sending' | 'sent' | 'failed';
  email_error: string | null;
  sent_at: string | null;
}

export interface ImportResult {
  id?: number;
  columns: Record<string, string>;
  summary: ImportSummary;
  rows: ImportRow[];
}

export interface ImportListItem {
  id: number;
  source: ImportSource;
  source_label: string;
  filename: string | null;
  created_at: string;
  send_email: boolean;
  summary: ImportSummary;
}

export interface ImportTemplate {
  subject: string;
  body: string;
  placeholders: string[];
  source_label: string;
  email_enabled: boolean;
  sender: string;
}

const form = (source: ImportSource, file: File, extra: Record<string, string> = {}) => {
  const f = new FormData();
  f.append('source', source);
  f.append('file', file);
  Object.entries(extra).forEach(([k, v]) => f.append(k, v));
  return f;
};

export const importsApi = {
  template: (hackathonId: number, source: ImportSource) =>
    api.get<ImportTemplate>(`/hackathons/${hackathonId}/imports/template`, { params: { source } }),
  preview: (hackathonId: number, source: ImportSource, file: File) =>
    api.post<ImportResult>(`/hackathons/${hackathonId}/imports/preview`, form(source, file)),
  create: (hackathonId: number, source: ImportSource, file: File, opts: { sendEmail: boolean; subject: string; body: string }) =>
    api.post<ImportResult>(`/hackathons/${hackathonId}/imports`, form(source, file, {
      send_email: String(opts.sendEmail), subject: opts.subject, body: opts.body,
    })),
  list: (hackathonId: number) => api.get<ImportListItem[]>(`/hackathons/${hackathonId}/imports`),
  get: (hackathonId: number, importId: number) =>
    api.get<ImportListItem & { rows: ImportRow[] }>(`/hackathons/${hackathonId}/imports/${importId}`),
  resendFailed: (hackathonId: number, importId: number) =>
    api.post<{ queued: number }>(`/hackathons/${hackathonId}/imports/${importId}/resend-failed`),
};
