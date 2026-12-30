import { useEffect, useState } from 'react';
import { TrackStatRow, TrackStats, tracksApi } from '../api/tracks';

// Bar colour; a page can set --ta-bar (the admin panel uses its lilac).
const BAR = 'var(--ta-bar, #ffd21f)';
const MUTED = '#64748b';

/** Organisers: how teams split across the tracks (picked at registration) and picks per day. */
export default function TrackAnalytics({ hackathonId, emptyText }: { hackathonId: number; emptyText?: string }) {
  const [stats, setStats] = useState<TrackStats | null>(null);
  const [days, setDays] = useState(14);

  useEffect(() => {
    tracksApi.stats(hackathonId, days).then((r) => setStats(r.data)).catch(() => setStats(null));
  }, [hackathonId, days]);

  if (!stats) return null;
  if (stats.tracks.length === 0) return emptyText ? <p className="glass-panel p-4 mb-6 text-sm text-slate-400">{emptyText}</p> : null;
  const rows: TrackStatRow[] = [...stats.tracks, ...(stats.no_track.teams ? [stats.no_track] : [])];
  const maxTeams = Math.max(1, ...rows.map((r) => r.teams));
  const maxDay = Math.max(1, ...rows.flatMap((r) => r.daily));
  const picked = stats.total_teams - stats.no_track.teams;
  const dayLabel = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

  return (
    <section className="glass-panel p-6 mb-6" aria-label="Track selection">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-slate-500 mb-1">Track selection</p>
          <p className="text-sm text-slate-300">
            <b className="text-white text-lg">{picked}</b> of {stats.total_teams} teams have a track
            {stats.no_track.teams > 0 && <span className="text-slate-400"> · {stats.no_track.teams} still to pick</span>}
            <span className="text-slate-500"> · {stats.total_participants} participants</span>
          </p>
        </div>
        <div className="flex gap-1" role="group" aria-label="Days shown">
          {[7, 14, 30].map((d) => (
            <button key={d} type="button" onClick={() => setDays(d)}
              className={`px-3 py-1 rounded text-xs border ${days === d ? 'border-neon-yellow text-neon-yellow' : 'border-white/10 text-slate-400 hover:text-white'}`}>
              {d} days
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[640px]">
          <thead>
            <tr className="text-[11px] uppercase tracking-wider text-slate-500 text-left">
              <th className="py-2 pr-3 font-normal">Track</th>
              <th className="py-2 pr-3 font-normal w-[34%]">Teams</th>
              <th className="py-2 pr-3 font-normal text-right">Participants</th>
              <th className="py-2 pr-3 font-normal text-right">Solo</th>
              <th className="py-2 pr-3 font-normal text-right">Last 7 days</th>
              <th className="py-2 font-normal">Picks per day</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const none = r.track_id == null;
              const color = none ? MUTED : BAR;
              return (
                <tr key={r.track_id ?? 'none'} className="border-t border-white/5">
                  <td className="py-2.5 pr-3">
                    <span className={none ? 'text-slate-400 italic' : 'text-white'}>{r.name}</span>
                    {r.label && <span className="ml-2 text-[10px] uppercase tracking-wider text-slate-500">{r.label}</span>}
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="flex items-center gap-2" title={`${r.name}: ${r.teams} team${r.teams === 1 ? '' : 's'} (${r.share}%)`}>
                      <div className="flex-1 h-2.5">
                        <div className="h-full rounded-r" style={{ width: `${(r.teams / maxTeams) * 100}%`, minWidth: r.teams ? 3 : 0, background: color }} />
                      </div>
                      <span className="tabular-nums text-slate-200 w-16 text-right">{r.teams} <small className="text-slate-500">{r.share}%</small></span>
                    </div>
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-slate-200">{r.participants}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-slate-400">{r.solo_teams}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-slate-200">{none ? '–' : `+${r.new_7d}`}</td>
                  <td className="py-2.5">
                    {none ? <span className="text-[11px] text-slate-500">Registered before track choice</span> : (
                      <div className="flex items-end gap-[2px] h-6" aria-label={`Picks per day for ${r.name}`}>
                        {r.daily.map((n, i) => (
                          <div key={stats.days[i]} className="flex-1 h-full flex items-end" title={`${dayLabel(stats.days[i])}: ${n} pick${n === 1 ? '' : 's'}`}>
                            <div className="w-full rounded-t-sm" style={{ height: n ? `${Math.max(12, (n / maxDay) * 100)}%` : 1, background: n ? color : 'rgba(255,255,255,.12)' }} />
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-500 mt-3">
        Teams pick their track when they register. "Picks per day" counts when a team chose or last changed its track ({dayLabel(stats.days[0])} – {dayLabel(stats.days[stats.days.length - 1])}); teams that picked before this was recorded count on the day they registered.
      </p>
    </section>
  );
}
