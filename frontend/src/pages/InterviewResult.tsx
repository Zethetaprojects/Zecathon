import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Criterion, interviewsApi, Media, ResultQuestion, ResultResponse, Stage, TimelineEvent } from '../api/interviews';
import { formatError } from '../utils/formatError';
import { formatDateTime } from '../utils/hackathon';
import PageLayout from '../components/PageLayout';
import BackButton from '../components/BackButton';
import LoadingScreen from '../components/LoadingScreen';

// One candidate's AI interview, for organisers and judges. Everything here is AI output for a
// person to decide on: no pass/fail, no rank, no confidence figure, plain labels (ZIOS doc 06).

const SIGNAL: Record<string, string> = {
  fullscreen_exit: 'Left full screen',
  screen_share_stopped: 'Screen sharing stopped',
  screen_share_not_entire_screen: 'Shared a window, not the screen',
  multiple_displays: 'More than one display',
  tab_switch: 'Switched tab',
  focus_lost: 'Another window was in front',
  camera_lost: 'Camera stopped',
  paste_attempt: 'Tried to paste',
  similar_answer: 'Similar wording to another answer: needs review',
};
const COVERAGE: Record<string, string> = { addressed: 'Addressed', partial: 'Partly addressed', not_addressed: 'Not addressed' };
const DISPOSITION: Record<string, string> = { pending: 'needs review', dismissed: 'cleared', confirmed: 'confirmed by a reviewer' };
const METRIC: Record<string, [string, (v: number) => string]> = {
  duration_sec: ['Answer length', (v) => `${Math.round(v)} s`],
  speaking_time_sec: ['Speaking time', (v) => `${Math.round(v)} s`],
  silence_time_sec: ['Silence', (v) => `${Math.round(v)} s`],
  pause_count: ['Pauses', (v) => `${v}`],
  words_per_minute: ['Speaking pace', (v) => `${Math.round(v)} words/min`],
  filler_count: ['Filler words', (v) => `${v}`],
  fillers_per_minute: ['Filler words per minute', (v) => v.toFixed(1)],
  face_visible_ratio: ['Face visible', (v) => `${Math.round(v * 100)} % of the time`],
  camera_gaze_ratio: ['Looking at the camera', (v) => `${Math.round(v * 100)} % of the time`],
  looking_away_ratio: ['Looking away', (v) => `${Math.round(v * 100)} % of the time`],
};
const METRIC_GROUP: Record<string, string> = {
  face_visible_ratio: 'gaze', camera_gaze_ratio: 'gaze', looking_away_ratio: 'gaze',
  words_per_minute: 'speech', filler_count: 'speech', fillers_per_minute: 'speech', speaking_time_sec: 'speech',
  silence_time_sec: 'speech', pause_count: 'speech',
};

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

export default function InterviewResult() {
  const { id, number, inviteId } = useParams<{ id: string; number: string; inviteId: string }>();
  const h = Number(id);
  const n = Number(number);
  const iid = Number(inviteId);
  const [data, setData] = useState<ResultResponse | null>(null);
  const [media, setMedia] = useState<Media | null>(null);
  const [error, setError] = useState('');
  const [evaluating, setEvaluating] = useState(false);
  const videos = useRef<Record<string, HTMLVideoElement | null>>({});

  const load = useCallback(
    () =>
      interviewsApi
        .result(h, n, iid)
        .then((r) => setData(r.data))
        .catch((err) => setError(formatError(err, 'Could not load the result'))),
    [h, n, iid],
  );
  const loadMedia = useCallback(
    () => interviewsApi.media(h, n, iid).then((r) => setMedia(r.data)).catch(() => setMedia(null)),
    [h, n, iid],
  );
  useEffect(() => {
    load();
    loadMedia();
    // Media links live 15 minutes: fetch fresh ones before they expire.
    const t = window.setInterval(loadMedia, 12 * 60_000);
    return () => window.clearInterval(t);
  }, [load, loadMedia]);

  // While a stage runs, re-read every 10 s so marks show as soon as scoring completes.
  const stages = data?.result?.stages ?? data?.evaluation?.stages ?? {};
  const running = Object.values(stages).some((s) => s === 'queued' || s === 'running');
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(load, 10_000);
    return () => window.clearInterval(t);
  }, [running, load]);

  const evaluate = async (list: Stage[]) => {
    setEvaluating(true);
    try {
      await interviewsApi.evaluate(h, n, list, [iid]);
      await load();
    } catch (err) {
      setError(formatError(err, 'Could not start the evaluation'));
    } finally {
      setEvaluating(false);
    }
  };

  const seek = (questionId: string, ms: number) => {
    const v = videos.current[questionId];
    if (!v) return;
    v.currentTime = Math.max(0, ms / 1000 - 1);
    v.scrollIntoView({ block: 'center', behavior: 'smooth' });
    v.play().catch(() => undefined);
  };

  if (!data && !error) return <PageLayout><div className="py-24"><LoadingScreen message="Loading the result..." /></div></PageLayout>;

  const c = data?.candidate;
  const r = data?.result;
  const answers = data?.evaluation?.runs?.[data.evaluation.runs.length - 1]?.answers ?? {};
  const allCriteria = r?.questions.flatMap((q) => q.criteria) ?? [];
  const cov = (k: string) => allCriteria.filter((x) => x.coverage === k).length;
  const flags = r?.integrity?.flags ?? [];
  const pendingFlags = flags.filter((f) => f.disposition === 'pending').length;
  const videoFor = (qid: string) => media?.data.find((m) => m.question_id === qid && m.kind === 'answer_video');

  return (
    <PageLayout className="px-4 py-8 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-5">
        <BackButton to={`/hackathons/${h}/rounds/${n}/interview`} label="Back to the interview" />
        {error && <div className="px-4 py-3 rounded bg-neon-pink/10 border border-neon-pink/30 text-neon-pink text-sm" role="alert">{error}</div>}

        {c && (
          <section className="glass-panel p-6 grid md:grid-cols-2 gap-6">
            <div>
              <h1 className="text-xl text-white font-semibold">{c.name}</h1>
              <p className="text-sm text-slate-400 mt-1">
                {c.team ?? 'No team'} · {c.set_label}
                {c.completed_at && ` · finished ${formatDateTime(c.completed_at)}`}
                {c.time_expired && ' · time ran out'}
              </p>
              <ul className="mt-3 text-xs text-slate-400 space-y-1">
                {(['transcription', 'scoring', 'behaviour'] as Stage[]).map((s) => {
                  const st = stages[s] ?? 'not_requested';
                  const a = answers[s];
                  return (
                    <li key={s}>
                      <span className="capitalize text-slate-300">{s}</span>: {st.replace('_', ' ')}
                      {a && st !== 'completed' && ` (${a.done + a.failed} of ${a.total} answers)`}
                      {st === 'failed' && (
                        <button onClick={() => evaluate([s])} className="ml-2 text-neon-cyan">Retry</button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {r?.reviewed_by_human && <p className="text-xs text-neon-cyan mt-2">Reviewed by a person</p>}
              <p className="text-[11px] text-slate-500 mt-3">AI-assisted evaluation. Marks are suggestions; a person makes the decision.</p>
            </div>
            {r && r.total != null ? (
              <div>
                <p className="text-[11px] pixel-caps text-slate-400">AI-suggested marks</p>
                <p className="text-3xl text-white font-semibold">
                  {r.total} <span className="text-base text-slate-400">/ {r.max_total}</span>
                </p>
                <Bar value={r.total} max={r.max_total ?? 1} />
                <div className="mt-3 space-y-1">
                  {r.questions.map((q) => (
                    <div key={q.question_id} className="text-[11px] text-slate-400">
                      <span>Q{q.position}: {q.marks ?? '—'} / {q.max_marks}</span>
                      <Bar value={q.marks ?? 0} max={q.max_marks} thin />
                    </div>
                  ))}
                </div>
                {allCriteria.some((x) => x.coverage) && (
                  <p className="text-[11px] text-slate-400 mt-3">
                    Criteria: {cov('addressed')} addressed, {cov('partial')} partly, {cov('not_addressed')} not addressed
                  </p>
                )}
                <p className="text-[11px] text-slate-400 mt-1">
                  {flags.length === 0 ? 'No integrity flags' : `${flags.length} flag${flags.length === 1 ? '' : 's'}, ${pendingFlags ? `${pendingFlags} to review` : 'all cleared'}`}
                </p>
              </div>
            ) : (
              <div className="text-sm text-slate-300">
                {data?.notice === 'not_completed' ? (
                  <p>This person hasn't finished the interview yet.</p>
                ) : data?.notice === 'erased' ? (
                  <p>This candidate's data was erased.</p>
                ) : running ? (
                  <p role="status">Marking in progress. This page updates by itself.</p>
                ) : (
                  <>
                    <p>Not evaluated yet.</p>
                    <button onClick={() => evaluate(['scoring'])} disabled={evaluating} className="mt-3 px-4 py-2 rounded neon-btn neon-btn-primary text-xs disabled:opacity-50">
                      {evaluating ? 'Starting…' : 'Evaluate this interview'}
                    </button>
                  </>
                )}
              </div>
            )}
          </section>
        )}

        {r?.cohort && (
          <p className="glass-panel p-4 text-sm text-slate-300">
            Scored higher than {r.cohort.percentile} % of the {r.cohort.size - 1} other candidates in this assessment.
            {r.cohort.set_percentile != null && r.cohort.set_size != null &&
              ` Within ${r.set_label}: higher than ${r.cohort.set_percentile} % of the ${r.cohort.set_size - 1} others.`}
            {r.cohort.set_averages && r.cohort.set_averages.length > 1 && (
              <span className="block text-xs text-slate-400 mt-1">
                Sets differ in difficulty: {r.cohort.set_averages.map((s) => `${s.set_label} averages ${Math.round(s.average_percent)} %`).join(', ')}.
              </span>
            )}
          </p>
        )}

        {r?.summary && (
          <section className="glass-panel p-5">
            <h2 className="text-[11px] pixel-caps text-slate-400 mb-2">AI summary of the answers</h2>
            <p className="text-sm text-white">{r.summary.overview}</p>
            <div className="grid sm:grid-cols-2 gap-4 mt-3 text-sm">
              {(['strengths', 'gaps'] as const).map((k) =>
                r.summary![k].length ? (
                  <div key={k}>
                    <p className="text-[11px] pixel-caps text-slate-400 mb-1">{k === 'strengths' ? 'Strengths' : 'Gaps'}</p>
                    <ul className="space-y-2">
                      {r.summary![k].map((p, i) => {
                        const q = r.questions.find((x) => x.question_id === p.question_id);
                        return (
                          <li key={i} className="text-slate-300">
                            {p.text} <span className="text-slate-500 text-xs">(Q{q?.position})</span>
                            {p.quote && (
                              <Quote text={p.quote.text} startMs={p.quote.start_ms} onSeek={(ms) => seek(p.question_id, ms)} />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null,
              )}
            </div>
          </section>
        )}

        {r?.questions.map((q) => (
          <QuestionBlock
            key={q.question_id}
            q={q}
            video={videoFor(q.question_id)?.url}
            mediaNote={
              r.media_expired || media?.media_expired
                ? `Recordings deleted on ${formatDateTime(r.media_expires_at ?? '')}.`
                : media?.unavailable
                ? 'Recordings are not available for this interview.'
                : null
            }
            screenshots={media?.screenshots ?? []}
            behaviour={r.behaviour?.questions.find((b) => b.question_id === q.question_id)}
            behaviourPending={stages.behaviour === 'queued' || stages.behaviour === 'running'}
            videoRef={(el) => { videos.current[q.question_id] = el; }}
            onSeek={(ms) => seek(q.question_id, ms)}
          />
        ))}

        {flags.length > 0 && (
          <section className="glass-panel p-5">
            <h2 className="text-[11px] pixel-caps text-slate-400 mb-2">Integrity flags</h2>
            <p className="text-xs text-slate-500 mb-2">Evidence for a person to look at, never a verdict. Notifications and flaky devices raise flags too.</p>
            <ul className="space-y-2 text-sm">
              {flags.map((f, i) => (
                <li key={i} className="text-slate-300">
                  {SIGNAL[f.signal] ?? f.signal} <span className="text-xs text-slate-500">· {formatDateTime(f.occurred_at)} · {DISPOSITION[f.disposition] ?? f.disposition}</span>
                  {f.summary && <span className="block text-xs text-slate-400">{f.summary}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {media && media.screenshots.length > 0 && (
          <section className="glass-panel p-5">
            <h2 className="text-[11px] pixel-caps text-slate-400 mb-2">Screenshots</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {media.screenshots.map((s) => (
                <a key={s.taken_at} href={s.url} target="_blank" rel="noreferrer" className="block">
                  <img src={s.url} alt={`Screen at ${formatDateTime(s.taken_at)}`} loading="lazy" className="rounded border border-white/10" />
                  <span className="text-[10px] text-slate-500">{formatDateTime(s.taken_at)}</span>
                </a>
              ))}
            </div>
          </section>
        )}
      </div>
    </PageLayout>
  );
}

function Bar({ value, max, thin }: { value: number; max: number; thin?: boolean }) {
  return (
    <div className={`${thin ? 'h-1' : 'h-2'} rounded bg-white/10 overflow-hidden mt-1`} aria-hidden>
      <div className="h-full bg-neon-cyan/70" style={{ width: `${Math.min(100, (100 * value) / (max || 1))}%` }} />
    </div>
  );
}

function Quote({ text, startMs, onSeek }: { text: string; startMs?: number; onSeek: (ms: number) => void }) {
  return (
    <span className="block mt-1 text-xs text-slate-400 italic">
      {startMs != null && (
        <button onClick={() => onSeek(startMs)} className="not-italic mr-2 px-1.5 py-0.5 rounded border border-neon-cyan/40 text-neon-cyan" aria-label={`Play from ${clock(startMs)}`}>
          {clock(startMs)}
        </button>
      )}
      “{text}”
    </span>
  );
}

function CoverageDots({ criteria }: { criteria: Criterion[] }) {
  if (!criteria.some((c) => c.coverage)) return null;
  return (
    <span className="flex gap-1" aria-label={criteria.map((c) => COVERAGE[c.coverage ?? ''] ?? '').join(', ')}>
      {criteria.map((c) => (
        <span
          key={c.criterion_id}
          className={`w-2.5 h-2.5 rounded-full border border-neon-cyan ${c.coverage === 'addressed' ? 'bg-neon-cyan' : c.coverage === 'partial' ? 'bg-gradient-to-r from-neon-cyan from-50% to-transparent to-50%' : ''}`}
        />
      ))}
    </span>
  );
}

function Timeline({ events, duration, approximate, onSeek }: { events: TimelineEvent[]; duration: number; approximate: boolean; onSeek: (ms: number) => void }) {
  const placed = events.filter((e) => e.offset_ms != null);
  const loose = events.filter((e) => e.offset_ms == null);
  const pos = (ms: number) => `${Math.min(100, (100 * ms) / (duration || 1))}%`;
  return (
    <div className="mt-2">
      <div className="relative h-5 rounded bg-white/5" role="list" aria-label="What happened during the answer">
        {placed.map((e, i) => {
          const label = e.label ?? (e.signal ? SIGNAL[e.signal] : e.kind);
          if (e.end_ms != null && (e.kind === 'looking_away' || e.kind === 'long_pause')) {
            return (
              <button
                key={i}
                role="listitem"
                title={label}
                aria-label={`${label} at ${clock(e.offset_ms!)}`}
                onClick={() => onSeek(e.offset_ms!)}
                className="absolute top-0 h-full bg-white/15"
                style={{ left: pos(e.offset_ms!), width: `calc(${pos(e.end_ms - e.offset_ms!)} )` }}
              />
            );
          }
          return (
            <button
              key={i}
              role="listitem"
              title={label}
              aria-label={`${label} at ${clock(e.offset_ms!)}`}
              onClick={() => onSeek(e.offset_ms!)}
              className={`absolute top-0 ${e.kind === 'flag' ? 'h-full w-0.5 bg-neon-yellow' : 'top-1.5 w-2 h-2 rounded-full bg-slate-400'}`}
              style={{ left: pos(e.offset_ms!) }}
            />
          );
        })}
      </div>
      {approximate && <p className="text-[10px] text-slate-500 mt-1">Positions are approximate.</p>}
      {loose.length > 0 && (
        <ul className="text-[11px] text-slate-400 mt-1">
          {loose.map((e, i) => <li key={i}>{e.label ?? (e.signal ? SIGNAL[e.signal] : e.kind)}</li>)}
        </ul>
      )}
    </div>
  );
}

function QuestionBlock({
  q, video, mediaNote, behaviour, behaviourPending, videoRef, onSeek,
}: {
  q: ResultQuestion; video?: string; mediaNote: string | null; screenshots: Media['screenshots'];
  behaviour?: { metrics: Record<string, number | null>; reliability?: { level: string; reasons: string[]; affects: string[] } };
  behaviourPending: boolean; videoRef: (el: HTMLVideoElement | null) => void; onSeek: (ms: number) => void;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const checkAudio = q.transcript_quality?.check_audio;
  const dimmed = new Set(behaviour?.reliability && behaviour.reliability.level !== 'good' ? behaviour.reliability.affects : []);
  return (
    <section className="glass-panel p-5">
      <div className="flex flex-wrap items-center gap-3 mb-2">
        <span className="text-[11px] text-slate-500">Q{q.position}</span>
        <CoverageDots criteria={q.criteria} />
        <span className="ml-auto text-sm text-white">
          {q.marks ?? '—'} / {q.max_marks}
          {checkAudio && <span className="ml-2 text-[11px] text-neon-yellow">listen first</span>}
        </span>
      </div>
      <p className="text-white text-sm">{q.prompt}</p>
      {!q.answered && <p className="text-xs text-slate-400 mt-1">Not answered (no recording), so it earns no marks.</p>}

      {video ? (
        <video ref={videoRef} src={video} controls preload="metadata" className="w-full mt-3 rounded border border-white/10 bg-black" />
      ) : (
        mediaNote && q.answered && <p className="text-xs text-slate-500 mt-3">{mediaNote}</p>
      )}
      {q.timeline && <Timeline events={q.timeline.events} duration={q.timeline.duration_ms} approximate={q.timeline.approximate} onSeek={onSeek} />}

      {checkAudio && (
        <p className="text-xs text-neon-yellow mt-3">Some words may be mis-heard, so listen before relying on the transcript.</p>
      )}

      {q.criteria.length > 0 && (
        <ul className="mt-4 space-y-3">
          {q.criteria.map((c) => (
            <li key={c.criterion_id} className="border-t border-white/5 pt-3">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-sm text-slate-200">{c.text}</span>
                <span className="ml-auto text-sm text-white">{c.marks ?? '—'} / {c.max_marks}</span>
                {c.coverage && <span className="text-[11px] text-slate-400">{COVERAGE[c.coverage]}</span>}
              </div>
              {c.rationale && (
                <button onClick={() => setOpen((o) => ({ ...o, [c.criterion_id]: !o[c.criterion_id] }))} className="text-[11px] text-neon-cyan mt-1" aria-expanded={!!open[c.criterion_id]}>
                  {open[c.criterion_id] ? 'Hide why' : 'See why'}
                </button>
              )}
              {open[c.criterion_id] && (
                <div className="mt-1">
                  <p className="text-xs text-slate-300">{c.rationale}</p>
                  {(c.evidence ?? []).map((e, i) => (
                    <Quote key={i} text={e.quote} startMs={e.start_ms} onSeek={onSeek} />
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {q.transcript && (
        <details className="mt-4">
          <summary className="text-[11px] pixel-caps text-slate-400 cursor-pointer">Transcript</summary>
          <p className="text-xs text-slate-300 mt-2 whitespace-pre-line">{q.transcript}</p>
        </details>
      )}

      {behaviour ? (
        <div className="mt-4">
          <p className="text-[11px] pixel-caps text-slate-400 mb-1">Delivery measurements</p>
          <table className="text-xs w-full">
            <tbody>
              {Object.entries(behaviour.metrics).map(([k, v]) =>
                v == null || !METRIC[k] ? null : (
                  <tr key={k} className={dimmed.has(METRIC_GROUP[k] ?? '') ? 'opacity-50' : ''}>
                    <td className="py-0.5 text-slate-400">{METRIC[k][0]}</td>
                    <td className="py-0.5 text-slate-200 text-right">{METRIC[k][1](v)}</td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
          {behaviour.reliability && behaviour.reliability.level !== 'good' &&
            behaviour.reliability.reasons.map((reason, i) => <p key={i} className="text-[11px] text-slate-500 mt-1">{reason}</p>)}
        </div>
      ) : (
        behaviourPending && <p className="text-[11px] text-slate-500 mt-3">Delivery measurements in progress.</p>
      )}
    </section>
  );
}
