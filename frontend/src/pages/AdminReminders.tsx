import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { remindersApi, ReminderOverview, ReminderPreview, ReminderSegment, ReminderStep } from '../api/reminders';
import { formatError } from '../utils/formatError';
import { useConfirm } from '../hooks/useConfirm';
import PortalMain from '../components/PortalMain';
import LoadingScreen from '../components/LoadingScreen';

const SEGMENTS: { key: ReminderSegment; label: string }[] = [
  { key: 'no_team', label: 'No team yet' },
  { key: 'no_track_leader', label: 'Team leader, no track' },
  { key: 'no_track_member', label: 'Team member, no track' },
];

const ist = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '–';

const STATE: Record<ReminderStep['state'], string> = { upcoming: 'Upcoming', open: 'Sending window open', ended: 'Ended' };

/** Admin: the registration reminder emails (four, each off until switched on). */
export default function AdminReminders() {
  const confirm = useConfirm();
  const [data, setData] = useState<ReminderOverview | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [segment, setSegment] = useState<ReminderSegment>('no_team');
  const [preview, setPreview] = useState<ReminderPreview | null>(null);
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    remindersApi.overview().then((r) => setData(r.data)).catch((e) => setError(formatError(e, 'Could not load reminders')));
  }, []);
  useEffect(load, [load]);

  useEffect(() => {
    if (!open) return;
    setPreview(null);
    remindersApi.preview(open, segment).then((r) => setPreview(r.data)).catch((e) => setError(formatError(e, 'Could not load the preview')));
  }, [open, segment]);

  const people = data ? data.audience.no_team + data.audience.no_track : 0;

  const toggle = async (s: ReminderStep) => {
    setError('');
    setNotice('');
    if (!s.enabled) {
      const ok = await confirm({
        title: `Switch on ${s.label}?`,
        message: s.state === 'upcoming'
          ? `It starts sending on ${ist(s.send_at)} (India time) to everyone not registered by then (about ${people} people today).`
          : `It starts sending within a minute to about ${people} people who aren't registered yet.`,
        confirmLabel: 'Switch on',
        tone: 'warning',
      });
      if (!ok) return;
    }
    setBusy(s.key);
    try {
      await remindersApi.setEnabled(s.key, !s.enabled);
      load();
    } catch (e) {
      setError(formatError(e, 'Could not change it'));
    } finally {
      setBusy('');
    }
  };

  const test = async (s: ReminderStep) => {
    setError('');
    setNotice('');
    setBusy(`t-${s.key}`);
    try {
      const r = await remindersApi.test(s.key, segment);
      setNotice(`Test sent to ${r.data.sent_to}.`);
    } catch (e) {
      setError(formatError(e, 'Could not send the test'));
    } finally {
      setBusy('');
    }
  };

  return (
    <PortalMain
      className="adm"
      kicker="Admin panel"
      title="Reminder emails"
      sub="Four emails that remind people with a Zeckathon account to register for the contest. Each one stays off until you switch it on."
      actions={
        <div className="adm-acts">
          <Link to="/admin">Admin panel</Link>
          <Link to="/admin/signup-links">Sign-up links</Link>
        </div>
      }
    >
      {error && <div className="mb-6 px-4 py-3 rounded bg-neon-pink/10 border border-neon-pink/30 text-neon-pink text-sm">{error}</div>}
      {notice && <div className="mb-6 px-4 py-3 rounded bg-zk-mint/10 border border-zk-mint/30 text-zk-mint text-sm" role="status">{notice}</div>}

      {!data ? (
        <div className="py-16"><LoadingScreen message="Loading reminders…" /></div>
      ) : (
        <>
          <p className="text-sm text-slate-300 mb-4">
            About <b className="text-white">{data.contest.name || 'no contest'}</b>
            {data.contest.registration_closes && <> · registration closes {ist(data.contest.registration_closes)}</>}
            {' '}· sent from {data.sender || '–'}
            {!data.email_enabled && <span className="text-neon-pink"> · email is not set up on this server</span>}
            {data.email_enabled && !data.sender_running && <span className="text-slate-500"> · this server doesn't send (only the live site does)</span>}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
            {[
              { label: 'No team yet', value: data.audience.no_team },
              { label: 'On a team, no track', value: data.audience.no_track },
              { label: 'Unsubscribed', value: data.unsubscribed },
              { label: 'Said no to marketing', value: data.marketing_no },
            ].map((t) => (
              <div key={t.label} className="glass-panel p-4 text-center">
                <div className="adm-n">{t.value}</div>
                <div className="adm-l mt-1">{t.label}</div>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-400 mb-6">
            Everyone is checked again just before their email goes out, so people who registered in the meantime are skipped.
            Staff, judges, people who said no to marketing emails and people who unsubscribed never get them.
          </p>

          <div className="grid gap-4">
            {data.steps.map((s) => (
              <section key={s.key} className="glass-panel p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="adm-h">{s.label}</h2>
                    <p className="text-xs text-slate-400 mt-1">
                      {ist(s.send_at)} until {ist(s.ends_at)} (India time) · {STATE[s.state]}
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-sm text-slate-200 whitespace-nowrap">
                    <input type="checkbox" checked={s.enabled} disabled={busy === s.key || s.state === 'ended'} onChange={() => toggle(s)} />
                    {s.enabled ? 'On' : 'Off'}
                  </label>
                </div>
                <ul className="text-sm text-slate-300 mt-3 space-y-1">
                  <li><span className="text-slate-500">No team:</span> {s.subjects.no_team}</li>
                  <li><span className="text-slate-500">No track:</span> {s.subjects.no_track}</li>
                </ul>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
                  {[
                    { label: 'Sent', value: s.sent + (s.sending ? ` (+${s.sending})` : '') },
                    { label: 'Failed', value: s.failed },
                    { label: 'Button clicks', value: s.clicks },
                    { label: 'Registered since', value: s.registered_since },
                  ].map((t) => (
                    <div key={t.label} className="rounded-lg border border-white/10 px-3 py-2">
                      <div className="text-white font-semibold tabular-nums">{t.value}</div>
                      <div className="text-[11px] text-slate-500">{t.label}</div>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2 mt-4">
                  <button type="button" className="db-btn sm" onClick={() => setOpen(open === s.key ? null : s.key)}>
                    {open === s.key ? 'Hide preview' : 'Preview'}
                  </button>
                  <button type="button" className="db-btn sm" disabled={busy === `t-${s.key}`} onClick={() => test(s)}>
                    {busy === `t-${s.key}` ? 'Sending…' : 'Send me a test'}
                  </button>
                </div>
                {open === s.key && (
                  <div className="mt-4">
                    <div className="flex flex-wrap gap-2 mb-3" role="group" aria-label="Who the email is for">
                      {SEGMENTS.map((g) => (
                        <button key={g.key} type="button" onClick={() => setSegment(g.key)}
                          className={`db-btn sm ${segment === g.key ? 'y' : ''}`} aria-pressed={segment === g.key}>{g.label}</button>
                      ))}
                    </div>
                    {!preview ? <p className="text-xs text-slate-400">Loading…</p> : (
                      <div className="rounded-lg overflow-hidden border border-white/10">
                        <div className="bg-white/5 px-4 py-2 text-xs text-slate-300">
                          <div><span className="text-slate-500">From:</span> {preview.from}</div>
                          <div><span className="text-slate-500">Subject:</span> <b className="text-white">{preview.subject}</b></div>
                        </div>
                        <iframe title={`Preview of ${s.label}`} sandbox="" srcDoc={preview.html} className="w-full bg-white" style={{ height: 460 }} />
                      </div>
                    )}
                    <p className="text-[11px] text-slate-500 mt-2">"Send me a test" sends the version picked here to your own email.</p>
                  </div>
                )}
              </section>
            ))}
          </div>
        </>
      )}
    </PortalMain>
  );
}
