import { useCallback, useEffect, useMemo, useState } from 'react';
import { ImportListItem, ImportResult, ImportRow, ImportSource, ImportTemplate, importsApi } from '../api/imports';
import { useConfirm } from '../hooks/useConfirm';
import { formatError } from '../utils/formatError';

const SOURCES: { id: ImportSource; label: string; hint: string }[] = [
  { id: 'unstop', label: 'Unstop', hint: 'Registrations export from Unstop (Excel or CSV)' },
  { id: 'devfolio', label: 'Devfolio', hint: 'Participants / teams export from Devfolio (CSV or Excel)' },
];
// Google Workspace sends about 2,000 emails a day from one account.
const DAILY_LIMIT = 2000;

const OUTCOME: Record<ImportRow['outcome'], { label: string; cls: string }> = {
  created: { label: 'New account', cls: 'text-neon-cyan' },
  added: { label: 'Existing account', cls: 'text-emerald-300' },
  already: { label: 'Already registered', cls: 'text-slate-400' },
  error: { label: 'Problem', cls: 'text-neon-pink' },
};
const FIELD_LABEL: Record<string, string> = {
  email: 'Email', name: 'Name', first_name: 'First name', last_name: 'Last name', team_id: 'Team id', team_name: 'Team name',
  role: 'Leader / member', mobile: 'Mobile', college: 'College', course: 'Course', grad_year: 'Graduation year', city: 'City',
};

function Chip({ n, label, cls = 'text-white' }: { n: number; label: string; cls?: string }) {
  return (
    <div className="rounded-lg border border-white/10 bg-white/[.03] px-3 py-2 min-w-[110px]">
      <b className={`block text-lg ${cls}`}>{n}</b>
      <span className="text-[11px] text-slate-400">{label}</span>
    </div>
  );
}

function RowsTable({ rows }: { rows: ImportRow[] }) {
  const [problemsOnly, setProblemsOnly] = useState(false);
  const shown = (problemsOnly ? rows.filter((r) => r.outcome === 'error' || r.email_status === 'failed') : rows).slice(0, 500);
  return (
    <div>
      <label className="flex items-center gap-2 text-xs text-slate-400 mb-2">
        <input type="checkbox" checked={problemsOnly} onChange={(e) => setProblemsOnly(e.target.checked)} />
        Only problems
      </label>
      <div className="max-h-80 overflow-auto rounded border border-white/10">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-[#10121a] text-slate-400">
            <tr>
              <th className="text-left px-2 py-1.5">Row</th><th className="text-left px-2 py-1.5">Name</th>
              <th className="text-left px-2 py-1.5">Email</th><th className="text-left px-2 py-1.5">Team</th>
              <th className="text-left px-2 py-1.5">Result</th><th className="text-left px-2 py-1.5">Email</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.row} className="border-t border-white/5">
                <td className="px-2 py-1 text-slate-500">{r.row}</td>
                <td className="px-2 py-1 text-slate-200">{r.name || '—'}</td>
                <td className="px-2 py-1 text-slate-300">{r.email || '—'}</td>
                <td className="px-2 py-1 text-slate-300">{r.team || '—'}</td>
                <td className="px-2 py-1"><span className={OUTCOME[r.outcome].cls}>{OUTCOME[r.outcome].label}</span>
                  {r.message && r.outcome !== 'created' && <span className="block text-slate-500">{r.message}</span>}</td>
                <td className="px-2 py-1 text-slate-400" title={r.email_error ?? undefined}>
                  {r.email_status === 'none' ? '—' : r.email_status}{r.email_error && <span className="block text-neon-pink/80">{r.email_error}</span>}
                </td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={6} className="px-2 py-3 text-slate-500">Nothing to show.</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > 500 && <p className="text-[11px] text-slate-500 mt-1">Showing the first 500 rows.</p>}
    </div>
  );
}

/** Organisers: upload people who registered on Unstop or Devfolio; they get accounts, teams and a login email. */
export default function ParticipantImport({ hackathonId, onImported }: { hackathonId: number; onImported?: () => void }) {
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<ImportSource>('unstop');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [tpl, setTpl] = useState<ImportTemplate | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [editEmail, setEditEmail] = useState(false);
  const [sendEmail, setSendEmail] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [history, setHistory] = useState<ImportListItem[]>([]);
  const [openId, setOpenId] = useState<number | null>(null);
  const [detail, setDetail] = useState<ImportRow[] | null>(null);

  const loadHistory = useCallback(() => {
    importsApi.list(hackathonId).then((r) => setHistory(r.data)).catch(() => {});
  }, [hackathonId]);

  useEffect(() => { if (open) loadHistory(); }, [open, loadHistory]);
  useEffect(() => {
    if (!open) return;
    importsApi.template(hackathonId, source).then((r) => { setTpl(r.data); setSubject(r.data.subject); setBody(r.data.body); }).catch(() => {});
  }, [open, hackathonId, source]);
  // While emails are going out, refresh the counts.
  const sending = history.some((h) => h.summary.email_pending > 0);
  useEffect(() => {
    if (!open || !sending) return;
    const t = window.setInterval(loadHistory, 5000);
    return () => window.clearInterval(t);
  }, [open, sending, loadHistory]);
  useEffect(() => {
    if (openId == null) { setDetail(null); return; }
    importsApi.get(hackathonId, openId).then((r) => setDetail(r.data.rows)).catch(() => setDetail([]));
  }, [hackathonId, openId, history]);

  const toEmail = preview ? preview.summary.created + preview.summary.added : 0;
  const label = SOURCES.find((s) => s.id === source)!.label;
  const placeholdersOk = !sendEmail || body.includes('{password}');

  const check = async () => {
    if (!file) return;
    setBusy('preview'); setError(''); setDone(''); setPreview(null);
    try {
      setPreview((await importsApi.preview(hackathonId, source, file)).data);
    } catch (err) {
      setError(formatError(err, 'Could not read the file'));
    } finally {
      setBusy('');
    }
  };

  const run = async () => {
    if (!file || !preview) return;
    const ok = await confirm({
      title: `Import ${preview.summary.created + preview.summary.added} people from ${label}?`,
      message: `${preview.summary.created} new accounts will be created and ${preview.summary.teams} teams set up.`
        + (sendEmail && toEmail ? ` ${toEmail} people get the welcome email with their login.` : ' No emails will be sent.')
        + ' This cannot be undone from here.',
      confirmLabel: sendEmail && toEmail ? 'Import and send emails' : 'Import',
      tone: 'warning',
    });
    if (!ok) return;
    setBusy('import'); setError('');
    try {
      const r = (await importsApi.create(hackathonId, source, file, { sendEmail, subject, body })).data;
      setDone(`Imported: ${r.summary.created} new accounts, ${r.summary.added} existing accounts, ${r.summary.teams} teams.`
        + (r.summary.email_pending ? ` Sending ${r.summary.email_pending} emails in the background.` : ''));
      setPreview(null); setFile(null);
      loadHistory();
      onImported?.();
    } catch (err) {
      setError(formatError(err, 'Import failed'));
    } finally {
      setBusy('');
    }
  };

  const resend = async (id: number) => {
    setBusy(`resend-${id}`);
    try {
      await importsApi.resendFailed(hackathonId, id);
      loadHistory();
    } catch (err) {
      setError(formatError(err, 'Could not resend'));
    } finally {
      setBusy('');
    }
  };

  const columns = useMemo(() => Object.entries(preview?.columns ?? {}), [preview]);

  return (
    <section className="glass-panel p-6 mb-6" aria-label="Bulk upload registrations">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-slate-500 mb-1">Bulk upload</p>
          <p className="text-sm text-slate-300">Add people who registered on <b className="text-white">Unstop</b> or <b className="text-white">Devfolio</b>: accounts, teams and a login email.</p>
        </div>
        <button type="button" onClick={() => setOpen(!open)} className="px-4 py-2 rounded neon-btn text-xs">
          {open ? 'Close' : 'Upload registrations'}
        </button>
      </div>

      {open && (
        <div className="mt-5 space-y-5">
          <div className="flex gap-2" role="radiogroup" aria-label="Source">
            {SOURCES.map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={source === s.id}
                onClick={() => { setSource(s.id); setPreview(null); }}
                className={`px-4 py-2 rounded border text-sm ${source === s.id ? 'border-neon-yellow text-neon-yellow bg-neon-yellow/5' : 'border-white/10 text-slate-300 hover:text-white'}`}>
                {s.label}
              </button>
            ))}
          </div>

          <div>
            <p className="text-xs text-slate-400 mb-2">{SOURCES.find((s) => s.id === source)!.hint}. One row per person, with their email; people with the same team id or team name are put in one team, and the row marked leader leads it.</p>
            <div className="flex flex-wrap items-center gap-3">
              <input type="file" accept=".csv,.xlsx,.xlsm,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); setDone(''); }}
                className="text-sm text-slate-300 file:mr-3 file:rounded file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-white" />
              <button type="button" disabled={!file || busy === 'preview'} onClick={check} className="px-4 py-2 rounded neon-btn neon-btn-primary text-xs disabled:opacity-50">
                {busy === 'preview' ? 'Checking…' : 'Check file'}
              </button>
            </div>
          </div>

          {error && <p className="text-sm text-neon-pink" role="alert">{error}</p>}
          {done && <p className="text-sm text-emerald-300" role="status">{done}</p>}

          {preview && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Chip n={preview.summary.created} label="new accounts" cls="text-neon-cyan" />
                <Chip n={preview.summary.added} label="existing accounts join" cls="text-emerald-300" />
                <Chip n={preview.summary.teams} label="teams" />
                <Chip n={preview.summary.already} label="already registered" cls="text-slate-300" />
                <Chip n={preview.summary.errors} label="problems (skipped)" cls={preview.summary.errors ? 'text-neon-pink' : 'text-white'} />
              </div>
              <p className="text-xs text-slate-500">
                Columns found: {columns.map(([k, v]) => <span key={k} className="mr-3"><span className="text-slate-300">{FIELD_LABEL[k] ?? k}</span> ← “{v}”</span>)}
              </p>
              <RowsTable rows={preview.rows} />

              <div className="rounded-lg border border-white/10 p-4 space-y-3">
                <label className="flex items-center gap-2 text-sm text-slate-200">
                  <input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} />
                  Send the welcome email with their login ({toEmail} people)
                </label>
                {sendEmail && tpl && !tpl.email_enabled && <p className="text-xs text-neon-pink">Email is not set up on the server yet; emails wait until it is.</p>}
                {sendEmail && tpl?.email_enabled && <p className="text-xs text-slate-500">From {tpl.sender}. New accounts get a temporary password (they choose their own at first login); existing accounts keep theirs.</p>}
                {sendEmail && toEmail > DAILY_LIMIT * 0.9 && (
                  <p className="text-xs text-neon-yellow">Gmail sends about {DAILY_LIMIT.toLocaleString()} emails a day from one account. The rest wait and go out automatically after the limit resets.</p>
                )}
                {sendEmail && (
                  <button type="button" className="text-xs text-neon-yellow" onClick={() => setEditEmail(!editEmail)}>{editEmail ? 'Hide email' : 'See or edit the email'}</button>
                )}
                {sendEmail && editEmail && (
                  <div className="space-y-2">
                    <input value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject"
                      className="w-full rounded bg-black/30 border border-white/10 px-3 py-2 text-sm text-white" />
                    <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={16} aria-label="Email body"
                      className="w-full rounded bg-black/30 border border-white/10 px-3 py-2 text-sm text-white font-mono" />
                    <p className="text-[11px] text-slate-500">Filled in for each person: {tpl?.placeholders.join(' ')}. *Text between stars* is bold. {'{password}'} must stay in the email.</p>
                  </div>
                )}
                {!placeholdersOk && <p className="text-xs text-neon-pink">Keep {'{password}'} in the email so new accounts get their login.</p>}
              </div>

              <button type="button" disabled={busy === 'import' || !placeholdersOk || preview.summary.created + preview.summary.added === 0}
                onClick={run} className="px-5 py-2.5 rounded neon-btn neon-btn-primary text-sm disabled:opacity-50">
                {busy === 'import' ? 'Importing…' : `Import ${preview.summary.created + preview.summary.added} people${sendEmail && toEmail ? ' and send emails' : ''}`}
              </button>
            </div>
          )}

          {history.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-widest text-slate-500 mb-2">Past uploads</p>
              <ul className="space-y-2">
                {history.map((h) => (
                  <li key={h.id} className="rounded-lg border border-white/10 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="text-slate-200">
                        <b className="text-white">{h.source_label}</b> · {h.filename} · {new Date(h.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                      </span>
                      <span className="text-xs text-slate-400">
                        {h.summary.created} new · {h.summary.added} existing · {h.summary.teams} teams{h.summary.errors ? ` · ${h.summary.errors} problems` : ''}
                        {h.send_email && <> · emails <b className="text-emerald-300">{h.summary.email_sent} sent</b>
                          {h.summary.email_pending > 0 && <> · <b className="text-neon-yellow">{h.summary.email_pending} sending</b></>}
                          {h.summary.email_failed > 0 && <> · <b className="text-neon-pink">{h.summary.email_failed} failed</b></>}</>}
                      </span>
                    </div>
                    <div className="flex gap-3 mt-2">
                      <button type="button" className="text-xs text-neon-yellow" onClick={() => setOpenId(openId === h.id ? null : h.id)}>{openId === h.id ? 'Hide people' : 'See people'}</button>
                      {h.summary.email_failed > 0 && (
                        <button type="button" className="text-xs text-neon-pink" disabled={busy === `resend-${h.id}`} onClick={() => resend(h.id)}>Retry failed emails</button>
                      )}
                    </div>
                    {openId === h.id && detail && <div className="mt-3"><RowsTable rows={detail} /></div>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
