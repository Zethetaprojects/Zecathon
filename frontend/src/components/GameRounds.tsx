import { Fragment, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { authApi } from '../api/auth';
import { gamesApi } from '../api/games';
import { roundsApi } from '../api/rounds';
import { useAuth } from '../hooks/useAuth';
import { GameProgress, GameRoundScores, GameStatus, HackathonRound, Track } from '../types';
import { formatError } from '../utils/formatError';
import { formatDateTime } from '../utils/hackathon';
import Countdown from './Countdown';
import GameScoringInfo from './GameScoring';

const REFRESH_MS = 30_000;

/** "between X and Y" / "from X" / "until Y" for a game round's counting window. */
export function windowText(round: { window_start?: string | null; window_end?: string | null }) {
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

const statusStyle: Record<GameStatus, string> = {
  upcoming: 'border-neon-yellow/40 text-neon-yellow',
  live: 'border-neon-cyan/50 text-neon-cyan bg-neon-cyan/10',
  closed: 'border-white/15 text-slate-400',
};

export function GameStatusBadge({ status }: { status?: GameStatus | null }) {
  if (!status) return null;
  return (
    <span className={`px-2.5 py-1 rounded text-[10px] uppercase tracking-wider border ${statusStyle[status]}`}>
      {status === 'live' ? '● Live' : status === 'upcoming' ? 'Upcoming' : 'Closed'}
    </span>
  );
}

/** Countdown to the round opening (upcoming) or closing (live). */
export function GameRoundClock({ round }: { round: { game_status?: GameStatus | null; window_start?: string | null; window_end?: string | null } }) {
  if (round.game_status === 'upcoming' && round.window_start)
    return <Countdown targetDate={round.window_start} label="Opens in" className="text-xs" />;
  if (round.game_status === 'live' && round.window_end)
    return <Countdown targetDate={round.window_end} label="Closes in" className="text-xs" />;
  return null;
}

const pct = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v)}%`);

/** Whether some game in the round is played through ZeTheta sign-in (not a Zeckathon launch). */
export const needsZetheta = (round: HackathonRound) => (round.games ?? []).some((g) => !g.launch);

function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const blob = new Blob([rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Organisers, judges and staff: a game round's team scores with every member's
 * counted percent per game. Refreshes itself while the round is live.
 */
export function GameRoundScoresTable({ hackathonId, round }: { hackathonId: number; round: HackathonRound }) {
  const [data, setData] = useState<GameRoundScores | null>(null);
  const [error, setError] = useState('');
  const [updated, setUpdated] = useState<Date | null>(null);

  const load = useCallback(() => {
    roundsApi
      .gameScores(hackathonId, round.number)
      .then((r) => {
        setData(r.data);
        setUpdated(new Date());
        setError('');
      })
      .catch((err) => setError(formatError(err, 'Could not load game scores')));
  }, [hackathonId, round.number]);

  useEffect(() => {
    load();
  }, [load, round.game_slugs?.join(','), round.attempt_rule, round.opens_at, round.window_end]);

  useEffect(() => {
    if (data?.status !== 'live') return;
    const t = window.setInterval(load, REFRESH_MS);
    return () => window.clearInterval(t);
  }, [data?.status, load]);

  const games = round.games ?? [];

  const exportCsv = () => {
    if (!data) return;
    const rows: (string | number | null | undefined)[][] = [
      ['Rank', 'Team', 'Member', 'ZeTheta connected', ...games.map((g) => `${g.name} (%)`), 'Score (%)', 'Last counted attempt (UTC)'],
    ];
    data.teams.forEach((t, i) => {
      rows.push([i + 1, t.team_name, '(team)', '', ...games.map(() => ''), t.score.toFixed(2), t.finished_at ?? '']);
      for (const m of t.members)
        rows.push(['', t.team_name, m.username, m.zetheta_linked ? 'yes' : 'no',
          ...games.map((g) => m.best_percent[g.slug]?.toFixed(2) ?? ''), m.score.toFixed(2), m.finished_at ?? '']);
    });
    downloadCsv(`${round.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-game-scores.csv`, rows);
  };

  if (error && !data) return <p className="text-xs text-neon-pink">{error}</p>;
  if (!data) return <p className="text-xs text-slate-500">Loading game scores...</p>;

  const toolbar = (
    <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-[11px] text-slate-500">
      <span>
        {data.teams.reduce((n, t) => n + t.members_played, 0)} of {data.teams.reduce((n, t) => n + t.members.length, 0)} players
        have a counted attempt
        {updated && ` · updated ${updated.toLocaleTimeString()}`}
        {data.status === 'live' && ' · refreshes every 30 s'}
      </span>
      <span className="flex gap-2">
        <button type="button" onClick={load} className="px-3 py-1 rounded border border-white/15 text-slate-300 hover:text-white">
          Refresh
        </button>
        <button type="button" onClick={exportCsv} disabled={data.teams.length === 0}
          className="px-3 py-1 rounded border border-neon-cyan/40 text-neon-cyan hover:bg-neon-cyan/10 disabled:opacity-40">
          Download CSV
        </button>
      </span>
    </div>
  );

  if (data.teams.length === 0) {
    return (
      <>
        {toolbar}
        <p className="text-xs text-slate-500">{round.number > 1 ? 'Shortlist teams to see their game scores here.' : 'No teams yet.'}</p>
      </>
    );
  }
  return (
    <div>
      {toolbar}
      <div className="overflow-x-auto">
        <table className="m-cards w-full text-sm">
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
                  <td className="px-3 py-2 text-white font-semibold">
                    {t.team_name}
                    <span className="ml-2 text-[11px] font-normal text-slate-500">{t.members_played}/{t.members.length} played</span>
                  </td>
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
                      {!m.zetheta_linked && needsZetheta(round) && <span className="ml-2 text-[11px] text-neon-pink">ZeTheta not connected</span>}
                    </td>
                    {games.map((g) => (
                      <td key={g.slug} className="px-3 py-1.5">{pct(m.best_percent[g.slug])}</td>
                    ))}
                    <td className="px-3 py-1.5">{m.score.toFixed(1)}%</td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-500 mt-2">
        A member's score is the average over the round's games (a game not played counts as 0); the team's score is the
        average of its members. Equal scores rank the team that finished first higher.
        {needsZetheta(round) && ' For games played through ZeTheta sign-in, members must connect ZeTheta for their games to count.'}
      </p>
    </div>
  );
}

/** A participant's own team in a game round: who has played, their own scores, and the team score once published. */
function TeamProgress({ hackathonId, round }: { hackathonId: number; round: HackathonRound }) {
  const [data, setData] = useState<GameProgress | null>(null);

  const load = useCallback(() => {
    roundsApi.myGameProgress(hackathonId, round.number).then((r) => setData(r.data)).catch(() => setData(null));
  }, [hackathonId, round.number]);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (data?.status !== 'live') return;
    const t = window.setInterval(load, REFRESH_MS);
    return () => window.clearInterval(t);
  }, [data?.status, load]);

  if (!data || !data.taking_part) return null;
  const games = round.games ?? [];
  return (
    <div className="mt-4 rounded-lg border border-white/10 bg-black/20 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <p className="text-xs text-slate-300">
          <span className="text-white font-semibold">{data.team_name}</span> ·{' '}
          {data.members.filter((m) => Object.values(m.played).some(Boolean)).length} of {data.members.length} members have played
        </p>
        <p className="text-xs">
          {data.results_published && data.team_score != null ? (
            <span className="text-neon-cyan font-semibold">Team score {data.team_score.toFixed(1)}%</span>
          ) : (
            <span className="text-slate-500">Team score appears when the organisers publish results</span>
          )}
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="m-cards w-full text-sm">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-widest text-slate-500 border-b border-white/10">
              <th className="px-2 py-1.5">Member</th>
              {games.map((g) => (
                <th key={g.slug} className="px-2 py-1.5">{g.name}</th>
              ))}
              <th className="px-2 py-1.5">Score</th>
            </tr>
          </thead>
          <tbody>
            {data.members.map((m) => (
              <tr key={m.user_id} className="border-b border-white/5 text-slate-300">
                <td className="px-2 py-1.5">
                  @{m.username}
                  {m.you && <span className="ml-1 text-[11px] text-neon-cyan">(you)</span>}
                  {!m.zetheta_linked && needsZetheta(round) && <span className="ml-2 text-[11px] text-neon-pink">ZeTheta not connected</span>}
                </td>
                {games.map((g) => (
                  <td key={g.slug} className="px-2 py-1.5">
                    {m.percent ? pct(m.percent[g.slug]) : m.played[g.slug] ? <span className="text-neon-cyan">✓ played</span> : '—'}
                  </td>
                ))}
                <td className="px-2 py-1.5">{m.score != null ? `${m.score.toFixed(1)}%` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-500 mt-2">
        Scores appear here as soon as the game reports them, usually right after you finish. This updates every 30 seconds
        while the round is live.
      </p>
    </div>
  );
}

/**
 * Participants: the game rounds their team takes part in, with status, a countdown,
 * Play buttons and their team's progress. Scores reach Zeckathon through ZeTheta, so an
 * unconnected account is asked to connect first.
 */
/** The full scoring explanation for a game round: per game, per player, per team. */
export function GameRoundScoring({ round }: { round: HackathonRound }) {
  const games = round.games ?? [];
  return (
    <div className="mt-4 rounded border border-white/10 bg-black/20 p-4">
      <p className="text-[10px] uppercase tracking-widest text-slate-400 mb-3">How this round is scored</p>
      <ol className="list-decimal pl-5 space-y-3 text-sm text-slate-300 leading-relaxed">
        <li>
          Each game gives you a score from 0 to 100%. Every game scores differently:
          <div className="mt-2 space-y-2">
            {games.map((g) => <GameScoringInfo key={g.slug} name={g.name} scoring={g.scoring} compact />)}
          </div>
        </li>
        <li>
          {ruleText(round)}{' '}
          {games.length > 1
            ? "Your round score is the average of your scores across the round's games. A game you haven't played counts as 0."
            : 'That is your round score. If you don\'t play, your score is 0.'}
        </li>
        <li>
          Your team's score is the average of its members' round scores, shown out of 1000 (for example 62.8% is 628).
          If two teams have the same score, the team that finished first ranks higher.
        </li>
      </ol>
    </div>
  );
}

export function GameRoundCards({
  hackathonId,
  rounds,
  inRound,
  trackId,
  tracks = [],
}: {
  hackathonId: number;
  rounds: HackathonRound[];
  /** Whether the viewer's team takes part in this round (null = not in a team / signed out / organiser). */
  inRound: (round: HackathonRound) => boolean | null;
  /** Tracks: the viewer's team's track (null = not picked yet); undefined = not in a team, shows every game. */
  trackId?: number | null;
  tracks?: Track[];
}) {
  const { user } = useAuth();
  const [linking, setLinking] = useState(false);
  const [launching, setLaunching] = useState('');
  const [error, setError] = useState('');
  const gameRounds = rounds.filter((r) => r.kind === 'game' && (r.number === 1 || r.published));

  // Games send players back to /hackathons/<id>#round-<n> (the launch token's return_url).
  const shown = gameRounds.length > 0;
  useEffect(() => {
    if (shown && window.location.hash.startsWith('#round-')) {
      document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'start' });
    }
  }, [shown]);
  if (!shown) return null;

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

  // Zeckathon signs a short-lived launch token; the game opens this round's instance for the player.
  const play = async (round: HackathonRound, slug: string) => {
    setLaunching(`${round.number}:${slug}`);
    setError('');
    try {
      const { data } = await gamesApi.launch(hackathonId, round.number, slug);
      window.location.href = data.url;
    } catch (err) {
      setError(formatError(err, 'Could not open the game'));
      setLaunching('');
    }
  };

  return (
    <div className="space-y-4">
      {gameRounds.map((full) => {
        const taking = inRound(full);
        const live = full.game_status === 'live';
        // A team sees the common games and its own track's games; without a track, the track games stay locked.
        const trackOf = (g: { track_id?: number | null }) => tracks.find((t) => t.id === g.track_id)?.name;
        // Without a track (trackId null) only the common games are playable; the track games show as locked chips.
        const round = {
          ...full,
          games: (full.games ?? []).filter((g) => g.track_id == null || trackId === undefined || g.track_id === trackId),
        };
        const lockedGames = trackId === null ? (full.games ?? []).filter((g) => g.track_id != null) : [];
        const locked = (g: { track_id?: number | null }) => g.track_id != null && trackId === null;
        return (
          <section key={round.number} id={`round-${round.number}`} className="glass-panel p-5 sm:p-6 border border-neon-purple/30 scroll-mt-24">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
              <p className="text-[10px] uppercase tracking-widest text-neon-purple">Round {round.number} · game round</p>
              <div className="flex items-center gap-3">
                <GameRoundClock round={round} />
                <GameStatusBadge status={round.game_status} />
              </div>
            </div>
            <h2 className="text-lg font-semibold text-white mb-2">{round.name}</h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              This round is scored from the games below, not from a submission. Every member of the team should play.{' '}
              {windowText(round)}
            </p>
            <GameRoundScoring round={round} />
            {round.instructions && <p className="text-sm text-slate-200 whitespace-pre-line mt-3">{round.instructions}</p>}
            {error && <p className="text-xs text-neon-pink mt-3">{error}</p>}

            {taking === false ? (
              <p className="text-xs text-slate-400 mt-4">Your team is not taking part in this round.</p>
            ) : (
              <>
                {user && taking && !user.zetheta_linked && needsZetheta(round) && round.game_status !== 'closed' && (
                  <div className="mt-4 px-4 py-3 rounded border border-neon-yellow/40 bg-neon-yellow/5 text-sm text-neon-yellow flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <span>
                      Connect your ZeTheta account first
                      {(round.games ?? []).some((g) => g.launch) ? ' for the games marked "ZeTheta sign-in"' : ''}. Games you play before
                      connecting don't count for your team.
                    </span>
                    <button type="button" onClick={connect} disabled={linking} className="neon-btn neon-btn-primary px-4 py-1.5 text-xs whitespace-nowrap">
                      {linking ? 'Opening ZeTheta...' : 'Connect ZeTheta'}
                    </button>
                  </div>
                )}
                <div className="flex flex-wrap gap-2 mt-4">
                  {[...(round.games ?? []), ...lockedGames].map((g) =>
                    locked(g) ? (
                      <span key={g.slug} className="px-3 py-1.5 text-xs text-slate-500 border border-white/10 rounded" title="Pick your team's track to play its track game">
                        {g.name} · {trackOf(g)} track
                      </span>
                    ) : !g.available ? (
                      <span key={g.slug} className="px-3 py-1.5 text-xs text-slate-500 border border-white/10 rounded">
                        {g.name} · coming soon
                      </span>
                    ) : taking && live && g.launch ? (
                      <button
                        key={g.slug}
                        type="button"
                        onClick={() => play(round, g.slug)}
                        disabled={Boolean(launching)}
                        className="neon-btn neon-btn-primary px-4 py-1.5 text-xs disabled:opacity-60"
                      >
                        {launching === `${round.number}:${g.slug}` ? `Opening ${g.name}...` : `Play ${g.name}`}
                      </button>
                    ) : taking && live && user?.zetheta_linked ? (
                      <Link key={g.slug} to={`/play/${g.slug}`} className="neon-btn neon-btn-primary px-4 py-1.5 text-xs">
                        Play {g.name} <span className="opacity-70">· ZeTheta sign-in</span>
                      </Link>
                    ) : (
                      <span key={g.slug} className="px-3 py-1.5 text-xs text-slate-300 border border-white/15 rounded">
                        {g.name}
                        {g.track_id != null && trackId === undefined ? ` · ${trackOf(g)} track` : ''}
                      </span>
                    ),
                  )}
                </div>
                <p className="text-[11px] text-slate-500 mt-3">
                  {round.game_status === 'closed'
                    ? 'This round has closed. Attempts made after the deadline do not count.'
                    : round.game_status === 'upcoming'
                      ? round.window_start
                        ? `The games open for this round on ${formatDateTime(round.window_start)}.`
                        : 'The games open when the organisers start this round.'
                      : !user
                        ? 'Log in and join a team to play for this hackathon.'
                        : taking === null
                          ? 'Join a team to play for this hackathon.'
                          : 'Play before the round closes. Results appear on the leaderboard once the organisers publish them.'}
                </p>
                {user && taking && lockedGames.length > 0 && (
                  <p className="text-xs text-neon-yellow mt-3">
                    Pick your team's track (above) to unlock your track game. Until then it counts as 0 in your round score.
                  </p>
                )}
                {user && taking && <TeamProgress hackathonId={hackathonId} round={round} />}
                {round.results_published && (
                  <Link to={`/hackathons/${hackathonId}/leaderboard`} className="inline-block mt-3 text-xs text-neon-cyan hover:text-white">
                    See the {round.name} leaderboard →
                  </Link>
                )}
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
