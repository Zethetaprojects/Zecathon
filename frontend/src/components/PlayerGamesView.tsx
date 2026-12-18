import { Link } from 'react-router-dom';
import { GameAttempt, PlayerGames } from '../types';

export function formatScore(a?: GameAttempt | null): string {
  if (!a || a.score == null) return '—';
  const s = Number.isInteger(a.score) ? a.score : a.score.toFixed(1);
  return a.max_score ? `${s} / ${a.max_score}` : String(s);
}

function formatDuration(sec?: number | null) {
  if (sec == null) return '—';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m ? `${m}m ${s}s` : `${s}s`;
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

interface Props {
  data: PlayerGames;
  /** Own profile: show Play buttons. */
  canPlay?: boolean;
  /** Staff view: void/restore attempts. */
  onVoid?: (attempt: GameAttempt) => void;
}

/** Best score per game (best attempt counts) and the full attempt history. */
export default function PlayerGamesView({ data, canPlay, onVoid }: Props) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-8">
        {data.games.map((g) => (
          <div key={g.slug} className="glass-panel p-4 flex flex-col">
            <p className="font-pixel text-xs text-white mb-1">{g.name}</p>
            {g.skills && <p className="text-[11px] text-slate-500 mb-3">{g.skills}</p>}
            <p className="text-[10px] uppercase tracking-widest text-slate-500">Best</p>
            <p className="text-2xl font-pixel text-neon-cyan">
              {g.best?.percent != null ? `${Math.round(g.best.percent)}%` : '—'}
            </p>
            <p className="text-xs text-slate-400 mb-3">
              {g.best ? `${formatScore(g.best)} · ${when(g.best.occurred_at)}` : 'Not played yet'}
              {g.attempts > 0 && <> · {g.attempts} attempt{g.attempts === 1 ? '' : 's'}</>}
            </p>
            {canPlay && (
              <div className="mt-auto">
                {g.available ? (
                  <Link to={`/play/${g.slug}`} className="neon-btn neon-btn-primary inline-block px-4 py-1.5 text-xs">
                    {g.attempts ? 'Play again' : 'Play'}
                  </Link>
                ) : (
                  <span className="text-xs text-slate-500">Coming soon</span>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      <h2 className="font-pixel text-sm text-white mb-3">Attempt history</h2>
      {data.history.length === 0 ? (
        <p className="text-sm text-slate-400 glass-panel p-6">No games played yet.</p>
      ) : (
        <div className="glass-panel overflow-x-auto">
          <table className="m-cards w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-widest text-slate-500 border-b border-white/10">
                <th className="px-4 py-3">When</th>
                <th className="px-4 py-3">Game</th>
                <th className="px-4 py-3">Score</th>
                <th className="px-4 py-3">%</th>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Status</th>
                {onVoid && <th className="px-4 py-3" />}
              </tr>
            </thead>
            <tbody>
              {data.history.map((a) => (
                <tr key={a.id} className={`border-b border-white/5 ${a.voided ? 'opacity-50' : ''}`}>
                  <td className="px-4 py-2 text-slate-400 whitespace-nowrap">{when(a.occurred_at)}</td>
                  <td className="px-4 py-2 text-slate-200">
                    {a.game_name || a.activity}
                    {a.game_name && a.activity !== a.game_name && <span className="block text-[11px] text-slate-500">{a.activity}</span>}
                    <span className={`block text-[11px] ${a.competition ? 'text-neon-purple' : 'text-slate-500'}`}>
                      {a.competition ? `Competition: ${a.competition}` : 'Practice'}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-slate-200">{formatScore(a)}</td>
                  <td className="px-4 py-2 text-slate-200">{a.percent != null ? `${Math.round(a.percent)}%` : '—'}</td>
                  <td className="px-4 py-2 text-slate-400">{formatDuration(a.duration_seconds)}</td>
                  <td className="px-4 py-2 text-xs">
                    {a.voided ? (
                      <span className="text-neon-pink" title={a.void_reason || undefined}>Voided</span>
                    ) : !a.completed ? (
                      <span className="text-slate-500">Not finished</span>
                    ) : !a.game_slug ? (
                      <span className="text-slate-500">Other activity</span>
                    ) : (
                      <span className="text-neon-cyan">Counted</span>
                    )}
                  </td>
                  {onVoid && (
                    <td className="px-4 py-2 text-right">
                      <button type="button" className="text-xs text-neon-cyan hover:underline" onClick={() => onVoid(a)}>
                        {a.voided ? 'Restore' : 'Void'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
