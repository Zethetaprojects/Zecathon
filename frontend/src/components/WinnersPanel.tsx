import { useEffect, useState } from 'react';
import { leaderboardApi, TrackWinners, WinnerRules } from '../api/leaderboard';
import { Track } from '../types';
import { formatError } from '../utils/formatError';
import { useConfirm } from '../hooks/useConfirm';

const PLACE = ['1st', '2nd', '3rd'];

/**
 * Organisers only: each track's suggested winners on the final submission round, with the
 * contest's winner rules (one winner per college across chosen tracks; pedigree institutes
 * first in others). Participants never see the rules or this panel.
 */
export default function WinnersPanel({ hackathonId, tracks, canEdit }: { hackathonId: number; tracks: Track[]; canEdit: boolean }) {
  const confirm = useConfirm();
  const [data, setData] = useState<{ round_number: number; places: number; tracks: TrackWinners[] } | null>(null);
  const [rules, setRules] = useState<WinnerRules>({ one_per_college_tracks: [], pedigree_tracks: [] });
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = () => {
    leaderboardApi.winners(hackathonId).then((r) => setData(r.data)).catch((e) => setError(formatError(e, 'Could not load the winners')));
    leaderboardApi.winnerRules(hackathonId).then((r) => setRules(r.data)).catch(() => {});
  };
  useEffect(load, [hackathonId]);

  if (!tracks.length) return null;
  const on = (key: keyof Pick<WinnerRules, 'one_per_college_tracks' | 'pedigree_tracks'>, id: number) => rules[key].includes(id);
  const toggle = (key: keyof Pick<WinnerRules, 'one_per_college_tracks' | 'pedigree_tracks'>, id: number) =>
    setRules((r) => ({ ...r, [key]: r[key].includes(id) ? r[key].filter((x) => x !== id) : [...r[key], id] }));
  const save = async () => {
    const ok = await confirm({
      title: 'Save the winner rules?',
      message: 'The suggested winners below are worked out again with these rules. Participants never see the rules.',
      confirmLabel: 'Save rules',
    });
    if (!ok) return;
    setBusy(true);
    setError('');
    try {
      await leaderboardApi.setWinnerRules(hackathonId, rules);
      setEditing(false);
      load();
    } catch (e) {
      setError(formatError(e, 'Could not save the rules'));
    } finally {
      setBusy(false);
    }
  };
  const anyRule = rules.one_per_college_tracks.length > 0 || rules.pedigree_tracks.length > 0;

  return (
    <section className="mt-8 p-5 rounded-xl border border-neon-purple/30 bg-neon-purple/[0.04]">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="font-pixel text-sm text-white">SUGGESTED WINNERS</h2>
          <p className="text-xs text-slate-400 mt-1 max-w-2xl">
            Top {data?.places ?? 3} per track on {data ? `round ${data.round_number}` : 'the final round'}
            {anyRule ? ', with this contest\'s winner rules applied' : ''}. Only organisers see this. Check the colleges, then confirm the winners yourselves.
          </p>
        </div>
        {canEdit && (
          <button type="button" onClick={() => setEditing(!editing)} className="px-3 py-1.5 rounded text-xs neon-btn neon-btn-ghost">
            {editing ? 'Cancel' : 'Winner rules'}
          </button>
        )}
      </div>

      {error && <p className="mb-3 text-sm text-neon-pink">{error}</p>}

      {editing && (
        <div className="mb-5 p-4 rounded-lg border border-white/10 bg-black/30">
          <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-6 gap-y-2 text-sm items-center">
            <span className="text-[11px] uppercase tracking-wider text-slate-500">Track</span>
            <span className="text-[11px] uppercase tracking-wider text-slate-500">One winner per college</span>
            <span className="text-[11px] uppercase tracking-wider text-slate-500">Pedigree institutes first</span>
            {tracks.map((t) => (
              <div key={t.id} className="contents">
                <span className="text-white">{t.name}</span>
                <input type="checkbox" className="justify-self-center" checked={on('one_per_college_tracks', t.id)} onChange={() => toggle('one_per_college_tracks', t.id)} aria-label={`${t.name}: one winner per college`} />
                <input type="checkbox" className="justify-self-center" checked={on('pedigree_tracks', t.id)} onChange={() => toggle('pedigree_tracks', t.id)} aria-label={`${t.name}: pedigree institutes first`} />
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 mt-3">
            One winner per college: across all ticked tracks, a college wins at most once (a team counts for every member's college; a better place, then a higher score, wins a clash).
            Pedigree first: teams with a member from an IIT, IIM, NIT, IIIT, BITS, IISc, IISER, AIIMS, ISI, IIFT, XLRI, FMS, DTU, NSUT, Jadavpur, an NLU, SPJIMR or MDI are placed ahead of the rest.
          </p>
          <button type="button" onClick={save} disabled={busy} className="mt-3 px-4 py-2 rounded neon-btn neon-btn-primary text-xs disabled:opacity-50">
            {busy ? 'Saving...' : 'Save rules'}
          </button>
        </div>
      )}

      {data && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.tracks.map((t) => (
            <div key={t.track_id} className="p-4 rounded-lg border border-white/10 bg-black/20">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <h3 className="text-sm font-semibold text-white">{t.track_name}</h3>
                {t.rules.includes('one_per_college') && <span className="px-2 py-0.5 rounded-full text-[10px] border border-neon-cyan/40 text-neon-cyan">One per college</span>}
                {t.rules.includes('pedigree_first') && <span className="px-2 py-0.5 rounded-full text-[10px] border border-neon-yellow/40 text-neon-yellow">Pedigree first</span>}
              </div>
              {t.winners.length === 0 ? (
                <p className="text-xs text-slate-500">No scored submissions yet.</p>
              ) : (
                <ol className="space-y-2">
                  {t.winners.map((w) => (
                    <li key={w.team_id} className="text-sm">
                      <span className="text-neon-yellow font-semibold mr-2">{PLACE[(w.place ?? 1) - 1] ?? `${w.place}th`}</span>
                      <span className="text-white">{w.team_name}</span>
                      <span className="text-slate-500"> · {w.percentage}% · leaderboard #{w.rank}</span>
                      <span className="block text-[11px] text-slate-400">
                        {w.colleges.length ? w.colleges.join(', ') : 'No college given'}
                        {w.pedigree ? ' · pedigree' : ''}
                        {w.missing_college && w.colleges.length ? ' · some members gave no college' : ''}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              {t.skipped.length > 0 && (
                <details className="mt-3">
                  <summary className="text-[11px] text-slate-400 cursor-pointer">{t.skipped.length} team{t.skipped.length === 1 ? '' : 's'} passed over</summary>
                  <ul className="mt-2 space-y-1">
                    {t.skipped.map((s) => (
                      <li key={s.team_id} className="text-[12px] text-slate-400">
                        <span className="text-slate-200">{s.team_name}</span> (#{s.rank}, {s.percentage}%): {s.reason}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {t.missing_college > 0 && t.rules.length > 0 && (
                <p className="mt-2 text-[11px] text-neon-pink">{t.missing_college} ranked team{t.missing_college === 1 ? ' has' : 's have'} members with no college on their profile: the rules can't check them.</p>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
