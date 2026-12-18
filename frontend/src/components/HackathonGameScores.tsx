import { Fragment, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { gamesApi } from '../api/games';
import { useAuth } from '../hooks/useAuth';
import { Game, Hackathon, HackathonGameScores as Scores } from '../types';
import { formatError } from '../utils/formatError';
import { toDatetimeLocalValue } from '../utils/hackathon';
import DateTimeInput from './DateTimeInput';

const isStaff = (role?: string) => role === 'admin' || role === 'superadmin';
const toIso = (local: string) => (local ? new Date(local).toISOString() : null);

/**
 * Assessment-game scores for a hackathon's teams. Staff switch it on and choose which
 * games (and which dates) count; the hackathon's organisers and judges then see each
 * team's score: the average of its members, each member's score being the mean of their
 * best attempt per counted game (a game not played counts as 0).
 */
export default function HackathonGameScores({ hackathon, onChanged }: { hackathon: Hackathon; onChanged?: () => void }) {
  const { user } = useAuth();
  const staff = isStaff(user?.role);
  const [games, setGames] = useState<Game[]>([]);
  const [scores, setScores] = useState<Scores | null>(null);
  const [enabled, setEnabled] = useState(!!hackathon.game_scores_enabled);
  const [slugs, setSlugs] = useState<string[]>(hackathon.game_slugs ?? []);
  const [start, setStart] = useState(toDatetimeLocalValue(hackathon.game_window_start));
  const [end, setEnd] = useState(toDatetimeLocalValue(hackathon.game_window_end));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadScores = () => {
    if (!hackathon.game_scores_enabled) { setScores(null); return; }
    gamesApi.hackathonTeams(hackathon.id).then((r) => setScores(r.data))
      .catch((err) => setError(formatError(err, 'Could not load game scores')));
  };

  useEffect(() => {
    gamesApi.list().then((r) => setGames(r.data)).catch(() => {});
    loadScores();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hackathon.id, hackathon.game_scores_enabled]);

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await gamesApi.setHackathonSettings(hackathon.id, {
        enabled, slugs, window_start: toIso(start), window_end: toIso(end),
      });
      setNotice('Game score settings saved.');
      window.setTimeout(() => setNotice(''), 4000);
      onChanged?.();
    } catch (err) {
      setError(formatError(err, 'Could not save'));
    } finally {
      setBusy(false);
    }
  };

  if (!staff && !hackathon.game_scores_enabled) return null;

  return (
    <div className="glass-panel p-6 sm:p-8">
      <p className="text-[10px] uppercase tracking-widest text-slate-500 mb-1">Assessment games</p>
      <h2 className="font-pixel text-sm text-white mb-2">Game scores</h2>
      <p className="text-sm text-slate-400 mb-4 leading-relaxed">
        Each member's best attempt counts. A team's score is the average of its members; a counted game a member
        hasn't played counts as 0. Participants are told which games count on the hackathon page.
      </p>
      {error && <div className="mb-4 px-4 py-3 rounded bg-neon-pink/10 border border-neon-pink/30 text-neon-pink text-sm">{error}</div>}
      {notice && <div className="mb-4 px-4 py-3 rounded bg-neon-cyan/10 border border-neon-cyan/30 text-neon-cyan text-sm" role="status">{notice}</div>}

      {staff && (
        <div className="mb-6 p-4 rounded border border-white/10 bg-white/5">
          <label className="flex items-center gap-2 text-sm text-slate-200 mb-3">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            Count game scores for this hackathon (staff only)
          </label>
          {enabled && (
            <>
              <div className="flex flex-wrap gap-2 mb-3">
                {games.map((g) => {
                  const on = slugs.includes(g.slug);
                  return (
                    <button key={g.slug} type="button" aria-pressed={on}
                      className={`px-3 py-1 rounded text-xs border ${on ? 'border-neon-cyan text-neon-cyan bg-neon-cyan/10' : 'border-white/15 text-slate-400'}`}
                      onClick={() => setSlugs((s) => (on ? s.filter((x) => x !== g.slug) : [...s, g.slug]))}>
                      {g.name}
                    </button>
                  );
                })}
              </div>
              <div className="grid gap-3 sm:grid-cols-2 mb-3">
                <label className="text-xs text-slate-400">Count attempts from (optional)
                  <DateTimeInput className="w-full rounded px-3 py-2 neon-input mt-1" value={start} onChange={(e) => setStart(e.target.value)} />
                </label>
                <label className="text-xs text-slate-400">Until (optional)
                  <DateTimeInput className="w-full rounded px-3 py-2 neon-input mt-1" value={end} onChange={(e) => setEnd(e.target.value)} />
                </label>
              </div>
            </>
          )}
          <button type="button" className="neon-btn neon-btn-primary px-4 py-1.5 text-xs" disabled={busy || (enabled && slugs.length === 0)} onClick={save}>
            {busy ? 'Saving…' : 'Save game settings'}
          </button>
        </div>
      )}

      {hackathon.game_scores_enabled && scores && (
        scores.teams.length === 0 ? (
          <p className="text-sm text-slate-400">No teams yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="m-cards w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-widest text-slate-500 border-b border-white/10">
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">Team / member</th>
                  {scores.games.map((g) => <th key={g.slug} className="px-3 py-2">{g.name}</th>)}
                  <th className="px-3 py-2">Score</th>
                </tr>
              </thead>
              <tbody>
                {scores.teams.map((t, i) => (
                  <Fragment key={t.team_id}>
                    <tr className="border-b border-white/10">
                      <td className="px-3 py-2 text-slate-500">{i + 1}</td>
                      <td className="px-3 py-2 text-white font-semibold">{t.team_name}</td>
                      {scores.games.map((g) => <td key={g.slug} />)}
                      <td className="px-3 py-2 text-neon-cyan font-semibold">{t.score.toFixed(1)}</td>
                    </tr>
                    {t.members.map((m) => (
                      <tr key={`m${t.team_id}-${m.user_id}`} className="border-b border-white/5 text-slate-300">
                        <td />
                        <td className="px-3 py-1.5 pl-6">
                          {staff ? <Link to={`/admin/users/${m.user_id}/games`} className="hover:text-neon-cyan">@{m.username}</Link> : `@${m.username}`}
                          {!m.zetheta_linked && <span className="ml-2 text-[11px] text-slate-500">ZeTheta not connected</span>}
                        </td>
                        {scores.games.map((g) => {
                          const v = m.best_percent[g.slug];
                          return <td key={g.slug} className="px-3 py-1.5">{v == null ? '—' : `${Math.round(v)}%`}</td>;
                        })}
                        <td className="px-3 py-1.5">{m.score.toFixed(1)}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </div>
  );
}

/** Notice for participants on the hackathon page when game scores count. */
export function HackathonGamesNotice({ hackathon }: { hackathon: Hackathon }) {
  const [games, setGames] = useState<Game[]>([]);
  useEffect(() => {
    if (hackathon.game_scores_enabled) gamesApi.list().then((r) => setGames(r.data)).catch(() => {});
  }, [hackathon.game_scores_enabled]);
  if (!hackathon.game_scores_enabled || !hackathon.game_slugs?.length) return null;
  const counted = games.filter((g) => hackathon.game_slugs!.includes(g.slug));
  const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : null);
  const from = fmt(hackathon.game_window_start);
  const until = fmt(hackathon.game_window_end);
  return (
    <div className="glass-panel p-5">
      <p className="text-[10px] uppercase tracking-widest text-slate-500 mb-1">Assessment games count</p>
      <p className="text-sm text-slate-300 mb-3 leading-relaxed">
        Your best score in these games counts towards this hackathon
        {from && until ? ` (attempts between ${from} and ${until})` : from ? ` (attempts from ${from})` : until ? ` (attempts until ${until})` : ''}.
        This hackathon's organisers and judges can see these scores for your team.
      </p>
      <div className="flex flex-wrap gap-2">
        {counted.map((g) => (
          g.available
            ? <Link key={g.slug} to={`/play/${g.slug}`} className="neon-btn neon-btn-primary px-3 py-1 text-xs">Play {g.name}</Link>
            : <span key={g.slug} className="px-3 py-1 text-xs text-slate-500 border border-white/10 rounded">{g.name} · coming soon</span>
        ))}
      </div>
    </div>
  );
}
