/** Tracks (docs/tracks.md): the team's track picker, the organiser's track list, statement
 * placement fields and the leaderboard track filter. */
import { useEffect, useState } from 'react';
import { JUDGE_AREAS, tracksApi } from '../api/tracks';
import { HackathonRound, MyTrack, Track } from '../types';
import { formatError } from '../utils/formatError';
import { formatDateTime, isPast, toDatetimeLocalValue } from '../utils/hackathon';
import { useConfirm } from '../hooks/useConfirm';
import DateTimeInput from './DateTimeInput';

const IDEA = /idea/i;

function labelTone(label?: string | null) {
  return IDEA.test(label || '') ? 'text-neon-purple' : 'text-neon-cyan';
}

export function trackName(tracks: Track[] | undefined, id?: number | null) {
  return tracks?.find((t) => t.id === id)?.name ?? null;
}

/** One track card: number, label, name and its track games. */
function TrackCard({
  track,
  index,
  games,
  selected,
  action,
}: {
  track: Track;
  index: number;
  games?: string[];
  selected?: boolean;
  action?: React.ReactNode;
}) {
  const idea = IDEA.test(track.label || '');
  return (
    <li
      className={`flex gap-4 p-4 rounded-xl border transition ${
        selected ? 'border-neon-cyan/70 bg-neon-cyan/[0.07]' : 'border-white/10 bg-white/[0.02]'
      }`}
    >
      <span
        className={`flex-shrink-0 w-11 h-11 rounded-lg flex items-center justify-center font-semibold ${
          idea ? 'bg-neon-purple/15 text-neon-purple' : 'bg-neon-cyan/10 text-neon-cyan'
        }`}
      >
        {String(index + 1).padStart(2, '0')}
      </span>
      <div className="min-w-0 flex-1">
        {track.label && <p className={`text-[11px] tracking-[0.12em] uppercase ${labelTone(track.label)}`}>{track.label}</p>}
        <p className="text-white font-semibold leading-snug">{track.name}</p>
        {games && games.length > 0 && (
          <p className="text-xs text-slate-400 mt-1">
            Track game: <span className="text-slate-200">{games.join(', ')}</span>
          </p>
        )}
        {track.description && <p className="text-xs text-slate-400 mt-1">{track.description}</p>}
        {action && <div className="mt-3">{action}</div>}
      </div>
    </li>
  );
}

/** The tracks with their games, and (for a team member) picking or changing the team's track. */
export function TrackPicker({
  hackathonId,
  tracks,
  rounds,
  teamId,
  manager,
  onChanged,
}: {
  hackathonId: number;
  tracks: Track[];
  rounds: HackathonRound[];
  /** The viewer's team; undefined when they are not in one. */
  teamId?: number;
  manager?: boolean;
  onChanged?: (trackId: number | null) => void;
}) {
  const confirm = useConfirm();
  const [mine, setMine] = useState<MyTrack | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!teamId) return setMine(null);
    tracksApi
      .mine(hackathonId)
      .then((r) => setMine(r.data))
      .catch(() => setMine(null));
  }, [hackathonId, teamId]);

  // Common games (in every track) and each track's own games, across the game rounds.
  const gameName: Record<string, string> = {};
  rounds.forEach((r) => r.games?.forEach((g) => (gameName[g.slug] = g.name)));
  const common = Array.from(new Set(rounds.flatMap((r) => (r.kind === 'game' ? r.game_slugs ?? [] : []))));
  const perTrack = (id: number) =>
    Array.from(new Set(rounds.flatMap((r) => r.track_games?.[String(id)] ?? []))).map((s) => gameName[s] ?? s);

  const pick = async (track: Track) => {
    const ok = await confirm({
      title: `Pick ${track.name}?`,
      message:
        "Your whole team plays this track's game and works on its problem statements. You can change it until someone in your team plays the track game or you submit, or until the picking deadline.",
      confirmLabel: 'Pick this track',
    });
    if (!ok || !teamId) return;
    setBusy(true);
    setError('');
    try {
      await tracksApi.setTeamTrack(teamId, track.id);
      const { data } = await tracksApi.mine(hackathonId);
      setMine(data);
      onChanged?.(track.id);
    } catch (err) {
      setError(formatError(err, 'Could not pick the track'));
    } finally {
      setBusy(false);
    }
  };

  const current = mine?.track_id ?? null;
  const deadline = mine?.track_deadline;

  return (
    <section className="glass-panel p-6 sm:p-8 mb-8" id="tracks">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-2">
        <h2 className="font-pixel text-sm text-white">
          {tracks.length} TRACKS · {teamId && !manager ? (current ? 'YOUR TRACK' : 'CHOOSE ONE') : 'ONE PER TEAM'}
        </h2>
        {deadline && (
          <p className={`text-xs ${isPast(deadline) ? 'text-slate-500' : 'text-neon-yellow'}`}>
            {isPast(deadline) ? 'Track picking closed' : `Pick by ${formatDateTime(deadline)}`}
          </p>
        )}
      </div>
      {common.length > 0 && (
        <p className="text-sm text-slate-400 mb-4">
          Games in every track: <span className="text-white">{common.map((s) => gameName[s] ?? s).join(' + ')}</span>
          {tracks.some((t) => perTrack(t.id).length) ? ' + the track game below.' : '.'}
        </p>
      )}
      {teamId && !manager && mine && (
        <p className={`text-sm mb-4 ${current ? 'text-neon-cyan' : 'text-neon-yellow'}`}>
          {current
            ? `Your team is in ${trackName(tracks, current)}.${mine.can_change ? ' You can still change it.' : ` ${mine.locked_reason ?? ''}`}`
            : mine.can_change && mine.is_leader === false
              ? `Your team hasn't picked a track yet. Only your team leader${mine.leader_name ? `, ${mine.leader_name},` : ''} can pick it.`
            : mine.can_change
              ? "Your team hasn't picked a track yet. Pick one to unlock your track game and your track's problem statements."
              : `${mine.locked_reason ?? 'Track picking is closed'}. Ask the organisers to put your team in a track.`}
        </p>
      )}
      {error && <p className="text-sm text-neon-pink mb-3">{error}</p>}
      <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {tracks.map((t, i) => (
          <TrackCard
            key={t.id}
            track={t}
            index={i}
            games={perTrack(t.id)}
            selected={current === t.id}
            action={
              teamId && !manager && mine?.can_change && mine.is_leader !== false && current !== t.id ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => pick(t)}
                  className="px-3 py-1.5 rounded neon-btn neon-btn-primary text-xs disabled:opacity-50"
                >
                  {current ? 'Switch to this track' : 'Pick this track'}
                </button>
              ) : current === t.id && teamId && !manager ? (
                <span className="text-xs text-neon-cyan">Your team's track</span>
              ) : manager && t.team_count != null ? (
                <span className="text-xs text-slate-400">
                  {t.team_count} team{t.team_count === 1 ? '' : 's'}
                </span>
              ) : null
            }
          />
        ))}
      </ul>
    </section>
  );
}

/** Organisers: add, edit, reorder and remove tracks, and set the picking deadline. */
export function TracksManager({
  hackathonId,
  trackDeadline,
  onChanged,
}: {
  hackathonId: number;
  trackDeadline?: string | null;
  onChanged?: (tracks: Track[]) => void;
}) {
  const confirm = useConfirm();
  const [tracks, setTracks] = useState<Track[]>([]);
  const [draft, setDraft] = useState({ name: '', label: '', description: '' });
  const [editing, setEditing] = useState<number | null>(null);
  const [edit, setEdit] = useState<{ name: string; label: string; description: string; areas: string[]; meet_url: string }>({
    name: '', label: '', description: '', areas: [], meet_url: '',
  });
  const [deadline, setDeadline] = useState(toDatetimeLocalValue(trackDeadline));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = async () => {
    const { data } = await tracksApi.list(hackathonId);
    setTracks(data);
    onChanged?.(data);
  };
  useEffect(() => {
    load().catch(() => setTracks([]));
  }, [hackathonId]);
  useEffect(() => {
    setDeadline(toDatetimeLocalValue(trackDeadline));
  }, [trackDeadline]);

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

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) return;
    run(async () => {
      await tracksApi.add(hackathonId, draft);
      setDraft({ name: '', label: '', description: '' });
    }, 'Track added.');
  };

  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= tracks.length) return;
    const a = tracks[i];
    const b = tracks[j];
    run(async () => {
      await tracksApi.update(hackathonId, a.id, { name: a.name, label: a.label, description: a.description, sort_order: b.sort_order });
      await tracksApi.update(hackathonId, b.id, { name: b.name, label: b.label, description: b.description, sort_order: a.sort_order });
    }, 'Order saved.');
  };

  const remove = async (t: Track) => {
    const ok = await confirm({
      title: `Remove ${t.name}?`,
      message: 'Only possible while no team and no problem statement is in this track.',
      confirmLabel: 'Remove track',
      tone: 'danger',
    });
    if (ok) run(() => tracksApi.remove(hackathonId, t.id), 'Track removed.');
  };

  const saveDeadline = () =>
    run(() => tracksApi.setDeadline(hackathonId, deadline ? new Date(deadline).toISOString() : null), 'Deadline saved.');

  const input = 'w-full rounded px-3 py-2 neon-input text-sm';

  return (
    <section className="glass-panel p-6 mb-6">
      <h2 className="font-pixel text-sm text-white mb-1">TRACKS</h2>
      <p className="text-xs text-slate-400 mb-4">
        Each team picks one track. A track decides the team's track games, which problem statements it sees and its interview
        questions. Leave empty for a hackathon without tracks.
      </p>
      {error && <p className="text-sm text-neon-pink mb-3">{error}</p>}
      {notice && <p className="text-sm text-neon-cyan mb-3">{notice}</p>}

      {tracks.length > 0 && (
        <ul className="space-y-2 mb-5">
          {tracks.map((t, i) =>
            editing === t.id ? (
              <li key={t.id} className="p-3 rounded-lg border border-neon-cyan/40 grid grid-cols-1 sm:grid-cols-[1fr_8rem] gap-2">
                <input className={input} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Name" />
                <input className={input} value={edit.label} onChange={(e) => setEdit({ ...edit, label: e.target.value })} placeholder="Label" />
                <input
                  className={`${input} sm:col-span-2`}
                  value={edit.description}
                  onChange={(e) => setEdit({ ...edit, description: e.target.value })}
                  placeholder="Short description (optional)"
                />
                <div className="sm:col-span-2">
                  <span className="block text-[11px] pixel-caps text-slate-400 mb-1">Judges' expertise (shown to judges as a match)</span>
                  <div className="flex flex-wrap gap-1.5">
                    {JUDGE_AREAS.map((a) => {
                      const on = edit.areas.includes(a);
                      return (
                        <button key={a} type="button" aria-pressed={on}
                          onClick={() => setEdit({ ...edit, areas: on ? edit.areas.filter((x) => x !== a) : [...edit.areas, a] })}
                          className={`px-2.5 py-1 rounded-full text-[11px] border transition ${on ? 'border-neon-cyan/60 text-neon-cyan bg-neon-cyan/10' : 'border-white/15 text-slate-400 hover:text-white'}`}>
                          {a}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <input
                  className={`${input} sm:col-span-2`}
                  value={edit.meet_url}
                  onChange={(e) => setEdit({ ...edit, meet_url: e.target.value })}
                  placeholder="Judging meeting link for this track (optional), e.g. https://meet.google.com/…"
                />
                <div className="flex gap-2 sm:col-span-2">
                  <button
                    type="button"
                    disabled={busy || !edit.name.trim()}
                    onClick={() =>
                      run(async () => {
                        await tracksApi.update(hackathonId, t.id, { ...edit, meet_url: edit.meet_url.trim() || null });
                        setEditing(null);
                      }, 'Track saved.')
                    }
                    className="px-3 py-1.5 rounded neon-btn neon-btn-primary text-xs disabled:opacity-50"
                  >
                    Save
                  </button>
                  <button type="button" onClick={() => setEditing(null)} className="px-3 py-1.5 rounded neon-btn neon-btn-ghost text-xs">
                    Cancel
                  </button>
                </div>
              </li>
            ) : (
              <li key={t.id} className="p-3 rounded-lg border border-white/10 flex flex-wrap items-center gap-3">
                <span className="font-pixel text-[10px] text-slate-400 w-6">{String(i + 1).padStart(2, '0')}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-white">
                    {t.name}
                    {t.label && <span className={`ml-2 text-[11px] uppercase tracking-wider ${labelTone(t.label)}`}>{t.label}</span>}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {t.team_count ?? 0} team{t.team_count === 1 ? '' : 's'}
                    {t.description ? ` · ${t.description}` : ''}
                    {t.areas?.length ? ` · Judges: ${t.areas.join(', ')}` : ''}
                    {t.meet_url ? ' · Own meeting link' : ''}
                  </p>
                </div>
                <div className="flex gap-1">
                  <button type="button" disabled={busy || i === 0} onClick={() => move(i, -1)} className="px-2 py-1 text-xs text-slate-300 disabled:opacity-30" aria-label="Move up">
                    ↑
                  </button>
                  <button type="button" disabled={busy || i === tracks.length - 1} onClick={() => move(i, 1)} className="px-2 py-1 text-xs text-slate-300 disabled:opacity-30" aria-label="Move down">
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(t.id);
                      setEdit({ name: t.name, label: t.label ?? '', description: t.description ?? '', areas: t.areas ?? [], meet_url: t.meet_url ?? '' });
                    }}
                    className="px-2 py-1 text-xs text-slate-300 hover:text-neon-cyan"
                  >
                    Edit
                  </button>
                  <button type="button" disabled={busy} onClick={() => remove(t)} className="px-2 py-1 text-xs text-neon-pink">
                    Remove
                  </button>
                </div>
              </li>
            ),
          )}
        </ul>
      )}

      <form onSubmit={add} className="grid grid-cols-1 sm:grid-cols-[1fr_8rem_auto] gap-2 items-end">
        <label className="block">
          <span className="block text-[11px] pixel-caps text-slate-400 mb-1">New track</span>
          <input className={input} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. HR-Thon" />
        </label>
        <label className="block">
          <span className="block text-[11px] pixel-caps text-slate-400 mb-1">Label</span>
          <input className={input} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="Tech" />
        </label>
        <button type="submit" disabled={busy || !draft.name.trim()} className="px-4 py-2 rounded neon-btn neon-btn-primary text-xs disabled:opacity-50">
          Add track
        </button>
      </form>

      {tracks.length > 0 && (
        <div className="mt-5 pt-4 border-t border-white/10 flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="block text-[11px] pixel-caps text-slate-400 mb-1">Teams pick their track by (optional)</span>
            <DateTimeInput value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          </label>
          <button type="button" disabled={busy} onClick={saveDeadline} className="px-4 py-2 rounded neon-btn neon-btn-ghost text-xs">
            Save deadline
          </button>
          <p className="text-[11px] text-slate-500 basis-full">
            A team can also no longer change its track once a member plays the track game or the team submits on a track statement.
            You can move any team on the Teams page.
          </p>
        </div>
      )}
    </section>
  );
}

/** Track and round of a problem statement (organisers). */
export function StatementPlacement({
  tracks,
  rounds,
  trackId,
  roundNumber,
  onChange,
}: {
  tracks: Track[];
  rounds: HackathonRound[];
  trackId: number | null;
  roundNumber: number | null;
  onChange: (v: { trackId: number | null; roundNumber: number | null }) => void;
}) {
  const submissionRounds = rounds.filter((r) => (r.kind ?? 'submission') === 'submission');
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {tracks.length > 0 && (
        <label className="block">
          <span className="block text-xs pixel-caps text-slate-300 mb-2">Track</span>
          <select
            value={trackId ?? ''}
            onChange={(e) => onChange({ trackId: e.target.value ? Number(e.target.value) : null, roundNumber })}
            className="w-full rounded px-4 py-3 neon-input"
          >
            <option value="">Every track</option>
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block">
        <span className="block text-xs pixel-caps text-slate-300 mb-2">Round</span>
        <select
          value={roundNumber ?? ''}
          onChange={(e) => onChange({ trackId, roundNumber: e.target.value ? Number(e.target.value) : null })}
          className="w-full rounded px-4 py-3 neon-input"
        >
          <option value="">Any round (shown from the start)</option>
          {submissionRounds.map((r) => (
            <option key={r.number} value={r.number}>
              {r.name} (hidden until it opens)
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** "All tracks" plus one tab per track. */
export function TrackFilter({
  tracks,
  value,
  onChange,
}: {
  tracks: Track[];
  value: number | null;
  onChange: (id: number | null) => void;
}) {
  if (!tracks.length) return null;
  const tab = (id: number | null, label: string) => (
    <button
      key={id ?? 'all'}
      type="button"
      onClick={() => onChange(id)}
      className={`px-3 py-1.5 rounded-full text-xs border whitespace-nowrap transition ${
        value === id ? 'border-neon-cyan/70 text-neon-cyan bg-neon-cyan/10' : 'border-white/15 text-slate-300 hover:border-white/30'
      }`}
    >
      {label}
    </button>
  );
  return (
    <div className="flex gap-2 overflow-x-auto pb-1 mb-4" role="tablist" aria-label="Track">
      {tab(null, 'Overall')}
      {tracks.map((t) => tab(t.id, t.name))}
    </div>
  );
}
