import { Fragment, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { authApi } from '../api/auth';
import { roundsApi } from '../api/rounds';
import { useAuth } from '../hooks/useAuth';
import { GameRoundScores, HackathonRound } from '../types';
import { formatError } from '../utils/formatError';
import { formatDateTime, isPast } from '../utils/hackathon';

/** "between X and Y" / "from X" / "until Y" for a game round's counting window. */
export function windowText(round: HackathonRound) {
  const from = round.window_start ? formatDateTime(round.window_start) : null;
  const until = round.window_end ? formatDateTime(round.window_end) : null;
  if (from && until) return `Attempts between ${from} and ${until} count.`;
  if (from) return `Attempts from ${from} count.`;
  if (until) return `Attempts until ${until} count.`;
  return 'Every attempt counts.';
}

export function ruleText(round: HackathonRound) {
  return round.attempt_rule === 'first'
    ? "Only each member's first attempt at each game counts, so replays don't change the score."
    : "Each member's best attempt at each game counts.";
}

/**
 * Organisers, judges and staff: a game round's team scores with every member's
 * counted percent per game.
 */
export function GameRoundScoresTable({ hackathonId, round }: { hackathonId: number; round: HackathonRound }) {
  const [data, setData] = useState<GameRoundScores | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    roundsApi
      .gameScores(hackathonId, round.number)
      .then((r) => setData(r.data))
      .catch((err) => setError(formatError(err, 'Could not load game scores')));
  }, [hackathonId, round.number, round.game_slugs?.join(','), round.attempt_rule, round.opens_at]);

  if (error) return <p className="text-xs text-neon-pink">{error}</p>;
  if (!data) return <p className="text-xs text-slate-500">Loading game scores...</p>;
  if (data.teams.length === 0) {
    return <p className="text-xs text-slate-500">{round.number > 1 ? 'Shortlist teams to see their game scores here.' : 'No teams yet.'}</p>;
  }
  const games = round.games ?? [];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-[10px] uppercase tracking-widest text-slate-500 border-b border-white/10">
            <th className="px-3 py-2">#</th>
            <th className="px-3 py-2">Team / member</th>
            {games.map((g) => (
              <th key={g.slug} className="px-3 py-2">{g.name}</th>
            ))}
            <th className="px-3 py-2">Score</th>
          </tr>
        </thead>
        <tbody>
          {data.teams.map((t, i) => (
            <Fragment key={t.team_id}>
              <tr className="border-b border-white/10">
                <td className="px-3 py-2 text-slate-500">{i + 1}</td>
                <td className="px-3 py-2 text-white font-semibold">{t.team_name}</td>
                {games.map((g) => (
                  <td key={g.slug} />
                ))}
                <td className="px-3 py-2 text-neon-cyan font-semibold">{t.score.toFixed(1)}%</td>
              </tr>
              {t.members.map((m) => (
                <tr key={`${t.team_id}-${m.user_id}`} className="border-b border-white/5 text-slate-300">
                  <td />
                  <td className="px-3 py-1.5 pl-6">
                    @{m.username}
                    {!m.zetheta_linked && <span className="ml-2 text-[11px] text-neon-pink">ZeTheta not connected</span>}
                  </td>
                  {games.map((g) => {
                    const v = m.best_percent[g.slug];
                    return (
                      <td key={g.slug} className="px-3 py-1.5">
                        {v == null ? '—' : `${Math.round(v)}%`}
                      </td>
                    );
                  })}
                  <td className="px-3 py-1.5">{m.score.toFixed(1)}%</td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
      <p className="text-[11px] text-slate-500 mt-2">
        A member's score is the average over the round's games (a game not played counts as 0); the team's score is the
        average of its members. Members must connect ZeTheta for their games to count.
      </p>
    </div>
  );
}

/**
 * Participants: the game rounds their team takes part in, with a Play button per game.
 * Scores reach Zeckathon through ZeTheta, so an unconnected account is asked to connect first.
 */
export function GameRoundCards({
  rounds,
  inRound,
}: {
  rounds: HackathonRound[];
  /** Whether the viewer's team takes part in this round (null = not in a team / signed out). */
  inRound: (round: HackathonRound) => boolean | null;
}) {
  const { user } = useAuth();
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState('');
  const gameRounds = rounds.filter((r) => r.kind === 'game' && (r.number === 1 || r.published));
  if (gameRounds.length === 0) return null;

  const connect = async () => {
    setLinking(true);
    try {
      const { data } = await authApi.zethetaLinkStart();
      window.location.href = data.url;
    } catch (err) {
      setError(formatError(err, 'Could not start connecting ZeTheta'));
      setLinking(false);
    }
  };

  return (
    <div className="space-y-4">
      {gameRounds.map((round) => {
        const taking = inRound(round);
        const closed = isPast(round.window_end);
        const notOpen = Boolean(round.window_start) && !isPast(round.window_start);
        return (
          <section key={round.number} className="glass-panel p-5 sm:p-6 border border-neon-purple/30">
            <p className="text-[10px] uppercase tracking-widest text-neon-purple mb-1">Round {round.number} · game round</p>
            <h2 className="text-lg font-semibold text-white mb-2">{round.name}</h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              This round is scored from the games below, not from a submission. {ruleText(round)} Your team's score is the
              average of its members, and a game a member hasn't played counts as 0, so every member should play.{' '}
              {windowText(round)}
            </p>
            {round.instructions && <p className="text-sm text-slate-200 whitespace-pre-line mt-3">{round.instructions}</p>}
            {error && <p className="text-xs text-neon-pink mt-3">{error}</p>}

            {taking === false ? (
              <p className="text-xs text-slate-400 mt-4">Your team is not taking part in this round.</p>
            ) : (
              <>
                {user && taking && !user.zetheta_linked && (
                  <div className="mt-4 px-4 py-3 rounded border border-neon-yellow/40 bg-neon-yellow/5 text-sm text-neon-yellow flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <span>Connect your ZeTheta account first. Games you play before connecting don't count for your team.</span>
                    <button type="button" onClick={connect} disabled={linking} className="neon-btn neon-btn-primary px-4 py-1.5 text-xs whitespace-nowrap">
                      {linking ? 'Opening ZeTheta...' : 'Connect ZeTheta'}
                    </button>
                  </div>
                )}
                <div className="flex flex-wrap gap-2 mt-4">
                  {(round.games ?? []).map((g) =>
                    !g.available ? (
                      <span key={g.slug} className="px-3 py-1.5 text-xs text-slate-500 border border-white/10 rounded">
                        {g.name} · coming soon
                      </span>
                    ) : taking && user?.zetheta_linked && !closed && !notOpen ? (
                      <Link key={g.slug} to={`/play/${g.slug}`} className="neon-btn neon-btn-primary px-4 py-1.5 text-xs">
                        Play {g.name}
                      </Link>
                    ) : (
                      <span key={g.slug} className="px-3 py-1.5 text-xs text-slate-300 border border-white/15 rounded">
                        {g.name}
                      </span>
                    ),
                  )}
                </div>
                <p className="text-[11px] text-slate-500 mt-3">
                  {closed
                    ? 'This round has closed.'
                    : notOpen
                      ? `Opens ${formatDateTime(round.window_start)}.`
                      : !user
                        ? 'Log in and join a team to play for this hackathon.'
                        : taking === null
                          ? 'Join a team to play for this hackathon.'
                          : `Results appear on the leaderboard once the organisers publish them.`}
                </p>
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
