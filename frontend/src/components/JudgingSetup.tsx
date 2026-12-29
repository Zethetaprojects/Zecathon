import { useEffect, useMemo, useState } from 'react';
import { JudgingSetup as Setup, RubricCriterion, judgesApi } from '../api/judges';
import { formatError } from '../utils/formatError';
import { toDatetimeLocalValue } from '../utils/hackathon';
import DateTimeInput from './DateTimeInput';

// Judges see only the top six teams of each track (backend: judging.FINALISTS_PER_TRACK).
const TOP = 6;

type Row = { name: string; max: string; description: string; bands: string };

const toRows = (criteria: RubricCriterion[]): Row[] =>
  criteria.map((c) => ({
    name: c.name, max: String(c.max), description: c.description || '',
    bands: (c.bands || []).map((b) => `${b.from === b.to ? b.from : `${b.from}-${b.to}`}: ${b.text}`).join('\n'),
  }));

/** "480-600: Done correctly" lines -> bands. */
function parseBands(text: string) {
  return text.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const m = line.match(/^(\d+)\s*(?:-|–|to)?\s*(\d+)?\s*:\s*(.+)$/);
    if (!m) return null;
    const from = Number(m[1]);
    const to = m[2] ? Number(m[2]) : from;
    return { from: Math.min(from, to), to: Math.max(from, to), text: m[3].trim() };
  }).filter(Boolean) as { from: number; to: number; text: string }[];
}

/**
 * Organisers: what judges see before and on judging day. The onboarding call and timings, the
 * finalist teams per track, and the rubric judges score each track's teams with.
 */
export default function JudgingSetup({ hackathonId }: { hackathonId: number }) {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [brief, setBrief] = useState({ onboarding_at: '', onboarding_url: '', onboarding_note: '', statements_at: '', review_minutes: '60', pitch_minutes: '5', qa_minutes: '10' });
  const [finalists, setFinalists] = useState<Set<number>>(new Set());
  const [trackId, setTrackId] = useState<number | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const apply = (s: Setup) => {
    setSetup(s);
    setBrief({
      onboarding_at: toDatetimeLocalValue(s.brief.onboarding_at), onboarding_url: s.brief.onboarding_url || '',
      onboarding_note: s.brief.onboarding_note || '', statements_at: toDatetimeLocalValue(s.brief.statements_at),
      review_minutes: String(s.brief.review_minutes), pitch_minutes: String(s.brief.pitch_minutes), qa_minutes: String(s.brief.qa_minutes),
    });
    setFinalists(new Set(s.finalists));
  };
  useEffect(() => {
    judgesApi.setup(hackathonId).then((r) => {
      apply(r.data);
      setTrackId(r.data.tracks[0]?.id ?? null);
    }).catch(() => setSetup(null));
  }, [hackathonId]);

  const track = setup?.tracks.find((t) => t.id === trackId) || null;
  useEffect(() => {
    if (setup && track) setRows(toRows(track.rubric || setup.default_rubric));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId, setup]);

  const total = useMemo(() => rows.reduce((sum, r) => sum + (Number(r.max) || 0), 0), [rows]);
  if (!setup) return null;

  const run = async (fn: () => Promise<{ data: Setup }>, done: string) => {
    setBusy(true);
    setError('');
    try {
      apply((await fn()).data);
      setNotice(done);
      window.setTimeout(() => setNotice(''), 3000);
    } catch (err) {
      setError(formatError(err, 'Could not save'));
    } finally {
      setBusy(false);
    }
  };
  const iso = (v: string) => (v ? new Date(v).toISOString() : null);
  const input = 'w-full rounded px-3 py-2 neon-input text-sm';
  const cap = 'block text-[11px] pixel-caps text-slate-400 mb-1';
  const byTrack = (id: number | null) => setup.teams.filter((t) => t.track_id === id);
  const groups: { id: number | null; name: string }[] = setup.tracks.length
    ? setup.tracks.map((t) => ({ id: t.id, name: t.name }))
    : [{ id: null, name: 'All teams' }];

  return (
    <div className="mt-8 pt-6 border-t border-white/10">
      <h3 className="text-xs pixel-caps text-neon-cyan mb-1">Judges' brief</h3>
      <p className="text-[11px] text-slate-500 mb-3">Shown on each judge's dashboard: the onboarding call, when statements are released, and how the judging session runs.</p>
      {error && <p className="text-sm text-neon-pink mb-3">{error}</p>}
      {notice && <p className="text-sm text-neon-cyan mb-3">{notice}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
        <label className="block"><span className={cap}>Onboarding call</span>
          <DateTimeInput value={brief.onboarding_at} onChange={(e) => setBrief({ ...brief, onboarding_at: e.target.value })} /></label>
        <label className="block"><span className={cap}>Call link</span>
          <input className={input} value={brief.onboarding_url} onChange={(e) => setBrief({ ...brief, onboarding_url: e.target.value })} placeholder="https://meet.google.com/…" /></label>
        <label className="block"><span className={cap}>About the call</span>
          <input className={input} value={brief.onboarding_note} maxLength={200} onChange={(e) => setBrief({ ...brief, onboarding_note: e.target.value })} placeholder="Dashboard demo with our founder" /></label>
        <label className="block"><span className={cap}>Statements released</span>
          <DateTimeInput value={brief.statements_at} onChange={(e) => setBrief({ ...brief, statements_at: e.target.value })} /></label>
        <div className="grid grid-cols-3 gap-2 sm:col-span-2">
          {([['review_minutes', 'Review (min)'], ['pitch_minutes', 'Pitch (min)'], ['qa_minutes', 'Questions (min)']] as const).map(([k, label]) => (
            <label key={k} className="block"><span className={cap}>{label}</span>
              <input className={input} inputMode="numeric" value={brief[k]} onChange={(e) => setBrief({ ...brief, [k]: e.target.value.replace(/[^0-9]/g, '') })} /></label>
          ))}
        </div>
      </div>
      <button type="button" disabled={busy} className="px-4 py-2 rounded neon-btn neon-btn-ghost text-xs mb-8"
        onClick={() => run(() => judgesApi.saveSetup(hackathonId, {
          onboarding_at: iso(brief.onboarding_at), onboarding_url: brief.onboarding_url.trim() || null, onboarding_note: brief.onboarding_note.trim() || null,
          statements_at: iso(brief.statements_at), review_minutes: Number(brief.review_minutes || 60), pitch_minutes: Number(brief.pitch_minutes || 5),
          qa_minutes: Number(brief.qa_minutes || 10),
        }), "Judges' brief saved.")}>
        Save brief
      </button>

      <h3 className="text-xs pixel-caps text-neon-cyan mb-1">Finalists ({finalists.size})</h3>
      <p className="text-[11px] text-slate-500 mb-3">
        Judges see only the top {TOP} teams of their track. Tick up to {TOP} a track; tick none and judges get the top {TOP} of the last round's shortlist, or of the whole track, by the latest round's scores. Judges see the teams from judging day.
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-3">
        {groups.map((g) => {
          const teams = byTrack(g.id);
          const picked = teams.filter((t) => finalists.has(t.id)).length;
          return (
            <div key={g.id ?? 'all'} className="p-3 rounded-lg border border-white/10">
              <p className="text-sm text-white mb-2">{g.name} <span className="text-[11px] text-slate-500">{picked} of {TOP} picked</span></p>
              <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                {teams.length ? teams.map((t) => (
                  <label key={t.id} className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input type="checkbox" checked={finalists.has(t.id)} disabled={!finalists.has(t.id) && picked >= TOP} onChange={(e) => {
                      const next = new Set(finalists);
                      if (e.target.checked) next.add(t.id);
                      else next.delete(t.id);
                      setFinalists(next);
                    }} />
                    {t.name}
                  </label>
                )) : <p className="text-[11px] text-slate-500">No teams in this track.</p>}
              </div>
            </div>
          );
        })}
      </div>
      <button type="button" disabled={busy} className="px-4 py-2 rounded neon-btn neon-btn-ghost text-xs mb-8"
        onClick={() => run(() => judgesApi.saveSetup(hackathonId, { finalists: [...finalists] }), 'Finalists saved.')}>
        Save finalists
      </button>

      {setup.tracks.length > 0 && track && (
        <>
          <h3 className="text-xs pixel-caps text-neon-cyan mb-1">Judge rubric</h3>
          <p className="text-[11px] text-slate-500 mb-3">
            What judges score in each track, adding up to 1000. Each judge gives every team points per part. Bands guide them: one per line, like
            <code className="text-slate-300"> 480-600: Done correctly</code>.
          </p>
          <div className="flex flex-wrap gap-2 mb-3">
            {setup.tracks.map((t) => (
              <button key={t.id} type="button" onClick={() => setTrackId(t.id)}
                className={`px-3 py-1.5 rounded text-xs border ${t.id === trackId ? 'border-neon-cyan text-neon-cyan' : 'border-white/10 text-slate-400'}`}>
                {t.name}{t.rubric ? ' · own' : ''}
              </button>
            ))}
          </div>
          <div className="space-y-3 mb-3">
            {rows.map((r, i) => (
              <div key={i} className="p-3 rounded-lg border border-white/10 grid grid-cols-1 sm:grid-cols-[1fr_6rem_auto] gap-2">
                <input className={input} value={r.name} placeholder="Part, e.g. Live task" aria-label="Part name"
                  onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                <input className={input} value={r.max} inputMode="numeric" placeholder="Points" aria-label="Points"
                  onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, max: e.target.value.replace(/[^0-9]/g, '') } : x)))} />
                <button type="button" className="px-2 text-xs text-neon-pink" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button>
                <input className={`${input} sm:col-span-3`} value={r.description} placeholder="What judges look at (optional)" aria-label="Description"
                  onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} />
                <textarea className={`${input} sm:col-span-3 min-h-[80px]`} value={r.bands} placeholder={'480-600: Done correctly, and they explained it\n270-479: Partly done'} aria-label="Bands"
                  onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, bands: e.target.value } : x)))} />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="px-3 py-1.5 rounded border border-white/15 text-xs text-slate-300"
              onClick={() => setRows([...rows, { name: '', max: '', description: '', bands: '' }])}>Add a part</button>
            <span className={`text-xs ${total === 1000 ? 'text-neon-cyan' : 'text-yellow-300'}`}>Total {total} / 1000</span>
            <button type="button" disabled={busy || total !== 1000} className="px-4 py-2 rounded neon-btn neon-btn-primary text-xs disabled:opacity-50"
              onClick={() => run(() => judgesApi.saveRubric(hackathonId, track.id, rows.map((r) => ({
                name: r.name.trim(), max: Number(r.max), description: r.description.trim() || null, bands: parseBands(r.bands),
              }))), `${track.name} rubric saved.`)}>
              Save {track.name} rubric
            </button>
            {track.rubric && (
              <button type="button" disabled={busy} className="px-2 py-1 text-xs text-slate-400 underline"
                onClick={() => run(() => judgesApi.saveRubric(hackathonId, track.id, null), `${track.name} uses the default rubric again.`)}>
                Use the default
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
