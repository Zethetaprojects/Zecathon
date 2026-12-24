import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { hackathonsApi } from '../api/hackathons';
import { leaderboardApi } from '../api/leaderboard';
import { roundsApi, RoundSettings } from '../api/rounds';
import { gamesApi } from '../api/games';
import { AttemptRule, Game, Hackathon, HackathonRound, LeaderboardEntry, RoundKind, Team, Track } from '../types';
import { TracksManager } from '../components/Tracks';
import JudgesManager from '../components/JudgesManager';
import { formatError } from '../utils/formatError';
import { formatDateTime, isPast, toDatetimeLocalValue } from '../utils/hackathon';
import { useConfirm } from '../hooks/useConfirm';
import PageLayout from '../components/PageLayout';
import BackButton from '../components/BackButton';
import LoadingScreen from '../components/LoadingScreen';
import DateTimeInput from '../components/DateTimeInput';
import HackathonGameScores from '../components/HackathonGameScores';
import { GameRoundClock, GameRoundScoresTable, GameStatusBadge, windowText } from '../components/GameRounds';

interface Draft {
  name: string;
  instructions: string;
  deadline: string;
  judgeWeight: number;
  kind: RoundKind;
  gameSlugs: string[];
  opensAt: string;
  attemptRule: AttemptRule;
  /** Tracks: empty = every track. */
  trackIds: number[];
  trackGames: Record<string, string[]>;
  openTo: 'shortlist' | 'everyone';
  /** Per-game round settings as typed, {"<slug>": {"timeLimitSeconds": "480"}}. */
  gameSettings: Record<string, Record<string, string>>;
}

const draftOf = (r: HackathonRound): Draft => ({
  name: r.name === `Round ${r.number}` ? '' : r.name,
  instructions: r.instructions ?? '',
  deadline: toDatetimeLocalValue(r.submission_deadline),
  judgeWeight: r.judge_weight,
  kind: r.kind ?? 'submission',
  gameSlugs: r.game_slugs ?? [],
  opensAt: toDatetimeLocalValue(r.opens_at),
  attemptRule: r.attempt_rule ?? 'best',
  trackIds: r.track_ids ?? [],
  trackGames: r.track_games ?? {},
  openTo: r.open_to ?? 'shortlist',
  gameSettings: Object.fromEntries(
    Object.entries(r.game_settings ?? {}).map(([slug, v]) => [slug, Object.fromEntries(Object.entries(v).map(([k, n]) => [k, String(n)]))]),
  ),
});

function interviewLabel(r: HackathonRound) {
  const i = r.interview;
  if (!i) return 'questions not set up yet';
  if (i.status === 'generating') return 'drafting questions';
  if (i.status === 'failed') return 'drafting failed';
  return i.published ? 'questions published' : 'questions in review';
}

function weightLabel(w: number) {
  if (w === 0) return 'AI evaluation only';
  if (w === 100) return "Judges' marks only";
  return `${100 - w}% AI · ${w}% judges`;
}

/**
 * Organiser page for a hackathon's rounds: round 1 is the hackathon itself; later
 * rounds are for the teams the organiser shortlists, and open once published.
 */
export default function HackathonRounds() {
  const { id } = useParams<{ id: string }>();
  const hackathonId = Number(id);
  const confirm = useConfirm();

  const [hackathon, setHackathon] = useState<Hackathon | null>(null);
  const [games, setGames] = useState<Game[]>([]);
  const [rounds, setRounds] = useState<HackathonRound[]>([]);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [shortlists, setShortlists] = useState<Record<number, number[]>>({});
  const [boards, setBoards] = useState<Record<number, LeaderboardEntry[]>>({});
  const [topN, setTopN] = useState<Record<number, string>>({});
  const [perTrack, setPerTrack] = useState<Record<number, boolean>>({});
  const [tracks, setHackathonTracks] = useState<Track[]>([]);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const flash = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 4000);
  };

  const applyRounds = (list: HackathonRound[]) => {
    setRounds(list);
    setDrafts(Object.fromEntries(list.map((r) => [r.number, draftOf(r)])));
    setShortlists(Object.fromEntries(list.map((r) => [r.number, r.shortlisted_team_ids ?? []])));
  };

  const load = async () => {
    try {
      const [h, r] = await Promise.all([hackathonsApi.get(hackathonId), roundsApi.list(hackathonId)]);
      setHackathon(h.data);
      applyRounds(r.data);
      // Results of every round, to shortlist from the previous one.
      const results = await Promise.allSettled(r.data.map((x) => leaderboardApi.get(hackathonId, x.number)));
      setBoards(
        Object.fromEntries(
          results.map((res, i) => [r.data[i].number, res.status === 'fulfilled' ? res.value.data : []]),
        ),
      );
    } catch (err) {
      setError(formatError(err, 'Failed to load rounds'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    gamesApi.list().then((r) => setGames(r.data)).catch(() => setGames([]));
  }, [hackathonId]);

  const teams: Team[] = useMemo(
    () => [...(hackathon?.teams ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    [hackathon?.teams],
  );

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy((b) => ({ ...b, [key]: true }));
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(formatError(err, 'Something went wrong'));
    } finally {
      setBusy((b) => ({ ...b, [key]: false }));
    }
  };

  const replaceRound = (updated: HackathonRound) => {
    setRounds((list) => list.map((r) => (r.number === updated.number ? updated : r)));
    setDrafts((d) => ({ ...d, [updated.number]: draftOf(updated) }));
    setShortlists((s) => ({ ...s, [updated.number]: updated.shortlisted_team_ids ?? [] }));
  };

  const saveSettings = (round: HackathonRound) =>
    run(`save-${round.number}`, async () => {
      const d = drafts[round.number];
      const anyTrackGame = Object.values(d.trackGames).some((v) => v.length);
      if (d.kind === 'game' && d.gameSlugs.length === 0 && !anyTrackGame) throw new Error('Pick at least one game for a game round.');
      const payload: RoundSettings = { name: d.name.trim() || null, judge_weight: d.judgeWeight, kind: d.kind };
      if (tracks.length) payload.track_ids = d.trackIds.length ? d.trackIds : null;
      if (round.number > 1) payload.open_to = d.openTo;
      if (round.number > 1 || d.kind !== 'submission') payload.instructions = d.instructions.trim() || null;
      if (round.number > 1 || d.kind !== 'submission') payload.submission_deadline = d.deadline ? new Date(d.deadline).toISOString() : null;
      if (d.kind === 'interview') payload.opens_at = d.opensAt ? new Date(d.opensAt).toISOString() : null;
      if (d.kind === 'game') {
        payload.game_slugs = d.gameSlugs;
        if (tracks.length) payload.track_games = d.trackGames;
        payload.attempt_rule = d.attemptRule;
        payload.opens_at = d.opensAt ? new Date(d.opensAt).toISOString() : null;
        const settings: Record<string, Record<string, number>> = {};
        for (const [slug, values] of Object.entries(d.gameSettings)) {
          for (const [key, raw] of Object.entries(values)) {
            if (raw.trim() === '') continue;
            const n = Number(raw);
            const g = games.find((x) => x.slug === slug);
            const label = g?.round_settings?.find((o) => o.key === key)?.label ?? key;
            if (!Number.isInteger(n)) throw new Error(`${g?.name ?? slug}: ${label} must be a whole number.`);
            (settings[slug] ??= {})[key] = n;
          }
        }
        payload.game_settings = settings;
      }
      const { data } = await roundsApi.update(hackathonId, round.number, payload);
      replaceRound(data);
      const failed = (data.game_sync ?? []).filter((s) => !s.ok);
      if (failed.length) {
        setError(`${data.name} saved, but ${failed.map((s) => s.message).join('; ')}. Players can't launch ${failed.length === 1 ? 'that game' : 'those games'} until it works: save again to retry.`);
      } else {
        const ready = (data.game_sync ?? []).map((s) => s.name);
        flash(`${data.name} saved.${ready.length ? ` Round ready on ${ready.join(', ')}.` : ''}`);
      }
    });

  const addRound = () =>
    run('add', async () => {
      const { data } = await roundsApi.add(hackathonId, {});
      setRounds((list) => [...list, data]);
      setDrafts((d) => ({ ...d, [data.number]: draftOf(data) }));
      setShortlists((s) => ({ ...s, [data.number]: [] }));
      setBoards((b) => ({ ...b, [data.number]: [] }));
      flash(`Round ${data.number} added. Name it, shortlist teams, then publish it.`);
    });

  const removeRound = async (round: HackathonRound) => {
    const ok = await confirm({
      title: `Remove ${round.name}?`,
      message: 'The round, its settings and its shortlist are deleted. This is only possible before any team submits to it.',
      confirmLabel: 'Remove round',
      tone: 'danger',
    });
    if (!ok) return;
    run(`remove-${round.number}`, async () => {
      await roundsApi.remove(hackathonId, round.number);
      setRounds((list) => list.filter((r) => r.number !== round.number));
      flash(`${round.name} removed.`);
    });
  };

  const saveShortlist = (round: HackathonRound) =>
    run(`shortlist-${round.number}`, async () => {
      const { data } = await roundsApi.setShortlist(hackathonId, round.number, shortlists[round.number] ?? []);
      replaceRound(data);
      flash(`Shortlist saved: ${data.shortlisted_team_ids?.length ?? 0} team(s).`);
    });

  const setPublished = async (round: HackathonRound, published: boolean) => {
    const saved = round.shortlisted_team_ids ?? [];
    const pending = shortlists[round.number] ?? [];
    const unsaved = saved.length !== pending.length || pending.some((t) => !saved.includes(t));
    if (published && unsaved && round.open_to !== 'everyone') {
      setError('Save the shortlist before publishing the round.');
      return;
    }
    const ok = await confirm(
      published
        ? {
            title: `Publish ${round.name}?`,
            message: (
              <>
                {round.open_to === 'everyone' ? 'Every team' : `The ${saved.length} shortlisted team${saved.length === 1 ? '' : 's'}`}
                {round.track_ids ? ` (in ${round.track_ids.map((t) => tracks.find((x) => x.id === t)?.name).filter(Boolean).join(', ')})` : ''} will see that they advanced and can {round.kind === 'game' ? "play the round's games" : round.kind === 'interview' ? 'take the AI interview' : 'submit'}
                {round.submission_deadline ? ` until ${formatDateTime(round.submission_deadline)}` : ''}. Everyone else sees that
                they were not shortlisted, and the round's leaderboard becomes public.
              </>
            ),
            confirmLabel: 'Publish round',
          }
        : {
            title: `Hide ${round.name} again?`,
            message: 'Teams can no longer see the shortlist or submit to this round until you publish it again.',
            confirmLabel: 'Unpublish',
            tone: 'danger',
          },
    );
    if (!ok) return;
    run(`publish-${round.number}`, async () => {
      const { data } = await roundsApi.update(hackathonId, round.number, { published });
      replaceRound(data);
      flash(published ? `${data.name} is live for the shortlisted teams.` : `${data.name} is hidden again.`);
    });
  };

  const setResultsPublished = async (round: HackathonRound, publish: boolean) => {
    const ok = await confirm(
      publish
        ? {
            title: `Publish the results of ${round.name}?`,
            message: 'Teams and anyone with the leaderboard link will see every score and the ranking for this round.',
            confirmLabel: 'Publish results',
          }
        : {
            title: `Hide the results of ${round.name}?`,
            message: 'Teams and the public will see "Results not published yet" until you publish again.',
            confirmLabel: 'Hide results',
            tone: 'danger',
          },
    );
    if (!ok) return;
    run(`results-${round.number}`, async () => {
      const { data } = await roundsApi.update(hackathonId, round.number, { results_published: publish });
      replaceRound(data);
      flash(publish ? `Results of ${data.name} are public.` : `Results of ${data.name} are private again.`);
    });
  };

  /** Best score per team in a round's results, for shortlisting. */
  const resultsByTeam = (number: number) => {
    const map = new Map<number, LeaderboardEntry>();
    for (const e of boards[number] ?? []) {
      const prev = map.get(e.team_id);
      if (!prev || e.total_score > prev.total_score) map.set(e.team_id, e);
    }
    return map;
  };

  const pickTop = (round: HackathonRound) => {
    const n = Number(topN[round.number]);
    if (!Number.isInteger(n) || n < 1) {
      setError('Enter how many teams to pick, e.g. 10.');
      return;
    }
    const ranked = [...resultsByTeam(round.number - 1).values()].sort((a, b) => b.total_score - a.total_score);
    let picked: number[];
    if (perTrack[round.number]) {
      // "Per track": the hackathon's tracks when it has some, else per problem statement.
      const byTrack = new Map<number, LeaderboardEntry[]>();
      for (const e of ranked) {
        const key = (tracks.length ? e.track_id : e.problem_statement_id) ?? 0;
        (byTrack.get(key) ?? byTrack.set(key, []).get(key)!).push(e);
      }
      picked = [...byTrack.values()].flatMap((list) => list.slice(0, n).map((e) => e.team_id));
    } else {
      picked = ranked.slice(0, n).map((e) => e.team_id);
    }
    setShortlists((s) => ({ ...s, [round.number]: picked }));
    flash(`Selected ${picked.length} team(s). Review the list, then save the shortlist.`);
  };

  if (loading) {
    return (
      <PageLayout className="flex items-center justify-center">
        <LoadingScreen message="Loading rounds..." />
      </PageLayout>
    );
  }

  if (!hackathon) {
    return (
      <PageLayout className="px-4 py-8">
        <div className="max-w-3xl mx-auto glass-panel p-8 text-center">
          <p className="text-neon-pink mb-4">{error || 'Hackathon not found.'}</p>
          <Link to="/hackathons" className="text-neon-cyan text-sm">← Back to hackathons</Link>
        </div>
      </PageLayout>
    );
  }

  const lastNumber = rounds[rounds.length - 1]?.number ?? 1;

  return (
    <PageLayout className="px-4 py-8 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto">
        <div className="mb-4">
          <BackButton to={`/hackathons/${hackathonId}/teams`} label="Back to teams & submissions" />
        </div>

        <div className="glass-panel p-6 sm:p-8 mb-6">
          <p className="text-[10px] uppercase tracking-widest text-slate-500 mb-1">Rounds</p>
          <h1 className="font-pixel text-lg sm:text-xl text-white text-shadow-neon leading-snug">{hackathon.name}</h1>
          <p className="text-sm text-slate-400 mt-3 leading-relaxed">
            Round 1 is the hackathon itself: every team takes part until its deadline. Add a round to run a second stage
            (for example finals): shortlist the teams that advance, then publish the round. Each round is either a
            submission round (teams submit a project, scored by AI and judges) or a game round (members play the assessment
            games you pick, and the team is scored from their results). Each round has its own leaderboard.
          </p>
        </div>

        <TracksManager hackathonId={hackathonId} trackDeadline={hackathon.track_deadline} onChanged={setHackathonTracks} />
        <JudgesManager hackathonId={hackathonId} tracks={tracks} judgingAt={hackathon.judging_at} meetUrl={hackathon.judging_meet_url} />

        {error && <div className="mb-6 px-4 py-3 rounded bg-neon-pink/10 border border-neon-pink/30 text-neon-pink text-sm">{error}</div>}
        {notice && (
          <div className="mb-6 px-4 py-3 rounded bg-neon-cyan/10 border border-neon-cyan/30 text-neon-cyan text-sm" role="status">
            {notice}
          </div>
        )}

        <div className="space-y-6">
          {rounds.map((round) => {
            const d = drafts[round.number] ?? draftOf(round);
            const setD = (patch: Partial<Draft>) => setDrafts((all) => ({ ...all, [round.number]: { ...d, ...patch } }));
            const previous = round.number > 1 ? resultsByTeam(round.number - 1) : null;
            const selected = new Set(shortlists[round.number] ?? []);
            const savedShortlist = new Set(round.shortlisted_team_ids ?? []);
            const shortlistDirty = selected.size !== savedShortlist.size || [...selected].some((t) => !savedShortlist.has(t));
            const deadline = round.number === 1 ? hackathon.submission_deadline : round.submission_deadline;
            const orderedTeams = previous
              ? [...teams].sort((a, b) => (previous.get(b.id)?.total_score ?? -1) - (previous.get(a.id)?.total_score ?? -1))
              : teams;

            return (
              <section
                key={round.number}
                className={`glass-panel p-6 sm:p-7 border ${round.published ? 'border-neon-cyan/25' : 'border-neon-yellow/30'}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
                  <div>
                    <p className="text-[10px] uppercase tracking-widest text-slate-500">Round {round.number}</p>
                    <h2 className="text-lg font-semibold text-white flex flex-wrap items-center gap-3">
                      {round.name}
                      {round.kind !== 'submission' && round.kind && <GameStatusBadge status={round.game_status} />}
                      {round.kind !== 'submission' && round.kind && <GameRoundClock round={round} />}
                    </h2>
                    <p className="text-xs text-slate-400 mt-1">
                      {round.kind === 'game' ? (
                        <>Game round · {(round.games ?? []).map((g) => g.name).join(', ')} · </>
                      ) : round.kind === 'interview' ? (
                        <>AI interview round · {interviewLabel(round)} · </>
                      ) : (
                        <>{round.submission_count} submission{round.submission_count === 1 ? '' : 's'} · </>
                      )}
                      {deadline ? `${isPast(deadline) ? 'closed' : 'closes'} ${formatDateTime(deadline)}` : 'no deadline'}
                      {(round.kind ?? 'submission') === 'submission' && <> · {weightLabel(round.judge_weight)}</>}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {round.track_ids && (
                      <span className="px-2.5 py-1 rounded text-[11px] border border-neon-purple/40 text-neon-purple">
                        {round.track_ids.map((t) => tracks.find((x) => x.id === t)?.name).filter(Boolean).join(', ')} only
                      </span>
                    )}
                    {round.number === 1 ? (
                      <span className="px-2.5 py-1 rounded text-[11px] border border-neon-cyan/40 text-neon-cyan">Open to every team</span>
                    ) : round.published ? (
                      <>
                        <span className="px-2.5 py-1 rounded text-[11px] border border-neon-cyan/40 text-neon-cyan">Published</span>
                        <button
                          type="button"
                          onClick={() => setPublished(round, false)}
                          disabled={busy[`publish-${round.number}`]}
                          className="px-3 py-1.5 rounded text-xs border border-white/15 text-slate-300 hover:text-neon-pink transition disabled:opacity-50"
                        >
                          Unpublish
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="px-2.5 py-1 rounded text-[11px] border border-neon-yellow/40 text-neon-yellow">Draft</span>
                        <button
                          type="button"
                          onClick={() => setPublished(round, true)}
                          disabled={busy[`publish-${round.number}`] || (round.open_to !== 'everyone' && (round.shortlisted_team_ids?.length ?? 0) === 0)}
                          title={round.open_to !== 'everyone' && (round.shortlisted_team_ids?.length ?? 0) === 0 ? 'Save a shortlist first' : undefined}
                          className="px-3 py-1.5 rounded neon-btn neon-btn-primary text-xs disabled:opacity-50"
                        >
                          Publish round
                        </button>
                      </>
                    )}
                    {round.number > 1 && round.number === lastNumber && round.submission_count === 0 && (
                      <button
                        type="button"
                        onClick={() => removeRound(round)}
                        disabled={busy[`remove-${round.number}`]}
                        className="px-3 py-1.5 rounded text-xs text-neon-pink border border-neon-pink/30 hover:bg-neon-pink/10 transition disabled:opacity-50"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                <div
                  className={`mb-5 px-4 py-3 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                    round.results_published ? 'border-neon-cyan/30 bg-neon-cyan/5 text-slate-300' : 'border-white/10 bg-black/20 text-slate-400'
                  }`}
                >
                  <span>
                    <span className="text-white font-semibold">Results: {round.results_published ? 'published' : 'private'}.</span>{' '}
                    {round.results_published
                      ? 'Teams and the public can see the scores and ranking.'
                      : 'Only organisers, admins and judges can see scores, so you can check and correct them first.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setResultsPublished(round, !round.results_published)}
                    disabled={busy[`results-${round.number}`] || (round.number > 1 && !round.published)}
                    title={round.number > 1 && !round.published ? 'Publish the round first' : undefined}
                    className={`px-3 py-1.5 rounded text-xs whitespace-nowrap disabled:opacity-50 ${
                      round.results_published ? 'border border-white/15 text-slate-300 hover:text-neon-pink' : 'neon-btn neon-btn-primary'
                    }`}
                  >
                    {round.results_published ? 'Hide results' : 'Publish results'}
                  </button>
                </div>

                <div className="mb-4">
                  <span className="block text-xs pixel-caps text-slate-300 mb-2">Round type</span>
                  <div role="radiogroup" aria-label="Round type" className="flex flex-wrap gap-2">
                    {(
                      [
                        ['submission', 'Submission round', 'Teams submit a project; AI and judges score it'],
                        ['game', 'Game round', "Members play assessment games; scored from their results"],
                        ['interview', 'AI interview', 'Each member records a video interview; AI suggests marks'],
                      ] as const
                    ).map(([value, label, hint]) => {
                      const locked = value !== 'submission' && round.kind !== value && round.submission_count > 0;
                      return (
                        <button
                          key={value}
                          type="button"
                          role="radio"
                          aria-checked={d.kind === value}
                          disabled={locked}
                          title={locked ? 'Teams have already submitted to this round' : hint}
                          onClick={() => setD({ kind: value })}
                          className={`px-3 py-2 rounded-lg text-xs border text-left transition disabled:opacity-40 ${
                            d.kind === value ? 'border-neon-cyan bg-neon-cyan/10 text-neon-cyan' : 'border-white/15 text-slate-300 hover:border-white/30'
                          }`}
                        >
                          <span className="block font-semibold">{label}</span>
                          <span className="block text-[10px] text-slate-400 mt-0.5">{hint}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {(tracks.length > 0 || round.number > 1) && (
                  <div className="mb-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {tracks.length > 0 && (
                      <div>
                        <span className="block text-xs pixel-caps text-slate-300 mb-2">For which tracks</span>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            aria-pressed={d.trackIds.length === 0}
                            onClick={() => setD({ trackIds: [] })}
                            className={`px-3 py-1 rounded text-xs border ${d.trackIds.length === 0 ? 'border-neon-cyan text-neon-cyan bg-neon-cyan/10' : 'border-white/15 text-slate-400'}`}
                          >
                            Every track
                          </button>
                          {tracks.map((t) => {
                            const on = d.trackIds.includes(t.id);
                            return (
                              <button
                                key={t.id}
                                type="button"
                                aria-pressed={on}
                                onClick={() => setD({ trackIds: on ? d.trackIds.filter((x) => x !== t.id) : [...d.trackIds, t.id] })}
                                className={`px-3 py-1 rounded text-xs border ${on ? 'border-neon-cyan text-neon-cyan bg-neon-cyan/10' : 'border-white/15 text-slate-400'}`}
                              >
                                {t.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {round.number > 1 && (
                      <div>
                        <label className="block text-xs pixel-caps text-slate-300 mb-2">Who takes part</label>
                        <select
                          value={d.openTo}
                          onChange={(e) => setD({ openTo: e.target.value as Draft['openTo'] })}
                          className="w-full rounded px-4 py-3 neon-input neon-select"
                        >
                          <option value="shortlist">Only shortlisted teams (a cut)</option>
                          <option value="everyone">Every team{tracks.length ? ' of these tracks' : ''} (no cut)</option>
                        </select>
                      </div>
                    )}
                  </div>
                )}

                {d.kind === 'game' && (
                  <div className="mb-4 p-4 rounded-lg border border-neon-purple/30 bg-neon-purple/[0.04] space-y-4">
                    <div>
                      <span className="block text-xs pixel-caps text-slate-300 mb-2">
                        {tracks.length ? 'Common games (every track plays these)' : 'Games that count'}
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {games.map((g) => {
                          const on = d.gameSlugs.includes(g.slug);
                          return (
                            <button
                              key={g.slug}
                              type="button"
                              aria-pressed={on}
                              onClick={() => setD({ gameSlugs: on ? d.gameSlugs.filter((x) => x !== g.slug) : [...d.gameSlugs, g.slug] })}
                              className={`px-3 py-1 rounded text-xs border ${on ? 'border-neon-cyan text-neon-cyan bg-neon-cyan/10' : 'border-white/15 text-slate-400'}`}
                            >
                              {g.name}
                              {!g.available && ' (coming soon)'}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    {tracks.length > 0 && (
                      <div>
                        <span className="block text-xs pixel-caps text-slate-300 mb-2">Track games (on top of the common games)</span>
                        <div className="space-y-2">
                          {tracks
                            .filter((t) => d.trackIds.length === 0 || d.trackIds.includes(t.id))
                            .map((t) => {
                              const mine = d.trackGames[String(t.id)] ?? [];
                              return (
                                <div key={t.id} className="flex flex-wrap items-center gap-2">
                                  <span className="w-full sm:w-40 text-xs text-white">{t.name}</span>
                                  {games
                                    .filter((g) => !d.gameSlugs.includes(g.slug))
                                    .map((g) => {
                                      const on = mine.includes(g.slug);
                                      return (
                                        <button
                                          key={g.slug}
                                          type="button"
                                          aria-pressed={on}
                                          onClick={() =>
                                            setD({
                                              trackGames: {
                                                ...d.trackGames,
                                                [String(t.id)]: on ? mine.filter((x) => x !== g.slug) : [...mine, g.slug],
                                              },
                                            })
                                          }
                                          className={`px-2 py-0.5 rounded text-[11px] border ${on ? 'border-neon-purple text-neon-purple bg-neon-purple/10' : 'border-white/10 text-slate-500'}`}
                                        >
                                          {g.name}
                                        </button>
                                      );
                                    })}
                                </div>
                              );
                            })}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-2">
                          A team's score is the average over the common games and its track's games. A team without a track scores 0
                          for the track game until it picks one.
                        </p>
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs pixel-caps text-slate-300 mb-2">Count attempts from (optional)</label>
                        <DateTimeInput value={d.opensAt} onChange={(e) => setD({ opensAt: e.target.value })} />
                        <p className="text-[11px] text-slate-500 mt-1">
                          Empty: from {round.number === 1 ? "the hackathon's start" : 'when you publish the round'}. Attempts count until the{' '}
                          {round.number === 1 ? "hackathon's submission deadline" : "round's deadline"}.
                        </p>
                      </div>
                      <div>
                        <label className="block text-xs pixel-caps text-slate-300 mb-2">Which attempt counts</label>
                        <select
                          value={d.attemptRule}
                          onChange={(e) => setD({ attemptRule: e.target.value as AttemptRule })}
                          className="w-full rounded px-4 py-3 neon-input neon-select"
                        >
                          <option value="best">Best attempt per game</option>
                          <option value="first">First attempt per game (no replays)</option>
                        </select>
                      </div>
                    </div>
                    {(() => {
                      const picked = [...new Set([...d.gameSlugs, ...Object.values(d.trackGames).flat()])];
                      const configurable = games.filter((g) => picked.includes(g.slug) && (g.round_settings ?? []).length);
                      if (!configurable.length) return null;
                      return (
                        <div>
                          <span className="block text-xs pixel-caps text-slate-300 mb-2">Game settings for this round</span>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            {configurable.flatMap((g) =>
                              (g.round_settings ?? []).map((o) => (
                                <label key={`${g.slug}-${o.key}`} className="block text-xs text-slate-300">
                                  {g.name}: {o.label ?? o.key}
                                  <input
                                    type="number"
                                    inputMode="numeric"
                                    min={o.min ?? undefined}
                                    max={o.max ?? undefined}
                                    step={1}
                                    placeholder={o.default != null ? `${o.default} (the game's default)` : ''}
                                    value={d.gameSettings[g.slug]?.[o.key] ?? ''}
                                    onChange={(e) => setD({ gameSettings: { ...d.gameSettings, [g.slug]: { ...d.gameSettings[g.slug], [o.key]: e.target.value } } })}
                                    className="w-full rounded px-4 py-3 neon-input mt-1"
                                  />
                                  <span className="block text-[11px] text-slate-500 mt-1">
                                    {o.min != null && o.max != null ? `${o.min} to ${o.max}. ` : ''}Empty: the game's default. Changes apply to matches started after you save.
                                  </span>
                                </label>
                              )),
                            )}
                          </div>
                        </div>
                      );
                    })()}
                    {round.kind === 'game' && <p className="text-[11px] text-slate-400">{windowText(round)}</p>}
                  </div>
                )}

                {d.kind === 'interview' && (
                  <div className="mb-4 p-4 rounded-lg border border-neon-cyan/30 bg-neon-cyan/[0.04] space-y-4">
                    <p className="text-xs text-slate-300">
                      Each member of the {round.number === 1 ? 'teams' : 'shortlisted teams'} records a timed video interview on ZIOS,
                      on a laptop with camera, microphone and screen sharing. You draft the questions from a problem statement,
                      review and publish them, then ask the AI to suggest marks. The marks are suggestions for you to review: nobody
                      is passed or failed automatically.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs pixel-caps text-slate-300 mb-2">Interviews open at (optional)</label>
                        <DateTimeInput value={d.opensAt} onChange={(e) => setD({ opensAt: e.target.value })} />
                        <p className="text-[11px] text-slate-500 mt-1">
                          Empty: from {round.number === 1 ? "the hackathon's start" : 'when you publish the round'}.
                        </p>
                      </div>
                      <div className="self-end">
                        {round.kind === 'interview' ? (
                          <Link
                            to={`/hackathons/${hackathonId}/rounds/${round.number}/interview`}
                            className="inline-block px-4 py-2 rounded neon-btn neon-btn-primary text-xs"
                          >
                            {round.interview ? 'Open the interview' : 'Set up the questions'}
                          </Link>
                        ) : (
                          <p className="text-[11px] text-slate-400">Save the settings, then set up the questions.</p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs pixel-caps text-slate-300 mb-2">Round name</label>
                    <input
                      value={d.name}
                      onChange={(e) => setD({ name: e.target.value })}
                      maxLength={80}
                      placeholder={round.number === 1 ? 'e.g. Online round' : 'e.g. Finals'}
                      className="w-full rounded px-4 py-3 neon-input"
                    />
                  </div>
                  {round.number > 1 || d.kind !== 'submission' ? (
                    <div>
                      <label className="block text-xs pixel-caps text-slate-300 mb-2">
                        {d.kind === 'game' ? 'Games close at' : d.kind === 'interview' ? 'Interviews close at' : 'Submission deadline'}
                      </label>
                      <DateTimeInput value={d.deadline} onChange={(e) => setD({ deadline: e.target.value })} />
                      {d.kind !== 'submission' && round.number === 1 && (
                        <p className="text-[11px] text-slate-500 mt-1">Empty: the hackathon's submission deadline.</p>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs text-slate-400 self-end pb-3">
                      Round 1 uses the hackathon's deadline. Change it in{' '}
                      <Link to={`/hackathons/${hackathonId}/edit`} className="text-neon-cyan hover:text-white">Edit hackathon</Link>.
                    </div>
                  )}
                </div>

                {(round.number > 1 || d.kind !== 'submission') && (
                  <div className="mt-4">
                    <label className="block text-xs pixel-caps text-slate-300 mb-2">
                      {d.kind === 'game' ? 'Instructions for players' : d.kind === 'interview' ? 'Instructions for candidates' : 'What shortlisted teams should submit'}
                    </label>
                    <textarea
                      value={d.instructions}
                      onChange={(e) => setD({ instructions: e.target.value })}
                      rows={3}
                      maxLength={5000}
                      placeholder={
                        d.kind === 'game'
                          ? 'e.g. Every member plays Escape Theta once before Friday 18:00.'
                          : d.kind === 'interview'
                          ? 'e.g. Every member takes the 30-minute interview before Friday 18:00, on a laptop in a quiet room.'
                          : 'e.g. Upload a 10-slide pitch deck and your updated repository. Finals presentations are on 12 Dec at 10:00.'
                      }
                      className="w-full rounded px-4 py-3 neon-input text-sm"
                    />
                  </div>
                )}

                {d.kind === 'submission' && (
                <div className="mt-4">
                  <label className="block text-xs pixel-caps text-slate-300 mb-2">
                    How this round is scored: <span className="text-white normal-case">{weightLabel(d.judgeWeight)}</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={10}
                    value={d.judgeWeight}
                    onChange={(e) => setD({ judgeWeight: Number(e.target.value) })}
                    className="w-full accent-[#b967ff]"
                    aria-label="Judges' share of the score"
                  />
                  <div className="flex justify-between text-[10px] text-slate-500">
                    <span>AI only</span>
                    <span>Judges only</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Judges mark each submission out of 1000 on the teams page; the marks are averaged across judges.
                  </p>
                </div>
                )}

                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={() => saveSettings(round)}
                    disabled={busy[`save-${round.number}`]}
                    className="px-4 py-2 rounded neon-btn neon-btn-cyan text-xs disabled:opacity-50"
                  >
                    {busy[`save-${round.number}`] ? 'Saving...' : 'Save settings'}
                  </button>
                </div>

                {round.kind === 'game' && (
                  <div className="mt-6 pt-5 border-t border-white/10">
                    <h3 className="font-pixel text-[10px] text-slate-300 uppercase tracking-widest mb-3">Game scores</h3>
                    <GameRoundScoresTable hackathonId={hackathonId} round={round} />
                  </div>
                )}

                {round.number > 1 && round.open_to === 'everyone' && (
                  <p className="mt-6 pt-5 border-t border-white/10 text-xs text-slate-400">
                    No shortlist: every team{round.track_ids ? ' in this round\'s tracks' : ''} takes part once you publish the round.
                  </p>
                )}

                {round.number > 1 && round.open_to !== 'everyone' && (
                  <div className="mt-6 pt-5 border-t border-white/10">
                    <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
                      <div>
                        <h3 className="font-pixel text-[10px] text-slate-300 uppercase tracking-widest">Shortlist</h3>
                        <p className="text-xs text-slate-400 mt-1">
                          {selected.size} of {teams.length} teams selected. Teams are ordered by their round {round.number - 1} score.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          value={topN[round.number] ?? ''}
                          onChange={(e) => setTopN((t) => ({ ...t, [round.number]: e.target.value.replace(/\D/g, '') }))}
                          placeholder="N"
                          inputMode="numeric"
                          className="w-16 rounded px-2 py-1.5 neon-input text-xs text-center"
                          aria-label="Number of top teams"
                        />
                        <label className="flex items-center gap-1.5 text-xs text-slate-300">
                          <input
                            type="checkbox"
                            checked={Boolean(perTrack[round.number])}
                            onChange={(e) => setPerTrack((p) => ({ ...p, [round.number]: e.target.checked }))}
                            className="accent-[#05d9e8]"
                          />
                          per track
                        </label>
                        <button
                          type="button"
                          onClick={() => pickTop(round)}
                          className="px-3 py-1.5 rounded text-xs border border-neon-cyan/40 text-neon-cyan hover:bg-neon-cyan/10 transition"
                        >
                          Select top N
                        </button>
                        <button
                          type="button"
                          onClick={() => setShortlists((s) => ({ ...s, [round.number]: [] }))}
                          className="px-3 py-1.5 rounded text-xs border border-white/15 text-slate-400 hover:text-white transition"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    {teams.length === 0 ? (
                      <p className="text-xs text-slate-500">No teams yet.</p>
                    ) : (
                      <ul className="max-h-80 overflow-y-auto space-y-1.5 pr-1">
                        {orderedTeams.map((team) => {
                          const result = previous?.get(team.id);
                          return (
                            <li key={team.id}>
                              <label
                                className={`flex items-center justify-between gap-3 px-3 py-2 rounded-lg border cursor-pointer transition ${
                                  selected.has(team.id) ? 'border-neon-cyan/50 bg-neon-cyan/5' : 'border-white/10 bg-black/20 hover:border-white/25'
                                }`}
                              >
                                <span className="flex items-center gap-3 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={selected.has(team.id)}
                                    onChange={(e) =>
                                      setShortlists((s) => {
                                        const next = new Set(s[round.number] ?? []);
                                        if (e.target.checked) next.add(team.id);
                                        else next.delete(team.id);
                                        return { ...s, [round.number]: [...next] };
                                      })
                                    }
                                    className="accent-[#05d9e8]"
                                  />
                                  <span className="text-sm text-white truncate">{team.name}</span>
                                </span>
                                <span className="text-[11px] text-slate-400 whitespace-nowrap">
                                  {result ? (
                                    <>
                                      <span className="text-white font-semibold">{result.total_score}</span> ·{' '}
                                      {result.kind === 'game'
                                        ? `${result.members_played}/${result.member_count} played`
                                        : (result.problem_statement_title ?? '').slice(0, 28)}
                                    </>
                                  ) : (
                                    'no score'
                                  )}
                                </span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    <div className="mt-3 flex items-center justify-between gap-3">
                      <p className="text-[11px] text-slate-500">
                        {shortlistDirty ? 'Unsaved changes.' : round.published ? 'Shortlisted teams can see this round.' : 'Teams cannot see this list until you publish.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => saveShortlist(round)}
                        disabled={busy[`shortlist-${round.number}`] || !shortlistDirty}
                        className="px-4 py-2 rounded neon-btn neon-btn-primary text-xs disabled:opacity-50"
                      >
                        {busy[`shortlist-${round.number}`] ? 'Saving...' : 'Save shortlist'}
                      </button>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>

        <div className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={addRound}
            disabled={busy.add}
            className="px-6 py-3 rounded neon-btn neon-btn-primary text-xs disabled:opacity-50"
          >
            {busy.add ? 'Adding...' : `+ Add round ${lastNumber + 1}`}
          </button>
        </div>

        <div className="mt-8">
          <HackathonGameScores hackathon={hackathon} onChanged={load} />
        </div>
      </div>
    </PageLayout>
  );
}
