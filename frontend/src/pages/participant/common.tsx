import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { participantsApi } from '../../api/participants';
import { useAuth } from '../../hooks/useAuth';
import LoadingScreen from '../../components/LoadingScreen';
import { HackathonRound } from '../../types';
import { copyText } from '../../utils/clipboard';
import { day, shortDay, time } from '../../utils/judgeDates';
import { isPast } from '../../utils/hackathon';
import PpIcon from './PpIcon';

/** Track colours and icons, in track order (as in the design). */
const TRACK_LOOK = [
  { c: '#d59bff', icon: 'users' },
  { c: '#34e3b5', icon: 'sparkle' },
  { c: '#ff7ab8', icon: 'shield' },
  { c: '#ff9a3d', icon: 'code2' },
  { c: '#ffd21f', icon: 'bars' },
  { c: '#6fd3f5', icon: 'chat' },
];
export const trackLook = (index: number) => TRACK_LOOK[((index % TRACK_LOOK.length) + TRACK_LOOK.length) % TRACK_LOOK.length];

/** Assessment-game art (public/games) and colours, by game slug. */
const GAME_LOOK: Record<string, { img: string; c: string; text: string }> = {
  'bug-hunt-60': { img: '/games/bug-hunt.webp', c: '#ffd21f', text: 'Debugging and attention to detail' },
  'spot-the-phish': { img: '/games/spot-the-phish.webp', c: '#ff7ab8', text: 'Fraud and risk detection' },
  'two-truths-and-ai': { img: '/games/two-truths-and-ai.webp', c: '#34e3b5', text: 'Domain knowledge, quick thinking' },
  'prompt-war-games': { img: '/games/prompt-war-games.webp', c: '#6fd3f5', text: 'Prompting and AI-assisted analysis' },
  'virtual-risk-analyzer': { img: '/games/virtual-risk-analyzer.webp', c: '#ff9a3d', text: 'Probability and risk judgement' },
  'zone-in': { img: '/games/zone-in.webp', c: '#d59bff', text: 'Workplace judgement, prioritisation' },
  'escape-theta': { img: '/games/escape-theta.webp', c: '#6fd3f5', text: 'Logical analysis, problem solving' },
  'portfolio-tetris': { img: '/games/portfolio-tetris.webp', c: '#34e3b5', text: 'Investment judgement, decision making' },
};
export const gameLook = (slug: string) => GAME_LOOK[slug] ?? { img: '', c: '#6fd3f5', text: '' };

/** "Fri 15 Jan" (India time). */
export const dayShort = (iso?: string | null) => (iso ? day(iso, false).replace(',', '') : '');

/** The part of the day in India time: "Morning", "Afternoon" or "Evening". */
export function partOfDay(iso?: string | null) {
  if (!iso) return '';
  const h = Number(new Date(iso).toLocaleString('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }));
  return h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening';
}

/** Days, hours and minutes until a time, refreshed every 30 seconds; null once it has passed. */
export function useCountdown(iso?: string | null) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  if (!iso) return null;
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return null;
  const min = Math.floor(ms / 60000);
  return { days: Math.floor(min / 1440), hrs: Math.floor((min % 1440) / 60), min: min % 60 };
}

export function CountdownBoxes({ iso, small, label }: { iso?: string | null; small?: boolean; label: string }) {
  const left = useCountdown(iso);
  if (!left) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    <div className={`pp-cd${small ? ' sm' : ' '}`} aria-label={label}>
      <div><b>{pad(left.days)}</b><small>days</small></div>
      <div><b>{pad(left.hrs)}</b><small>hrs</small></div>
      <div><b>{pad(left.min)}</b><small>min</small></div>
    </div>
  );
}

export interface Step {
  key: string;
  title: string;
  icon: string;
  c: string;
  when: string | null;
  /** "Fri 15 Jan · Evening" */
  whenLabel: string;
  text: string;
  /** Where the step happens: a round number, or "build"/"submit"/"judging". */
  round?: number;
}

/**
 * The contest's stages, in order, from its rounds: games, AI interviews and submission rounds
 * (problem statement → build → submit), then the final judging.
 */
export function contestSteps(
  h: { start_date?: string | null; submission_deadline?: string | null; judging_at?: string | null },
  rounds: HackathonRound[],
  trackJudging?: string | null,
  trackPick?: { deadline?: string | null } | null,
): Step[] {
  const label = (iso: string | null, fallback: string) => (iso ? `${dayShort(iso)} · ${partOfDay(iso)}` : fallback);
  const steps: Step[] = [];
  if (trackPick) {
    steps.push({ key: 'track', round: 0, title: 'Choose your track', icon: 'sparkle', c: '#34e3b5', when: null,
      whenLabel: trackPick.deadline ? `Now · until ${dayShort(trackPick.deadline)}` : 'Now · before Round 1',
      text: "Your team picks one track. It decides your track game, your problem statements and your interview." });
  }
  const sorted = [...rounds].sort((a, b) => a.number - b.number);
  sorted.forEach((r, i) => {
    const opens = r.window_start || r.opens_at || (r.number === 1 ? h.start_date || null : null);
    const prev = sorted[i - 1];
    const after = prev ? `After ${prev.kind === 'game' ? 'the games' : prev.kind === 'interview' ? 'the interview' : prev.name.toLowerCase()}` : 'Dates soon';
    if (r.kind === 'game') {
      steps.push({ key: `r${r.number}`, round: r.number, title: 'Games', icon: 'game', c: '#ffd21f', when: opens, whenLabel: label(opens, after),
        text: `Your track's Round ${r.number} games open.` });
    } else if (r.kind === 'interview') {
      steps.push({ key: `r${r.number}`, round: r.number, title: 'AI interview', icon: 'robot', c: '#ff7ab8', when: opens,
        whenLabel: opens ? label(opens, after) : `${steps.length && steps[steps.length - 1].when ? `${dayShort(steps[steps.length - 1].when)} · ` : ''}${after}`,
        text: 'A short AI interview opens once your team has completed the earlier round.' });
    } else {
      const deadline = r.number === 1 ? h.submission_deadline || null : r.submission_deadline || null;
      steps.push({ key: `r${r.number}`, round: r.number, title: 'Problem statement', icon: 'lockopen', c: '#d59bff', when: opens,
        whenLabel: opens ? label(opens, after) : after,
        text: 'View and download your problem statement. It opens when the round starts.' });
      const days = opens && deadline ? Math.round((new Date(deadline).getTime() - new Date(opens).getTime()) / 86400000) : 0;
      steps.push({ key: `b${r.number}`, round: r.number, title: days === 2 ? 'Two-day build' : 'Build', icon: 'code', c: '#6fd3f5', when: opens,
        whenLabel: opens && deadline ? `${dayShort(opens).replace(/ \w+$/, '')} – ${dayShort(deadline)}${days ? ` · ${days === 2 ? 'Two days' : `${days} days`}` : ''}` : 'Before the deadline',
        text: deadline ? `Build your solution before ${dayShort(deadline)}, ${time(deadline)}.` : 'Build your solution with your team.' });
      steps.push({ key: `s${r.number}`, round: r.number, title: 'Submit', icon: 'upload', c: '#ff9a3d', when: deadline, whenLabel: label(deadline, 'Deadline soon'),
        text: 'Submissions close and the round ends. No submissions after the deadline.' });
    }
  });
  const judging = trackJudging || h.judging_at || null;
  if (judging) {
    steps.push({ key: 'judging', title: 'Judging', icon: 'video', c: '#34e3b5', when: judging, whenLabel: label(judging, ''),
      text: 'The top teams in each track present live to the judges on Google Meet.' });
  }
  return steps;
}

/** The first step still ahead (or under way), for the "Up next" marker. */
export function nextStep(steps: Step[]) {
  const now = Date.now();
  return steps.find((s) => !s.when || new Date(s.when).getTime() > now - 3600_000) ?? null;
}

/** Steps grouped by day, for the dashboard's "How it works" strip (a step without a date joins the one before it). */
export function groupByDay(steps: Step[]) {
  const groups: { label: string; steps: Step[] }[] = [];
  steps.forEach((s) => {
    const last = groups[groups.length - 1];
    const label = s.key === 'track' ? 'Now' : s.when ? dayShort(s.when) : last ? last.label : 'Dates soon';
    if (last && last.label === label) last.steps.push(s);
    else groups.push({ label, steps: [s] });
  });
  return groups;
}

export const joined = (iso?: string | null) => (iso ? `Joined ${shortDay(iso, false)}` : '');

/** A copy button in the design's style (jx-b) that says "Copied" for a moment. */
export function CopyBtn({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="jx-b" onClick={async () => {
      if (await copyText(text)) {
        setDone(true);
        window.setTimeout(() => setDone(false), 1600);
      }
    }}>
      <PpIcon name="copy" />{done ? 'Copied' : label}
    </button>
  );
}

/** A WhatsApp message asking a teammate to add their CV (opens WhatsApp with the text filled in). */
export const reminderLink = (name: string, contest: string) =>
  `https://wa.me/?text=${encodeURIComponent(`Hi ${name.split(' ')[0]}, please add your CV on Zeckathon so our team's problem statement for ${contest} unlocks: ${window.location.origin}/profile`)}`;

// Participants see setup once on first sign-in; finishing or skipping it lets them in.
let passedFor: number | null = null;
export const markParticipantSetupPassed = () => {
  passedFor = -1;
};

export function ParticipantGate({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  if (passedFor === -1 && uid != null) passedFor = uid;
  const [state, setState] = useState<'wait' | 'setup' | 'ok'>(passedFor != null && passedFor === uid ? 'ok' : 'wait');
  useEffect(() => {
    if (state !== 'wait' || uid == null) return;
    participantsApi
      .me()
      .then((r) => {
        if (r.data.setup_done_at || r.data.setup_skipped_at) {
          passedFor = uid;
          setState('ok');
        } else setState('setup');
      })
      .catch(() => setState('ok'));
  }, [state, uid]);
  if (state === 'wait') return <LoadingScreen message="Loading…" />;
  if (state === 'setup') return <Navigate to="/participant/setup" replace />;
  return <>{children}</>;
}


export type RoundTone = 'live' | 'done' | 'up' | 'closed' | 'off' | 'lock';

/** Rounds a team can't take part in until it has a track: a game round with only track games,
 * and every submission or interview round (their statements and questions are per track). */
export function needsTrack(r: HackathonRound) {
  if (r.kind === 'game') return (r.games ?? []).length > 0 && (r.games ?? []).every((g) => g.track_id != null);
  return true;
}

/** "Round 0": picking the team's track, shown before Round 1 whenever a contest has tracks. */
export function trackStage(ctx: { hasTracks: boolean; picked: boolean; canChange?: boolean | null; deadline?: string | null }):
  { label: string; tone: RoundTone } | null {
  if (!ctx.hasTracks) return null;
  if (ctx.picked) return { label: 'Done', tone: 'done' };
  if (ctx.canChange === false || isPast(ctx.deadline)) return { label: 'Closed', tone: 'closed' };
  return { label: 'Do this first', tone: 'live' };
}

/** Where a team stands in a round, for the contest page and the dashboard (they must agree). */
export function roundState(r: HackathonRound, ctx: {
  startDate?: string | null;
  deadline?: string | null;
  /** Game rounds: whether the viewer has played each of the round's games. */
  played?: boolean[];
  /** Submission rounds: whether the team has submitted in this round. */
  submitted?: boolean;
  /** false = the team is not in this round (tracks, shortlist). */
  inRound?: boolean | null;
  /** The team has no track yet (in a contest with tracks). */
  noTrack?: boolean;
}): { label: string; tone: RoundTone } {
  if (ctx.inRound === false) return { label: 'Not your round', tone: 'off' };
  if (ctx.noTrack && needsTrack(r) && r.game_status !== 'closed') return { label: 'Pick a track first', tone: 'lock' };
  const opens = r.window_start || r.opens_at || (r.number === 1 ? ctx.startDate : null);
  if (r.kind === 'game') {
    const played = ctx.played ?? [];
    const all = played.length > 0 && played.every(Boolean);
    if (r.game_status === 'closed') return played.some(Boolean) ? { label: 'Done', tone: 'done' } : { label: 'Closed', tone: 'closed' };
    if (r.game_status === 'live') return all ? { label: 'Played · open', tone: 'done' } : { label: 'Live now', tone: 'live' };
    return { label: 'Upcoming', tone: 'up' };
  }
  if (r.kind === 'interview') {
    if (opens && !isPast(opens)) return { label: 'Upcoming', tone: 'up' };
    return r.interview?.published ? { label: 'Open', tone: 'live' } : { label: 'Upcoming', tone: 'up' };
  }
  if (ctx.submitted) return { label: 'Submitted', tone: 'done' };
  const due = (r.number === 1 ? ctx.deadline : r.submission_deadline || ctx.deadline) || null;
  if (isPast(due)) return { label: 'Closed', tone: 'closed' };
  if (opens && !isPast(opens)) return { label: 'Upcoming', tone: 'up' };
  return { label: 'Live now', tone: 'live' };
}

/** The round to act on: the first live one, else the next upcoming one. */
export function focusRound<T extends { r: HackathonRound; s: { tone: RoundTone } }>(states: T[]): T | undefined {
  return states.find((x) => x.s.tone === 'live') ?? states.find((x) => x.s.tone === 'up');
}
