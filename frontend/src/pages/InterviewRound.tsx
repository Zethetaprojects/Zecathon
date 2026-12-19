import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  Assessment, Candidate, EvaluationProgress, InterviewState, interviewsApi, NewAssessment, Question, QuestionSet, RubricLine, Stage,
} from '../api/interviews';
import { formatError } from '../utils/formatError';
import { formatDateTime } from '../utils/hackathon';
import { useConfirm } from '../hooks/useConfirm';
import PageLayout from '../components/PageLayout';
import BackButton from '../components/BackButton';
import LoadingScreen from '../components/LoadingScreen';
import CopyButton from '../components/CopyButton';
import { STATUS_LABEL, statusTone } from '../components/InterviewRounds';
import CvButton from '../components/CvButton';

/**
 * Organiser page for an AI interview round (ZIOS assessment mode): draft the questions
 * from a problem statement, review and publish them, follow the candidates, evaluate,
 * and read the AI-suggested marks. Marks are suggestions for people to decide on.
 */
export default function InterviewRound() {
  const { id, number } = useParams<{ id: string; number: string }>();
  const h = Number(id);
  const n = Number(number);
  const [state, setState] = useState<InterviewState | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState<'questions' | 'candidates' | 'results'>('questions');
  // Tracks: ?ps=<id> shows that problem statement's question bank; none = the round-wide bank.
  const [params, setParams] = useSearchParams();
  const ps = params.get('ps') ? Number(params.get('ps')) : null;

  const load = useCallback(
    () =>
      interviewsApi
        .state(h, n, ps)
        .then((r) => setState(r.data))
        .catch((err) => setError(formatError(err, 'Could not load the interview'))),
    [h, n, ps],
  );
  useEffect(() => {
    load();
  }, [load]);

  // While ZIOS drafts the sets (tens of seconds), check every 4 s for up to 5 minutes.
  const generating = state?.assessment?.status === 'generating';
  useEffect(() => {
    if (!generating) return;
    const started = Date.now();
    const t = window.setInterval(() => {
      if (Date.now() - started > 5 * 60_000) window.clearInterval(t);
      else load();
    }, 4000);
    return () => window.clearInterval(t);
  }, [generating, load]);

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 5000);
  };

  if (!state && !error) return <PageLayout><div className="py-24"><LoadingScreen message="Loading the interview..." /></div></PageLayout>;

  const a = state?.assessment ?? null;
  const showForm = state && state.can_edit && (!a || a.status === 'failed');

  return (
    <PageLayout className="px-4 py-8 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto">
        <div className="mb-4">
          <BackButton to={`/hackathons/${h}/rounds`} label="Back to rounds" />
        </div>
        <div className="glass-panel p-6 mb-6">
          <p className="text-[10px] uppercase tracking-widest text-slate-500">
            {state?.hackathon_name} · Round {n}
          </p>
          <h1 className="font-pixel text-lg text-white text-shadow-neon mt-1 mb-2">AI INTERVIEW: {state?.round.name?.toUpperCase()}</h1>
          <p className="text-slate-400 text-sm">
            Each member records a timed video interview on ZIOS. You review and publish the questions; ZIOS suggests marks
            with reasons and quotes. The marks are suggestions for you and your judges: nobody is passed, failed or
            selected automatically.
          </p>
          <div className="flex flex-wrap gap-2 mt-3 text-[11px]">
            {state && <span className={`px-2 py-0.5 rounded border ${statusTone(state.round.status)}`}>Round {state.round.status}</span>}
            {state?.test_mode && (
              <span className="px-2 py-0.5 rounded border border-neon-yellow/40 text-neon-yellow" title="ZIOS test key: no emails, no credits used, a daily limit of 50 AI operations">
                Test mode
              </span>
            )}
            {a && <span className="px-2 py-0.5 rounded border border-white/15 text-slate-300">{a.title}</span>}
          </div>
        </div>

        {error && <Banner tone="error" onClose={() => setError('')}>{error}</Banner>}
        {notice && <Banner tone="ok">{notice}</Banner>}
        {state && !state.configured && (
          <Banner tone="error">
            AI interviews are not set up on this server yet: an admin needs to add the ZIOS address and key (ZIOS_API, ZIOS_KEY,
            ZIOS_WEBHOOK_SECRET).
          </Banner>
        )}
        {state?.error && <Banner tone="error">{state.error}</Banner>}

        {state && <BankPicker state={state} value={ps} onChange={(v) => setParams(v == null ? {} : { ps: String(v) })} />}

        {state && showForm && (
          <NewAssessmentForm
            key={ps ?? 'round'}
            h={h}
            n={n}
            state={state}
            failed={a?.status === 'failed' ? a : null}
            onCreated={() => {
              flash('Drafting the questions. This usually takes under a minute.');
              load();
            }}
            onError={setError}
          />
        )}

        {state && a && a.status === 'generating' && (
          <div className="glass-panel p-8 text-center" role="status" aria-live="polite">
            <p className="text-white font-semibold">
              Drafting {a.config.set_count ?? 5} sets of {a.config.questions_per_set ?? 4} questions…
            </p>
            <p className="text-slate-400 text-sm mt-2">This page updates by itself. It usually takes under a minute.</p>
          </div>
        )}

        {state && a && (a.status === 'drafted' || a.status === 'archived') && (
          <>
            <div role="tablist" className="flex flex-wrap gap-2 mb-4">
              {(
                [
                  ['questions', 'Questions'],
                  ['candidates', 'Candidates'],
                  ['results', 'Evaluate & marks'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                  className={`px-4 py-2 rounded text-xs border ${tab === key ? 'border-neon-cyan text-neon-cyan bg-neon-cyan/10' : 'border-white/15 text-slate-300'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {tab === 'questions' && (
              <QuestionsTab h={h} n={n} state={state} assessment={a} reload={load} onError={setError} flash={flash} />
            )}
            {tab === 'candidates' && <CandidatesTab h={h} n={n} state={state} assessment={a} onError={setError} flash={flash} />}
            {tab === 'results' && <ResultsTab h={h} n={n} state={state} assessment={a} onError={setError} />}
          </>
        )}
      </div>
    </PageLayout>
  );
}

/** Tracks: one question bank per problem statement (teams get the bank of the statement they
 * submitted on), plus a round-wide bank for everyone else. Shown when the hackathon has statements. */
function BankPicker({ state, value, onChange }: { state: InterviewState; value: number | null; onChange: (v: number | null) => void }) {
  const banks = new Map((state.banks ?? []).map((b) => [b.problem_statement_id, b]));
  const counts = state.statement_teams ?? {};
  const statements = state.problem_statements.filter((p) => counts[String(p.id)] || banks.has(p.id));
  if (!statements.length && !(state.banks ?? []).some((b) => b.problem_statement_id != null)) return null;
  const label = (id: number | null) => {
    const b = banks.get(id);
    return b ? (b.published ? 'published' : b.status === 'generating' ? 'drafting' : 'in review') : 'no questions yet';
  };
  const tab = (id: number | null, title: string, teams?: number) => (
    <button
      key={id ?? 'round'}
      type="button"
      onClick={() => onChange(id)}
      className={`px-3 py-2 rounded-lg text-left text-xs border ${value === id ? 'border-neon-cyan text-neon-cyan bg-neon-cyan/10' : 'border-white/15 text-slate-300'}`}
    >
      <span className="block font-semibold">{title}</span>
      <span className="block text-[10px] text-slate-400">
        {teams != null ? `${teams} team${teams === 1 ? '' : 's'} · ` : ''}
        {label(id)}
      </span>
    </button>
  );
  return (
    <div className="glass-panel p-4 mb-6">
      <p className="text-xs text-slate-400 mb-3">
        Question banks: each member gets the bank of the problem statement their team submitted on; teams whose statement has no
        bank get the round-wide one.
      </p>
      <div className="flex flex-wrap gap-2">
        {tab(null, 'Round-wide')}
        {statements.map((p) => tab(p.id, p.title, counts[String(p.id)] ?? 0))}
      </div>
    </div>
  );
}

function Banner({ tone, children, onClose }: { tone: 'error' | 'ok'; children: React.ReactNode; onClose?: () => void }) {
  const cls = tone === 'error' ? 'bg-neon-pink/10 border-neon-pink/30 text-neon-pink' : 'bg-neon-cyan/10 border-neon-cyan/30 text-neon-cyan';
  return (
    <div className={`mb-6 px-4 py-3 rounded border text-sm flex justify-between gap-4 ${cls}`} role={tone === 'error' ? 'alert' : 'status'}>
      <span>{children}</span>
      {onClose && (
        <button onClick={onClose} className="text-xs opacity-70 hover:opacity-100" aria-label="Dismiss">
          ✕
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- new assessment

function NewAssessmentForm({
  h, n, state, failed, onCreated, onError,
}: { h: number; n: number; state: InterviewState; failed: Assessment | null; onCreated: () => void; onError: (m: string) => void }) {
  const first = state.problem_statements.find((p) => p.id === state.bank) ?? state.problem_statements[0];
  const [form, setForm] = useState<NewAssessment>({
    title: failed?.title ?? first?.title ?? `${state.hackathon_name} interview`,
    problem_statement: first ? `${first.title}\n\n${first.description}`.trim() : '',
    set_count: 5,
    questions_per_set: 4,
    points_per_question: 25,
    include_general_question: true,
    time_limit_min: 30,
    instructions: '',
  });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<NewAssessment>) => setForm((f) => ({ ...f, ...p }));
  const len = form.problem_statement.trim().length;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (len < 50) return onError('The problem statement needs at least 50 characters.');
    setBusy(true);
    try {
      await interviewsApi.create(h, n, {
        ...form,
        problem_statement_id: state.bank ?? null,
        problem_statement: form.problem_statement.trim(),
        instructions: form.instructions?.trim() || null,
      });
      onCreated();
    } catch (err) {
      onError(formatError(err, 'Could not start drafting'));
    } finally {
      setBusy(false);
    }
  };

  const num = (key: keyof NewAssessment, label: string, min: number, max: number, hint: string) => (
    <label className="block">
      <span className="block text-xs pixel-caps text-slate-300 mb-2">{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={form[key] as number}
        onChange={(e) => set({ [key]: Number(e.target.value) } as Partial<NewAssessment>)}
        className="w-full rounded px-4 py-2 neon-input"
      />
      <span className="block text-[11px] text-slate-500 mt-1">{hint}</span>
    </label>
  );

  return (
    <form onSubmit={submit} className="glass-panel p-6 space-y-5">
      <div>
        <h2 className="text-white font-semibold">{failed ? 'Try again' : 'Draft the questions'}</h2>
        {failed ? (
          <p className="text-sm text-neon-pink mt-1">Drafting failed{failed.error ? `: ${failed.error}` : ''}. A clearer problem statement usually helps.</p>
        ) : (
          <p className="text-sm text-slate-400 mt-1">
            ZIOS drafts several comparable question sets from your problem statement, each with a marking rubric. You review and
            edit them before anyone sees them. Candidates are spread across the sets.
          </p>
        )}
      </div>
      {state.problem_statements.length > 1 && (
        <label className="block">
          <span className="block text-xs pixel-caps text-slate-300 mb-2">Start from a problem statement</span>
          <select
            className="w-full rounded px-4 py-2 neon-input neon-select"
            onChange={(e) => {
              const ps = state.problem_statements.find((p) => p.id === Number(e.target.value));
              if (ps) set({ title: ps.title, problem_statement: `${ps.title}\n\n${ps.description}`.trim() });
            }}
          >
            {state.problem_statements.map((p) => (
              <option key={p.id} value={p.id}>{p.title}</option>
            ))}
          </select>
        </label>
      )}
      <label className="block">
        <span className="block text-xs pixel-caps text-slate-300 mb-2">Title</span>
        <input value={form.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} className="w-full rounded px-4 py-2 neon-input" required />
      </label>
      <label className="block">
        <span className="block text-xs pixel-caps text-slate-300 mb-2">Problem statement</span>
        <textarea
          value={form.problem_statement}
          maxLength={20000}
          rows={8}
          onChange={(e) => set({ problem_statement: e.target.value })}
          className="w-full rounded px-4 py-3 neon-input text-sm"
          aria-describedby="ps-count"
        />
        <span id="ps-count" className={`block text-[11px] mt-1 ${len < 50 ? 'text-neon-pink' : 'text-slate-500'}`}>
          {len} characters (50 to 20,000)
        </span>
      </label>
      <details className="rounded border border-white/10 p-4">
        <summary className="text-xs pixel-caps text-slate-300 cursor-pointer">Options</summary>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
          {num('set_count', 'Question sets', 1, 10, '1 to 10. More sets make sharing answers less useful.')}
          {num('questions_per_set', 'Questions per set', 2, 6, '2 to 6, including the general question.')}
          {num('points_per_question', 'Marks per question', 5, 100, '5 to 100.')}
          {num('time_limit_min', 'Time limit (minutes)', 10, 180, 'One timer for the whole interview.')}
          <label className="flex items-center gap-2 text-sm text-slate-300 sm:col-span-2 self-center">
            <input
              type="checkbox"
              checked={form.include_general_question}
              onChange={(e) => set({ include_general_question: e.target.checked })}
            />
            Include one general (not problem-specific) question per set
          </label>
        </div>
        <label className="block mt-4">
          <span className="block text-xs pixel-caps text-slate-300 mb-2">Guidance for the drafting (optional)</span>
          <textarea
            value={form.instructions ?? ''}
            maxLength={2000}
            rows={2}
            onChange={(e) => set({ instructions: e.target.value })}
            placeholder="e.g. Focus on data modelling and trade-offs; first-year students."
            className="w-full rounded px-4 py-2 neon-input text-sm"
          />
        </label>
      </details>
      <div className="flex justify-end">
        <button type="submit" disabled={busy || !state.configured} className="px-5 py-2 rounded neon-btn neon-btn-primary text-xs disabled:opacity-50">
          {busy ? 'Starting…' : 'Draft the questions'}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- questions

const sumOf = (rubric: RubricLine[]) => rubric.reduce((t, r) => t + (Number.isFinite(r.points) ? r.points : 0), 0);

function QuestionsTab({
  h, n, state, assessment, reload, onError, flash,
}: {
  h: number; n: number; state: InterviewState; assessment: Assessment; reload: () => Promise<void>;
  onError: (m: string) => void; flash: (m: string) => void;
}) {
  const confirm = useConfirm();
  const [active, setActive] = useState(0);
  const [publishErrors, setPublishErrors] = useState<{ setLabel: string; errors: string[] }[]>([]);
  const [busy, setBusy] = useState(false);
  const [setUndo, setSetUndo] = useState<Record<string, Question[]>>({});
  const sets = state.sets;
  const marks = assessment.config.points_per_question ?? 25;
  const current = sets[active];
  const offBy = sets.flatMap((s) => s.questions.filter((q) => sumOf(q.rubric) !== marks).map((q) => `${s.set_label}, question ${q.position}`));
  const allPublished = sets.length > 0 && sets.every((s) => s.status === 'published');

  // Narration is prepared after publishing; re-read every 10 s while any set is still pending.
  const pending = sets.some((s) => s.narration === 'pending');
  useEffect(() => {
    if (!pending) return;
    const t = window.setInterval(reload, 10_000);
    return () => window.clearInterval(t);
  }, [pending, reload]);

  const publish = async () => {
    const ok = await confirm({
      title: 'Publish every set?',
      message: "Candidates will get exactly these questions. Published sets can't be edited.",
      confirmLabel: 'Publish',
    });
    if (!ok) return;
    setBusy(true);
    setPublishErrors([]);
    try {
      await interviewsApi.publish(h, n, state.bank);
      flash('Published. Candidates can now start their interviews while the round is open.');
      await reload();
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      if (detail && typeof detail === 'object' && Array.isArray(detail.sets)) {
        setPublishErrors(detail.sets);
        const firstBad = sets.findIndex((s) => s.set_label === detail.sets[0]?.setLabel);
        if (firstBad >= 0) setActive(firstBad);
      } else onError(formatError(err, 'Could not publish'));
    } finally {
      setBusy(false);
    }
  };

  const regenerateSet = async (s: QuestionSet) => {
    const instruction = window.prompt(
      `Rewrite every problem question of ${s.set_label}? The general question is kept.\n\nOptional comment for the AI (e.g. "make it harder"):`,
      '',
    );
    if (instruction === null) return;
    setBusy(true);
    try {
      const { data } = await interviewsApi.regenerateSet(h, n, s.kit_id, instruction);
      setSetUndo((u) => ({ ...u, [s.kit_id]: data.previous }));
      await reload();
      flash(`${s.set_label} rewritten. Undo is available until you leave this page.`);
    } catch (err) {
      onError(formatError(err, 'Could not rewrite the set'));
    } finally {
      setBusy(false);
    }
  };

  const undoSet = async (s: QuestionSet) => {
    const previous = setUndo[s.kit_id];
    if (!previous) return;
    setBusy(true);
    try {
      for (const q of previous) {
        await interviewsApi.editQuestion(h, n, s.kit_id, q.id, {
          prompt: q.prompt, rubric: q.rubric, topic: q.topic ?? undefined, followups: q.followups ?? [], category: q.category,
        });
      }
      setSetUndo((u) => {
        const { [s.kit_id]: _, ...rest } = u;
        return rest;
      });
      await reload();
      flash(`${s.set_label} restored.`);
    } catch (err) {
      onError(formatError(err, 'Could not undo'));
    } finally {
      setBusy(false);
    }
  };

  const move = async (s: QuestionSet, index: number, by: number) => {
    const ids = s.questions.map((q) => q.id);
    const to = index + by;
    if (to < 0 || to >= ids.length) return;
    [ids[index], ids[to]] = [ids[to], ids[index]];
    try {
      await interviewsApi.reorder(h, n, s.kit_id, ids);
      await reload();
    } catch (err) {
      onError(formatError(err, 'Could not reorder'));
    }
  };

  const addQuestion = async (s: QuestionSet) => {
    try {
      await interviewsApi.addQuestion(h, n, s.kit_id, {
        prompt: 'New question: write it here.',
        rubric: [{ text: 'Describe what a full answer covers', points: marks }],
        topic: 'General',
      });
      await reload();
    } catch (err) {
      onError(formatError(err, 'Could not add a question'));
    }
  };

  return (
    <div className="space-y-4">
      <div className="glass-panel p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <p className="text-sm text-slate-300">
          {allPublished ? (
            <>All sets are published. Candidates get exactly these questions.</>
          ) : (
            <>
              <span className="text-neon-yellow font-semibold">Drafted by AI:</span> review every question before publishing. Each
              question is worth {marks} marks, and its rubric must add up to that.
            </>
          )}
        </p>
        {!allPublished && state.can_edit && (
          <button
            onClick={publish}
            disabled={busy || offBy.length > 0}
            title={offBy.length ? `Fix the marks first: ${offBy.join('; ')}` : undefined}
            className="px-5 py-2 rounded neon-btn neon-btn-primary text-xs whitespace-nowrap disabled:opacity-50"
          >
            Publish all sets
          </button>
        )}
      </div>
      {offBy.length > 0 && !allPublished && (
        <Banner tone="error">Rubric marks don't add up to {marks} in: {offBy.join('; ')}.</Banner>
      )}
      {publishErrors.length > 0 && (
        <Banner tone="error">
          ZIOS couldn't publish:{' '}
          {publishErrors.map((s) => `${s.setLabel}: ${s.errors.join(', ')}`).join(' · ')}
        </Banner>
      )}

      <div role="tablist" aria-label="Question sets" className="flex flex-wrap gap-2">
        {sets.map((s, i) => (
          <button
            key={s.kit_id}
            role="tab"
            aria-selected={i === active}
            onClick={() => setActive(i)}
            className={`px-3 py-1.5 rounded text-xs border flex items-center gap-2 ${i === active ? 'border-neon-cyan text-neon-cyan' : 'border-white/15 text-slate-300'}`}
          >
            <span aria-hidden className={`w-2 h-2 rounded-full ${s.status === 'published' ? 'bg-neon-cyan' : 'bg-neon-yellow'}`} />
            {s.set_label} <span className="text-slate-500">({s.status})</span>
          </button>
        ))}
      </div>

      {current && (
        <div className="space-y-4">
          <div className="glass-panel p-4 text-xs text-slate-400 flex flex-wrap items-center gap-x-4 gap-y-2">
            {current.status === 'published' ? (
              <>
                <span>Version {current.latest_version}</span>
                <span className="flex items-center gap-1">
                  Set id <code className="text-slate-300">{current.kit_id.slice(0, 8)}…</code>
                  <CopyButton text={current.kit_id} label="Copy" />
                </span>
                <span>
                  Audio:{' '}
                  {current.narration === 'pending'
                    ? 'preparing…'
                    : current.narration === 'failed'
                    ? 'unavailable; candidates read the text'
                    : current.narration === 'ready'
                    ? 'ready'
                    : 'off'}
                </span>
              </>
            ) : (
              state.can_edit && <KitSettings h={h} n={n} set={current} onSaved={reload} onError={onError} />
            )}
            {current.status === 'draft' && state.can_edit && (
              <span className="ml-auto flex gap-2">
                {setUndo[current.kit_id] && (
                  <button onClick={() => undoSet(current)} disabled={busy} className="px-3 py-1 rounded border border-white/15 text-slate-300">
                    Undo rewrite
                  </button>
                )}
                <button onClick={() => regenerateSet(current)} disabled={busy} className="px-3 py-1 rounded border border-neon-purple/40 text-neon-purple">
                  Rewrite this set…
                </button>
              </span>
            )}
          </div>
          {current.questions.map((q, i) => (
            <QuestionCard
              key={q.id}
              h={h}
              n={n}
              set={current}
              question={q}
              marks={marks}
              editable={current.status === 'draft' && state.can_edit}
              first={i === 0}
              last={i === current.questions.length - 1}
              onMove={(by) => move(current, i, by)}
              onSaved={reload}
              onError={onError}
            />
          ))}
          {current.status === 'draft' && state.can_edit && (
            <button onClick={() => addQuestion(current)} className="px-4 py-2 rounded border border-dashed border-white/20 text-slate-300 text-xs w-full">
              + Add a question
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function KitSettings({ h, n, set, onSaved, onError }: { h: number; n: number; set: QuestionSet; onSaved: () => Promise<void>; onError: (m: string) => void }) {
  const [time, setTime] = useState(set.settings?.time_limit_min ?? 30);
  const [shots, setShots] = useState(set.settings?.screenshot_interval_sec ?? 10);
  const [narration, setNarration] = useState(set.settings?.narration_enabled ?? true);
  const save = async () => {
    try {
      await interviewsApi.kitSettings(h, n, set.kit_id, { time_limit_min: time, screenshot_interval_sec: shots, narration_enabled: narration });
      await onSaved();
    } catch (err) {
      onError(formatError(err, 'Could not save the set settings'));
    }
  };
  return (
    <span className="flex flex-wrap items-center gap-3">
      <label>
        Time limit <input type="number" min={10} max={180} value={time} onChange={(e) => setTime(Number(e.target.value))} className="w-16 rounded px-2 py-1 neon-input" /> min
      </label>
      <label>
        Screenshot every <input type="number" min={5} max={60} value={shots} onChange={(e) => setShots(Number(e.target.value))} className="w-14 rounded px-2 py-1 neon-input" /> s
      </label>
      <label className="flex items-center gap-1">
        <input type="checkbox" checked={narration} onChange={(e) => setNarration(e.target.checked)} /> Read questions aloud
      </label>
      <button onClick={save} className="px-3 py-1 rounded border border-white/15 text-slate-300">Save</button>
    </span>
  );
}

function QuestionCard({
  h, n, set, question, marks, editable, first, last, onMove, onSaved, onError,
}: {
  h: number; n: number; set: QuestionSet; question: Question; marks: number; editable: boolean; first: boolean; last: boolean;
  onMove: (by: number) => void; onSaved: () => Promise<void>; onError: (m: string) => void;
}) {
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [previous, setPrevious] = useState<Question | null>(null);
  const [prompt, setPrompt] = useState(question.prompt);
  const [topic, setTopic] = useState(question.topic ?? '');
  const [followups, setFollowups] = useState((question.followups ?? []).join('\n'));
  const [rubric, setRubric] = useState<RubricLine[]>(question.rubric);

  useEffect(() => {
    if (editing) return;
    setPrompt(question.prompt);
    setTopic(question.topic ?? '');
    setFollowups((question.followups ?? []).join('\n'));
    setRubric(question.rubric);
  }, [question, editing]);

  const sum = sumOf(rubric);
  const shownSum = sumOf(question.rubric);

  const handle = async (fn: () => Promise<void>, failure: string) => {
    setBusy(true);
    setStale(false);
    try {
      await fn();
    } catch (err: any) {
      if (err?.response?.status === 409 && /changed since/i.test(err?.response?.data?.detail ?? '')) setStale(true);
      else onError(formatError(err, failure));
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    handle(async () => {
      if (sum !== marks) throw new Error(`The rubric adds up to ${sum}; it must be ${marks}.`);
      await interviewsApi.editQuestion(h, n, set.kit_id, question.id, {
        prompt: prompt.trim(),
        topic: topic.trim() || undefined,
        followups: followups.split('\n').map((f) => f.trim()).filter(Boolean),
        rubric: rubric.map((r) => ({ ...r, text: r.text.trim() })),
        expected_updated_at: question.updated_at,
      });
      setEditing(false);
      await onSaved();
    }, 'Could not save the question');

  const regenerate = async () => {
    const instruction = window.prompt('Rewrite this question with AI.\n\nOptional comment (e.g. "focus on the payment flow"):', '');
    if (instruction === null) return;
    await handle(async () => {
      const { data } = await interviewsApi.regenerateQuestion(h, n, set.kit_id, question.id, instruction, question.updated_at);
      setPrevious(data.previous);
      await onSaved();
    }, 'Could not rewrite the question');
  };

  const undo = () =>
    handle(async () => {
      if (!previous) return;
      await interviewsApi.editQuestion(h, n, set.kit_id, question.id, {
        prompt: previous.prompt, rubric: previous.rubric, topic: previous.topic ?? undefined, followups: previous.followups ?? [],
        category: previous.category, time_limit_sec: previous.time_limit_sec ?? null,
      });
      setPrevious(null);
      await onSaved();
    }, 'Could not undo');

  const remove = async () => {
    const ok = await confirm({ title: 'Delete this question?', message: question.prompt, confirmLabel: 'Delete', tone: 'danger' });
    if (!ok) return;
    await handle(async () => {
      await interviewsApi.deleteQuestion(h, n, set.kit_id, question.id);
      await onSaved();
    }, 'Could not delete the question');
  };

  return (
    <article className="glass-panel p-5" aria-busy={busy}>
      <div className="flex flex-wrap items-center gap-2 text-[11px] mb-2">
        <span className="text-slate-500">Q{question.position}</span>
        <span className={`px-2 py-0.5 rounded border ${question.category === 'general' ? 'border-neon-purple/40 text-neon-purple' : 'border-neon-cyan/40 text-neon-cyan'}`}>
          {question.category}
        </span>
        {question.topic && <span className="text-slate-400">{question.topic}</span>}
        {question.time_limit_sec ? <span className="text-slate-500">about {Math.round(question.time_limit_sec / 60)} min</span> : null}
        <span className={`ml-auto ${shownSum === marks ? 'text-slate-400' : 'text-neon-pink'}`}>
          {shownSum} / {marks} marks{shownSum !== marks && ` (${shownSum < marks ? `${marks - shownSum} short` : `${shownSum - marks} over`})`}
        </span>
      </div>

      {stale && (
        <Banner tone="error">
          This question changed since you opened it.{' '}
          <button className="underline" onClick={() => { setEditing(false); setStale(false); onSaved(); }}>Reload</button>
        </Banner>
      )}

      {editing ? (
        <div className="space-y-3">
          <label className="block">
            <span className="block text-[11px] pixel-caps text-slate-400 mb-1">Question</span>
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} className="w-full rounded px-3 py-2 neon-input text-sm" />
          </label>
          <label className="block">
            <span className="block text-[11px] pixel-caps text-slate-400 mb-1">Topic</span>
            <input value={topic} onChange={(e) => setTopic(e.target.value)} className="w-full rounded px-3 py-2 neon-input text-sm" />
          </label>
          <label className="block">
            <span className="block text-[11px] pixel-caps text-slate-400 mb-1">Follow-ups (one per line, answered in the same recording)</span>
            <textarea value={followups} onChange={(e) => setFollowups(e.target.value)} rows={2} className="w-full rounded px-3 py-2 neon-input text-sm" />
          </label>
          <fieldset>
            <legend className="text-[11px] pixel-caps text-slate-400 mb-1">
              Rubric{' '}
              <span className={sum === marks ? 'text-neon-cyan' : 'text-neon-pink'}>
                {sum} / {marks}
                {sum !== marks && ` (${sum < marks ? `${marks - sum} short` : `${sum - marks} over`})`}
              </span>
            </legend>
            {rubric.map((r, i) => (
              <div key={i} className="flex gap-2 mb-2">
                <input
                  value={r.text}
                  onChange={(e) => setRubric(rubric.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
                  aria-label={`Criterion ${i + 1}`}
                  className="flex-1 rounded px-3 py-1.5 neon-input text-sm"
                />
                <input
                  type="number"
                  min={0}
                  value={r.points}
                  onChange={(e) => setRubric(rubric.map((x, j) => (j === i ? { ...x, points: Math.max(0, Math.floor(Number(e.target.value))) } : x)))}
                  aria-label={`Marks for criterion ${i + 1}`}
                  className="w-20 rounded px-2 py-1.5 neon-input text-sm"
                />
                <button onClick={() => setRubric(rubric.filter((_, j) => j !== i))} className="text-xs text-slate-400 hover:text-neon-pink px-2" aria-label={`Remove criterion ${i + 1}`}>
                  ✕
                </button>
              </div>
            ))}
            <button onClick={() => setRubric([...rubric, { text: '', points: 0 }])} className="text-xs text-neon-cyan">
              + Add a criterion
            </button>
          </fieldset>
          <div className="flex justify-end gap-2">
            <button onClick={() => setEditing(false)} className="px-3 py-1.5 rounded border border-white/15 text-xs text-slate-300">Cancel</button>
            <button onClick={save} disabled={busy || sum !== marks || !prompt.trim()} className="px-4 py-1.5 rounded neon-btn neon-btn-cyan text-xs disabled:opacity-50">
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="text-white text-sm whitespace-pre-line">{question.prompt}</p>
          {(question.followups ?? []).length > 0 && (
            <ul className="mt-2 text-xs text-slate-400 list-disc pl-5">
              {question.followups!.map((f, i) => <li key={i}>Follow-up: {f}</li>)}
            </ul>
          )}
          <table className="w-full mt-3 text-xs">
            <tbody>
              {question.rubric.map((r, i) => (
                <tr key={r.id ?? i} className="border-t border-white/5">
                  <td className="py-1.5 pr-3 text-slate-300">{r.text}</td>
                  <td className="py-1.5 text-right text-slate-400 whitespace-nowrap">{r.points} marks</td>
                </tr>
              ))}
            </tbody>
          </table>
          {editable && (
            <div className="flex flex-wrap gap-2 mt-3 text-xs">
              <button onClick={() => setEditing(true)} className="px-3 py-1 rounded border border-white/15 text-slate-300">Edit</button>
              <button onClick={regenerate} disabled={busy} className="px-3 py-1 rounded border border-neon-purple/40 text-neon-purple disabled:opacity-50">
                {busy ? 'Working…' : 'Rewrite with AI…'}
              </button>
              {previous && (
                <button onClick={undo} disabled={busy} className="px-3 py-1 rounded border border-white/15 text-slate-300">Undo rewrite</button>
              )}
              <button onClick={() => onMove(-1)} disabled={first} className="px-2 py-1 rounded border border-white/15 text-slate-300 disabled:opacity-30" aria-label="Move up">↑</button>
              <button onClick={() => onMove(1)} disabled={last} className="px-2 py-1 rounded border border-white/15 text-slate-300 disabled:opacity-30" aria-label="Move down">↓</button>
              <button onClick={remove} className="px-3 py-1 rounded border border-neon-pink/30 text-neon-pink ml-auto">Delete</button>
            </div>
          )}
        </>
      )}
    </article>
  );
}

// ---------------------------------------------------------------- candidates

const STARTED = new Set(['consented', 'preflight', 'live']);
const DONE = new Set(['completed', 'scoring', 'reported', 'reviewed']);

function CandidatesTab({
  h, n, state, assessment, onError, flash,
}: { h: number; n: number; state: InterviewState; assessment: Assessment; onError: (m: string) => void; flash: (m: string) => void }) {
  const confirm = useConfirm();
  const [people, setPeople] = useState<Candidate[] | null>(null);
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    (sync = false) =>
      interviewsApi
        .candidates(h, n, sync, state.bank)
        .then((r) => setPeople(r.data.candidates))
        .catch((err) => onError(formatError(err, 'Could not load the candidates'))),
    [h, n, onError],
  );
  useEffect(() => {
    load(true);
  }, [load]);

  const counts = useMemo(() => {
    const c = { total: 0, none: 0, not_started: 0, in_progress: 0, finished: 0, expired: 0, cancelled: 0, evaluated: 0 };
    for (const p of people ?? []) {
      c.total++;
      if (p.status === 'not_invited') c.none++;
      else if (p.status === 'invited') c.not_started++;
      else if (STARTED.has(p.status)) c.in_progress++;
      else if (DONE.has(p.status)) c.finished++;
      else if (p.status === 'expired') c.expired++;
      else if (p.status === 'cancelled') c.cancelled++;
      if (p.scoring_status === 'completed') c.evaluated++;
    }
    return c;
  }, [people]);

  const shown = (people ?? []).filter((p) =>
    filter === 'all' ? true : filter === 'finished' ? DONE.has(p.status) : filter === 'started' ? STARTED.has(p.status) : p.status === filter,
  );

  const inviteAll = async () => {
    setBusy(true);
    try {
      const { data } = await interviewsApi.invite(h, n, undefined, state.bank);
      flash(`${data.created} link${data.created === 1 ? '' : 's'} made.${data.errors.length ? ` ${data.errors.length} failed: ${data.errors.map((e) => `${e.name} (${e.error})`).join(', ')}` : ''}`);
      await load();
    } catch (err) {
      onError(formatError(err, 'Could not make the links'));
    } finally {
      setBusy(false);
    }
  };

  const reissue = async (p: Candidate) => {
    const ok = await confirm({
      title: `New link for ${p.name}?`,
      message: 'Their old link stops working at once. They get the new one from the Start button on the hackathon page.',
      confirmLabel: 'Make a new link',
    });
    if (!ok || !p.id) return;
    try {
      await interviewsApi.reissue(h, n, p.id);
      flash(`New link made for ${p.name}.`);
      await load();
    } catch (err) {
      onError(formatError(err, 'Could not make a new link'));
    }
  };

  const cancel = async (p: Candidate) => {
    const ok = await confirm({
      title: `Cancel ${p.name}'s interview?`,
      message: "Their link stops working and they can't take the interview in this round.",
      confirmLabel: 'Cancel interview',
      tone: 'danger',
    });
    if (!ok || !p.id) return;
    try {
      await interviewsApi.cancel(h, n, p.id);
      await load();
    } catch (err) {
      onError(formatError(err, 'Could not cancel'));
    }
  };

  if (!people) return <div className="py-16"><LoadingScreen message="Loading candidates..." /></div>;

  return (
    <div className="space-y-4">
      <div className="glass-panel p-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-center">
        {(
          [
            ['In the round', counts.total],
            ['No link yet', counts.none],
            ['Not started', counts.not_started],
            ['In progress', counts.in_progress],
            ['Finished', counts.finished],
            ['Expired / cancelled', counts.expired + counts.cancelled],
            ['Marked by AI', counts.evaluated],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <p className="text-xl text-white font-semibold">{value}</p>
            <p className="text-[10px] uppercase tracking-wider text-slate-500">{label}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-400 max-w-2xl">
          {assessment.published
            ? 'Members start their own interview from the hackathon page while the round is open. You can also make everyone’s links now.'
            : 'Publish the questions first. Members can then start from the hackathon page.'}
        </p>
        <div className="flex gap-2">
          <select value={filter} onChange={(e) => setFilter(e.target.value)} className="rounded px-3 py-1.5 neon-input neon-select text-xs" aria-label="Filter by status">
            <option value="all">Everyone</option>
            <option value="not_invited">No link yet</option>
            <option value="invited">Not started</option>
            <option value="started">In progress</option>
            <option value="finished">Finished</option>
            <option value="expired">Link expired</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <button onClick={() => load(true)} className="px-3 py-1.5 rounded border border-white/15 text-xs text-slate-300">Refresh</button>
          {state.can_edit && assessment.published && counts.none > 0 && (
            <button onClick={inviteAll} disabled={busy} className="px-3 py-1.5 rounded neon-btn neon-btn-primary text-xs disabled:opacity-50">
              {busy ? 'Making links…' : `Make ${counts.none} link${counts.none === 1 ? '' : 's'}`}
            </button>
          )}
        </div>
      </div>

      <div className="glass-panel overflow-x-auto">
        <table className="m-cards w-full text-left text-sm">
          <thead>
            <tr className="text-[11px] pixel-caps text-slate-400 border-b border-white/10">
              <th className="p-3">Person</th>
              <th className="p-3">Team</th>
              <th className="p-3">Set</th>
              <th className="p-3">Status</th>
              <th className="p-3">Finished</th>
              <th className="p-3">AI-suggested marks</th>
              <th className="p-3">Flags</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr key={`${p.user_id}-${p.id}`} className="border-b border-white/5">
                <td className="p-3 text-white">
                  {p.name} <CvButton userId={p.user_id} hasCv={p.has_cv} name={p.name} className="ml-1" />
                  {p.outside_round && <span className="block text-[10px] text-slate-500">no longer in the round</span>}
                </td>
                <td className="p-3 text-slate-300">{p.team ?? '—'}</td>
                <td className="p-3 text-slate-300">{p.set_label ?? '—'}</td>
                <td className="p-3">
                  <span className={`px-2 py-0.5 rounded border text-[11px] ${statusTone(p.status)}`}>{STATUS_LABEL[p.status] ?? p.status}</span>
                  {p.time_expired && <span className="block text-[10px] text-slate-500 mt-1">time ran out</span>}
                </td>
                <td className="p-3 text-slate-400 text-xs">{p.completed_at ? formatDateTime(p.completed_at) : '—'}</td>
                <td className="p-3 text-slate-300">
                  {p.total != null ? `${p.total} / ${p.max_total}` : p.scoring_status && p.scoring_status !== 'not_requested' ? p.scoring_status : '—'}
                </td>
                <td className="p-3 text-slate-400">{p.flag_count ?? '—'}</td>
                <td className="p-3 text-xs whitespace-nowrap space-x-2 text-right">
                  {p.id && DONE.has(p.status) && (
                    <Link to={`/hackathons/${h}/rounds/${n}/interview/${p.id}`} className="text-neon-cyan hover:text-white">View</Link>
                  )}
                  {state.can_edit && p.id && (p.status === 'invited' || p.status === 'expired') && (
                    <>
                      <button onClick={() => reissue(p)} className="text-slate-300 hover:text-white">New link</button>
                      <button onClick={() => cancel(p)} className="text-slate-400 hover:text-neon-pink">Cancel</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={8} className="p-6 text-center text-slate-400">
                  {people.length === 0 ? 'Nobody is in this round yet.' : 'Nobody matches this filter.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- evaluate and results

const STAGE_INFO: Record<Stage, string> = {
  transcription: 'Speech to text for every answer',
  scoring: 'Marks every rubric line with a reason and quotes (includes transcription when needed)',
  behaviour: 'Delivery measurements per answer, such as speaking pace and pauses',
};
const SKIP_REASON: Record<string, string> = {
  not_completed: 'not finished yet',
  no_answers: 'recorded no answers',
  evaluation_in_progress: 'already being evaluated',
  already_evaluated: 'already evaluated',
  erased: 'data erased',
  media_expired: 'recordings deleted after 90 days',
  not_found: 'not found',
};

function ResultsTab({ h, n, state, assessment, onError }: { h: number; n: number; state: InterviewState; assessment: Assessment; onError: (m: string) => void }) {
  const confirm = useConfirm();
  const [people, setPeople] = useState<Candidate[] | null>(null);
  const [stages, setStages] = useState<Set<Stage>>(new Set(['scoring']));
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [credits, setCredits] = useState<{ test_mode: boolean; balance?: number; prices?: Record<string, number> } | null>(null);
  const [progress, setProgress] = useState<EvaluationProgress | null>(null);
  const [outcome, setOutcome] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const live = useRef<HTMLParagraphElement>(null);

  const load = useCallback(async () => {
    try {
      const [c, p] = await Promise.all([interviewsApi.candidates(h, n, true, state.bank), interviewsApi.evaluation(h, n, state.bank)]);
      setPeople(c.data.candidates);
      setProgress(p.data);
    } catch (err) {
      onError(formatError(err, 'Could not load the results'));
    }
  }, [h, n, onError]);
  useEffect(() => {
    load();
    if (state.can_edit) interviewsApi.credits(h, n).then((r) => setCredits(r.data)).catch(() => setCredits(null));
  }, [load, h, n, state.can_edit]);

  // While an evaluation runs, refresh every 20 s.
  const running = progress && !progress.completed_at;
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(load, 20_000);
    return () => window.clearInterval(t);
  }, [running, load]);

  const finished = (people ?? []).filter((p) => p.id && DONE.has(p.status));
  const scope = selected.size ? finished.filter((p) => selected.has(p.id!)) : finished;
  const price = (s: string) => credits?.prices?.[`eval_${s}`] ?? 1;
  const perPerson = [...stages].reduce((t, s) => t + price(s), 0) + (stages.has('scoring') && !stages.has('transcription') ? price('transcription') : 0);
  const estimate = scope.length * perPerson;

  const start = async () => {
    const list = [...stages] as Stage[];
    const ok = await confirm({
      title: 'Start the evaluation?',
      message: (
        <>
          {list.join(', ')} for {selected.size ? `${scope.length} selected` : `every finished interview (${scope.length})`}.{' '}
          {credits?.test_mode ? 'Test key: no credits are used.' : `Estimate: ${estimate} credits (at most; stages already done are skipped).`}{' '}
          Large batches take hours, not minutes.
        </>
      ),
      confirmLabel: 'Start',
    });
    if (!ok) return;
    setBusy(true);
    setOutcome('');
    try {
      const { data } = await interviewsApi.evaluate(h, n, list, selected.size ? [...selected] : undefined, state.bank);
      const skipped = data.skipped.length ? ` Skipped: ${data.skipped.map((s) => `${s.name} (${SKIP_REASON[s.reason] ?? s.reason})`).join(', ')}.` : '';
      setOutcome(`${data.queued} interview${data.queued === 1 ? '' : 's'} queued, ${data.credits_charged} credit${data.credits_charged === 1 ? '' : 's'} charged.${skipped}`);
      setSelected(new Set());
      await load();
    } catch (err) {
      onError(formatError(err, 'Could not start the evaluation'));
    } finally {
      setBusy(false);
    }
  };

  if (!people) return <div className="py-16"><LoadingScreen message="Loading results..." /></div>;

  const ranked = [...finished].sort((a, b) => (b.total ?? -1) - (a.total ?? -1) || a.name.localeCompare(b.name));
  const done = progress ? (progress.counts.completed ?? 0) + (progress.counts.partial ?? 0) + (progress.counts.failed ?? 0) : 0;

  return (
    <div className="space-y-4">
      {state.can_edit && (
        <section className="glass-panel p-5 space-y-4" aria-labelledby="eval-h">
          <h2 id="eval-h" className="text-white font-semibold">Evaluate</h2>
          <p className="text-xs text-slate-400">
            Nothing is transcribed or marked until you ask. A cheap first pass is Scoring for everyone, then Behaviour only for the people
            your judges look at closely.
          </p>
          <div className="space-y-2">
            {(Object.keys(STAGE_INFO) as Stage[]).map((s) => (
              <label key={s} className="flex items-start gap-2 text-sm text-slate-300">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={stages.has(s)}
                  onChange={(e) => {
                    const next = new Set(stages);
                    if (e.target.checked) next.add(s);
                    else next.delete(s);
                    setStages(next);
                  }}
                />
                <span>
                  <span className="text-white capitalize">{s}</span> <span className="text-xs text-slate-400">· {STAGE_INFO[s]}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
            <span>
              {selected.size ? `${scope.length} selected` : `All ${scope.length} finished interviews`}
              {' · '}
              {credits?.test_mode ? 'test key: free' : `Estimate: up to ${estimate} credits`}
              {credits?.balance != null && !credits.test_mode && ` · balance ${credits.balance}`}
            </span>
            <button
              onClick={start}
              disabled={busy || stages.size === 0 || scope.length === 0 || assessment.status === 'archived'}
              className="px-5 py-2 rounded neon-btn neon-btn-primary text-xs disabled:opacity-50"
            >
              {busy ? 'Starting…' : 'Start evaluation'}
            </button>
          </div>
          {outcome && <p className="text-xs text-neon-cyan">{outcome}</p>}
        </section>
      )}

      {progress && (
        <section className="glass-panel p-5" aria-labelledby="prog-h">
          <h2 id="prog-h" className="text-white font-semibold mb-2">Latest evaluation</h2>
          <p ref={live} className="text-xs text-slate-400 mb-2" role="status" aria-live="polite">
            {progress.stages.join(', ')} · {done} of {progress.total} done
            {progress.counts.failed ? ` · ${progress.counts.failed} failed` : ''}
            {progress.completed_at ? ` · finished ${formatDateTime(progress.completed_at)}` : ' · running (this page refreshes every 20 seconds)'}
          </p>
          <div className="h-2 rounded bg-white/10 overflow-hidden">
            <div className="h-full bg-neon-cyan" style={{ width: `${progress.total ? (100 * done) / progress.total : 0}%` }} />
          </div>
        </section>
      )}

      <section className="glass-panel p-5" aria-labelledby="marks-h">
        <h2 id="marks-h" className="text-white font-semibold">AI-suggested marks</h2>
        <p className="text-xs text-slate-400 mt-1 mb-4">
          Marks are suggestions for reviewers. They are not a decision. Ordered by total; open a person to see why each mark was given.
        </p>
        <div className="overflow-x-auto">
          <table className="m-cards w-full text-left text-sm">
            <thead>
              <tr className="text-[11px] pixel-caps text-slate-400 border-b border-white/10">
                {state.can_edit && <th className="p-3"><span className="sr-only">Select</span></th>}
                <th className="p-3">Person</th>
                <th className="p-3">Team</th>
                <th className="p-3">Set</th>
                <th className="p-3">Marks</th>
                <th className="p-3">Flags</th>
                <th className="p-3">Scoring</th>
                <th className="p-3"></th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((p) => (
                <tr key={p.id} className="border-b border-white/5">
                  {state.can_edit && (
                    <td className="p-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${p.name}`}
                        checked={selected.has(p.id!)}
                        onChange={(e) => {
                          const next = new Set(selected);
                          if (e.target.checked) next.add(p.id!);
                          else next.delete(p.id!);
                          setSelected(next);
                        }}
                      />
                    </td>
                  )}
                  <td className="p-3 text-white">{p.name} <CvButton userId={p.user_id} hasCv={p.has_cv} name={p.name} className="ml-1" /></td>
                  <td className="p-3 text-slate-300">{p.team ?? '—'}</td>
                  <td className="p-3 text-slate-300">{p.set_label}</td>
                  <td className="p-3 text-white">{p.total != null ? `${p.total} / ${p.max_total}` : <span className="text-slate-500">Not scored yet</span>}</td>
                  <td className="p-3 text-slate-400">{p.flag_count ?? '—'}</td>
                  <td className="p-3 text-slate-400 text-xs">{p.scoring_status ?? 'not requested'}</td>
                  <td className="p-3 text-right">
                    <Link to={`/hackathons/${h}/rounds/${n}/interview/${p.id}`} className="text-neon-cyan hover:text-white text-xs">
                      {p.total != null ? 'See why' : 'View'}
                    </Link>
                  </td>
                </tr>
              ))}
              {ranked.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-slate-400">Nobody has finished the interview yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
