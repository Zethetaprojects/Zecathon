import { useState } from 'react';
import { submissionsApi } from '../api/teams';
import type { Submission } from '../types';
import { formatError } from '../utils/formatError';

/**
 * ZeTheta WorkLens's official score for a submission, for organisers and judges:
 * the score opens the PDF report; organisers can run or re-run it.
 */
export default function WorklensChip({
  submission,
  canRun,
  onChanged,
}: {
  submission: Submission;
  canRun: boolean;
  onChanged: () => void;
}) {
  const wl = submission.worklens;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const run = async () => {
    setBusy(true);
    setErr('');
    try {
      await submissionsApi.runWorklens(submission.id);
      onChanged();
    } catch (e) {
      setErr(formatError(e, 'Could not start WorkLens'));
    } finally {
      setBusy(false);
    }
  };

  const chip = 'px-3 py-1.5 rounded-lg text-xs border transition';
  const running = wl && (wl.status === 'queued' || wl.status === 'running');
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {wl?.status === 'done' && wl.report_url && (
        <a
          href={wl.report_url}
          target="_blank"
          rel="noreferrer"
          title={`ZeTheta WorkLens report (PDF)${wl.zetheta_error ? ` · ZeTheta copy: ${wl.zetheta_error}` : ''}`}
          className={`${chip} border-emerald-400/40 text-emerald-300 hover:bg-emerald-400/10`}
        >
          WorkLens {Math.round(wl.score ?? 0)}%{wl.verdict ? ` · ${wl.verdict}` : ''} ↗
        </a>
      )}
      {wl?.status === 'done' && !!wl.review_reasons?.length && (
        <span title={wl.review_reasons.join('\n')} className={`${chip} border-amber-400/40 text-amber-300`}>
          Check by hand
        </span>
      )}
      {running && <span className={`${chip} border-white/15 text-slate-400`}>WorkLens scoring…</span>}
      {wl?.status === 'error' && (
        <span title={wl.error ?? ''} className={`${chip} border-neon-pink/40 text-neon-pink`}>
          WorkLens failed
        </span>
      )}
      {canRun && !running && (
        <button
          type="button"
          onClick={run}
          disabled={busy}
          className={`${chip} border-white/15 text-slate-300 hover:text-white disabled:opacity-60`}
          title={wl?.error ?? 'Score this submission with ZeTheta WorkLens (a few minutes)'}
        >
          {busy ? 'Starting…' : wl ? (wl.status === 'error' ? 'Retry WorkLens' : 'Re-run WorkLens') : 'Run WorkLens'}
        </button>
      )}
      {err && <span className="text-[11px] text-neon-pink">{err}</span>}
    </span>
  );
}
