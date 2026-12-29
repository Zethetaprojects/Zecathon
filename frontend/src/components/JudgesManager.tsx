import { useEffect, useState } from 'react';
import { StaffJudge, judgesApi } from '../api/judges';
import { tracksApi } from '../api/tracks';
import { useConfirm } from '../hooks/useConfirm';
import { Track } from '../types';
import { formatError } from '../utils/formatError';
import { toDatetimeLocalValue } from '../utils/hackathon';
import DateTimeInput from './DateTimeInput';
import JudgingSetup from './JudgingSetup';

/**
 * Organisers: the final judging session (date and meeting link), the judges on this hackathon
 * (each assigned to one track), and the judges' brief, finalists and track rubrics.
 */
export default function JudgesManager({
  hackathonId,
  tracks,
  judgingAt,
  meetUrl,
}: {
  hackathonId: number;
  tracks: Track[];
  judgingAt?: string | null;
  meetUrl?: string | null;
}) {
  const confirm = useConfirm();
  const [judges, setJudges] = useState<StaffJudge[]>([]);
  const [when, setWhen] = useState(toDatetimeLocalValue(judgingAt));
  const [link, setLink] = useState(meetUrl || '');
  const [login, setLogin] = useState('');
  const [track, setTrack] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = () => judgesApi.list(hackathonId).then((r) => setJudges(r.data)).catch(() => setJudges([]));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hackathonId]);
  useEffect(() => {
    setWhen(toDatetimeLocalValue(judgingAt));
  }, [judgingAt]);
  useEffect(() => {
    setLink(meetUrl || '');
  }, [meetUrl]);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await load();
      setNotice(done);
      window.setTimeout(() => setNotice(''), 3000);
    } catch (err) {
      setError(formatError(err, 'Could not save'));
    } finally {
      setBusy(false);
    }
  };

  const trackId = (v: string) => (v ? Number(v) : null);
  const interested = judges.filter((j) => j.status === 'interested');
  const confirmed = judges.filter((j) => j.status === 'confirmed');
  const input = 'w-full rounded px-3 py-2 neon-input text-sm';
  const who = (j: StaffJudge) => (
    <div className="min-w-0 flex-1">
      <p className="text-sm text-white">
        {j.name} <span className="text-[11px] text-slate-500">@{j.username}</span>
        {!j.setup_done && <span className="ml-2 text-[10px] text-yellow-300">Profile not finished</span>}
      </p>
      <p className="text-[11px] text-slate-500">
        {[j.designation, j.company].filter(Boolean).join(' · ') || j.email}
        {j.areas.length ? ` · ${j.areas.join(', ')}` : ''}
        {j.mobile ? ` · ${j.mobile}` : ''}
      </p>
      {j.linked_orgs && <p className="text-[11px] text-slate-500">Linked with: {j.linked_orgs}</p>}
    </div>
  );
  const remove = async (j: StaffJudge) => {
    const ok = await confirm({ title: `Remove ${j.name}?`, message: 'They will no longer see this contest as theirs.', confirmLabel: 'Remove', tone: 'danger' });
    if (ok) run(() => judgesApi.remove(hackathonId, j.id), 'Judge removed.');
  };

  return (
    <section className="glass-panel p-6 mb-6">
      <h2 className="font-pixel text-sm text-white mb-1">JUDGES</h2>
      <p className="text-xs text-slate-400 mb-4">
        Assign each judge to one track. They see only that track: the session, the meeting link, and from judging day their finalist
        teams, which they score with the track's judge rubric.
      </p>
      {error && <p className="text-sm text-neon-pink mb-3">{error}</p>}
      {notice && <p className="text-sm text-neon-cyan mb-3">{notice}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr_auto] gap-3 items-end mb-6">
        <label className="block">
          <span className="block text-[11px] pixel-caps text-slate-400 mb-1">Final judging starts</span>
          <DateTimeInput value={when} onChange={(e) => setWhen(e.target.value)} />
        </label>
        <label className="block">
          <span className="block text-[11px] pixel-caps text-slate-400 mb-1">Meeting link</span>
          <input className={input} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://meet.google.com/…" />
        </label>
        <button type="button" disabled={busy} className="px-4 py-2 rounded neon-btn neon-btn-ghost text-xs"
          onClick={() => run(() => tracksApi.setJudging(hackathonId, when ? new Date(when).toISOString() : null, link.trim() || null), 'Judging session saved.')}>
          Save session
        </button>
        <p className="text-[11px] text-slate-500 sm:col-span-3">
          Shown to confirmed judges. A track can have its own meeting link (edit the track above).
        </p>
      </div>

      {interested.length > 0 && (
        <>
          <h3 className="text-xs pixel-caps text-yellow-300 mb-2">Asked to judge earlier ({interested.length})</h3>
          <ul className="space-y-2 mb-5">
            {interested.map((j) => (
              <li key={j.id} className="p-3 rounded-lg border border-yellow-400/30 flex flex-wrap items-center gap-3">
                {who(j)}
                <span className="text-[11px] text-slate-400">{j.track_name || 'Whole contest'}</span>
                <button type="button" disabled={busy} className="px-3 py-1.5 rounded neon-btn neon-btn-primary text-xs"
                  onClick={() => run(() => judgesApi.change(hackathonId, j.id, { status: 'confirmed' }), `${j.name} confirmed.`)}>
                  Confirm
                </button>
                <button type="button" disabled={busy} className="px-2 py-1 text-xs text-neon-pink" onClick={() => remove(j)}>Decline</button>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3 className="text-xs pixel-caps text-neon-cyan mb-2">Confirmed ({confirmed.length})</h3>
      {confirmed.length ? (
        <ul className="space-y-2 mb-5">
          {confirmed.map((j) => (
            <li key={j.id} className="p-3 rounded-lg border border-white/10 flex flex-wrap items-center gap-3">
              {who(j)}
              {tracks.length > 0 && (
                <select className="rounded px-2 py-1.5 neon-input text-xs" value={j.track_id ?? ''} aria-label={`Track for ${j.name}`}
                  onChange={(e) => run(() => judgesApi.change(hackathonId, j.id, { track_id: trackId(e.target.value) }), 'Track changed.')}>
                  {j.track_id == null && <option value="">Pick a track</option>}
                  {tracks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              )}
              <button type="button" disabled={busy} className="px-2 py-1 text-xs text-neon-pink" onClick={() => remove(j)}>Remove</button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-slate-500 mb-5">No confirmed judges yet.</p>
      )}

      <form
        className="grid grid-cols-1 sm:grid-cols-[1fr_12rem_auto] gap-2 items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (!login.trim()) return;
          run(async () => {
            await judgesApi.add(hackathonId, login.trim(), trackId(track));
            setLogin('');
          }, 'Judge added.');
        }}
      >
        <label className="block">
          <span className="block text-[11px] pixel-caps text-slate-400 mb-1">Add a judge (username or email)</span>
          <input className={input} value={login} onChange={(e) => setLogin(e.target.value)} placeholder="judge account" />
        </label>
        <label className="block">
          <span className="block text-[11px] pixel-caps text-slate-400 mb-1">Track</span>
          <select className={input} value={track} onChange={(e) => setTrack(e.target.value)}>
            <option value="">{tracks.length ? 'Pick a track' : 'Whole contest'}</option>
            {tracks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <button type="submit" disabled={busy || !login.trim() || (tracks.length > 0 && !track)} className="px-4 py-2 rounded neon-btn neon-btn-primary text-xs disabled:opacity-50">
          Add judge
        </button>
        <p className="text-[11px] text-slate-500 sm:col-span-3">
          The account must have the judge role. Create judge accounts in the admin panel; they set up their profile on first login.
        </p>
      </form>

      <JudgingSetup hackathonId={hackathonId} />
    </section>
  );
}
