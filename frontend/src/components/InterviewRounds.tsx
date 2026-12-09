import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { interviewsApi, MyInterview } from '../api/interviews';
import { HackathonRound } from '../types';
import { useAuth } from '../hooks/useAuth';
import { formatError } from '../utils/formatError';
import { formatDateTime } from '../utils/hackathon';
import { GameRoundClock, GameStatusBadge } from './GameRounds';

export const STATUS_LABEL: Record<string, string> = {
  not_invited: 'No link yet',
  not_started: 'Not started',
  invited: 'Not started',
  expired: 'Link expired',
  cancelled: 'Cancelled',
  consented: 'In progress',
  preflight: 'In progress',
  live: 'In progress',
  completed: 'Finished',
  scoring: 'Finished',
  reported: 'Finished',
  reviewed: 'Finished',
  erased: 'Data erased',
  upcoming: 'upcoming',
  closed: 'closed',
};

export function statusTone(status: string): string {
  if (['completed', 'scoring', 'reported', 'reviewed', 'live'].includes(status)) return 'border-neon-cyan/40 text-neon-cyan';
  if (['consented', 'preflight', 'invited', 'upcoming'].includes(status)) return 'border-neon-yellow/40 text-neon-yellow';
  if (['cancelled', 'expired', 'erased'].includes(status)) return 'border-neon-pink/40 text-neon-pink';
  return 'border-white/15 text-slate-300';
}

/** What candidates must know before they open the link (ZIOS handover, doc 04). */
function BeforeYouStart({ minutes, questions }: { minutes?: number | null; questions?: number | null }) {
  return (
    <details className="mt-4 rounded border border-white/10 p-4 text-sm text-slate-300" open>
      <summary className="cursor-pointer text-white font-semibold">Before you start</summary>
      <div className="grid sm:grid-cols-2 gap-4 mt-3">
        <div>
          <p className="text-[11px] pixel-caps text-slate-400 mb-1">What you need</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>A laptop or desktop computer. Phones and tablets will not work.</li>
            <li>Google Chrome or Microsoft Edge, updated to the latest version.</li>
            <li>A working camera and microphone, and a quiet place.</li>
            <li>A stable internet connection.</li>
            <li>
              {minutes ? `${minutes} minutes` : 'Enough time'} without interruptions. The timer starts when you begin and does not stop.
            </li>
          </ul>
        </div>
        <div>
          <p className="text-[11px] pixel-caps text-slate-400 mb-1">How it works</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>
              You share your entire screen and stay in full screen the whole time. Close other apps and notifications first; turn off a
              second monitor if you can.
            </li>
            <li>
              Your camera and microphone record your answers. A low-resolution picture of your screen is saved every few seconds; your
              screen is not video-recorded.
            </li>
            <li>
              There {questions === 1 ? 'is 1 question' : `are ${questions ?? 'a few'} questions`}, each read aloud and shown on screen.
              Follow-ups appear when you start recording: answer them in the same recording.
            </li>
            <li>You can watch your answer and record it again before you submit it. Once submitted, an answer is final.</li>
            <li>
              Leaving full screen, switching windows, stopping the screen share or losing the camera pauses the interview and is noted
              for the reviewers. The timer keeps running.
            </li>
            <li>When you finish you come back here.</li>
          </ul>
        </div>
      </div>
      <p className="text-xs text-slate-400 mt-3">
        Your recordings, screenshots and these notes are shared with the organisers of this contest and reviewed by people. AI helps
        prepare the review; it does not make decisions about you. Questions about your data:{' '}
        <Link to="/support" className="text-neon-cyan">Support</Link>.
      </p>
    </details>
  );
}

function InterviewCard({ hackathonId, round, taking }: { hackathonId: number; round: HackathonRound; taking: boolean | null }) {
  const { user } = useAuth();
  const [me, setMe] = useState<MyInterview | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user || taking !== true) return;
    interviewsApi.me(hackathonId, round.number).then((r) => setMe(r.data)).catch(() => setMe(null));
  }, [hackathonId, round.number, user, taking]);

  const start = async () => {
    setOpening(true);
    setError('');
    try {
      const { data } = await interviewsApi.start(hackathonId, round.number);
      window.location.href = data.url;
    } catch (err) {
      setError(formatError(err, 'Could not open the interview'));
      setOpening(false);
    }
  };

  const finished = me && ['completed', 'scoring', 'reported', 'reviewed'].includes(me.status);
  const minutes = me?.time_limit_min ?? round.interview?.time_limit_min;
  const questions = me?.questions ?? round.interview?.questions;

  return (
    <section id={`round-${round.number}`} className="glass-panel p-5 sm:p-6 border border-neon-cyan/30 scroll-mt-24">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <p className="text-[10px] uppercase tracking-widest text-neon-cyan">Round {round.number} · AI video interview</p>
        <div className="flex items-center gap-3">
          <GameRoundClock round={round} />
          <GameStatusBadge status={round.game_status} />
        </div>
      </div>
      <h2 className="text-lg font-semibold text-white mb-2">{round.name}</h2>
      <p className="text-sm text-slate-300 leading-relaxed">
        Every member of the team records their own timed video interview
        {minutes ? ` (${minutes} minutes)` : ''}. There is nothing to submit for this round.
      </p>
      {round.instructions && <p className="text-sm text-slate-200 whitespace-pre-line mt-3">{round.instructions}</p>}

      {taking === false ? (
        <p className="text-xs text-slate-400 mt-4">Your team is not taking part in this round.</p>
      ) : !user ? (
        <p className="text-xs text-slate-400 mt-4">
          <Link to="/login" className="text-neon-cyan">Sign in</Link> and join a team to take part.
        </p>
      ) : taking === null ? null : finished ? (
        <p className="mt-4 px-4 py-3 rounded border border-neon-cyan/30 bg-neon-cyan/5 text-sm text-neon-cyan" role="status">
          You finished your interview{me?.completed_at ? ` on ${formatDateTime(me.completed_at)}` : ''}. The organisers review the results.
        </p>
      ) : (
        <>
          {round.game_status !== 'closed' && <BeforeYouStart minutes={minutes} questions={questions} />}
          {error && <p className="text-xs text-neon-pink mt-3" role="alert">{error}</p>}
          <div className="flex flex-wrap items-center gap-3 mt-4">
            {me?.can_start ? (
              <button type="button" onClick={start} disabled={opening} className="neon-btn neon-btn-primary px-5 py-2 text-xs disabled:opacity-60">
                {opening ? 'Opening the interview...' : me.status === 'not_started' || me.status === 'invited' ? 'Start my interview' : 'Continue my interview'}
              </button>
            ) : (
              me?.reason && <p className="text-xs text-slate-400">{me.reason}</p>
            )}
            {me && me.status !== 'not_started' && (
              <span className={`px-2 py-0.5 rounded border text-[11px] ${statusTone(me.status)}`}>{STATUS_LABEL[me.status] ?? me.status}</span>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** The hackathon page's AI interview rounds, for participants. */
export function InterviewRoundCards({
  hackathonId,
  rounds,
  inRound,
}: {
  hackathonId: number;
  rounds: HackathonRound[];
  inRound: (round: HackathonRound) => boolean | null;
}) {
  const shown = rounds.filter((r) => r.kind === 'interview' && (r.number === 1 || r.published));
  useEffect(() => {
    if (shown.length && window.location.hash.startsWith('#round-')) {
      document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'start' });
    }
  }, [shown.length]);
  if (!shown.length) return null;
  return (
    <div className="space-y-4">
      {shown.map((r) => (
        <InterviewCard key={r.number} hackathonId={hackathonId} round={r} taking={inRound(r)} />
      ))}
    </div>
  );
}
