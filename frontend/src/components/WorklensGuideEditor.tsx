import { useEffect, useState } from 'react';
import { problemStatementsApi } from '../api/hackathons';
import type { ProblemStatement, Rubric, WorklensGuide, WorklensGuidePart } from '../types';
import { formatError } from '../utils/formatError';
import { DEFAULT_NON_TECH_RUBRIC, DEFAULT_TECH_RUBRIC } from '../utils/rubric';

const KINDS = [
  { key: 'tech', label: 'Tech submissions (GitHub)', defaults: DEFAULT_TECH_RUBRIC },
  { key: 'non_tech', label: 'Non-tech submissions (PDF or PPT)', defaults: DEFAULT_NON_TECH_RUBRIC },
] as const;

const FIELDS = [
  { key: 'full_marks', label: 'Full marks', max: 1500 },
  { key: 'low_marks', label: 'Low marks', max: 1500 },
  { key: 'where', label: 'Where to look', max: 500 },
] as const;

/**
 * Organisers only: make WorkLens mark this statement on its rubric, with notes on what earns
 * marks. Saved on its own, against the rubric that is already saved.
 */
export default function WorklensGuideEditor({
  ps,
  hackathonRubric,
}: {
  ps: ProblemStatement;
  hackathonRubric?: Rubric | null;
}) {
  const [guide, setGuide] = useState<WorklensGuide | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    problemStatementsApi
      .worklensGuide(ps.id)
      .then((r) => live && setGuide(r.data))
      .catch((e) => live && setError(formatError(e, 'Could not load the WorkLens notes')));
    return () => {
      live = false;
    };
  }, [ps.id]);

  if (!guide) return <p className={`text-xs ${error ? 'text-neon-pink' : 'text-slate-400'}`}>{error || 'Loading…'}</p>;

  const setPart = (kind: 'tech' | 'non_tech', part: WorklensGuidePart | null) => {
    setMessage('');
    setGuide({ ...guide, [kind]: part });
  };

  const save = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      // Notes for a category that was since renamed or removed would be refused, so leave them out.
      const body: WorklensGuide = {};
      for (const { key, defaults } of KINDS) {
        const part = guide[key];
        if (!part) continue;
        const names = Object.keys(ps.rubric?.[key] ?? hackathonRubric?.[key] ?? defaults);
        body[key] = {
          categories: Object.fromEntries(Object.entries(part.categories).filter(([name]) => names.includes(name))),
          rules: part.rules.map((r) => r.trim()).filter(Boolean),
        };
      }
      const r = await problemStatementsApi.saveWorklensGuide(ps.id, body);
      setGuide(r.data);
      setMessage('Saved.');
    } catch (e) {
      setError(formatError(e, 'Could not save the WorkLens notes'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {KINDS.map(({ key, label, defaults }) => {
        const part = guide[key];
        const rubric = ps.rubric?.[key] ?? hackathonRubric?.[key] ?? defaults;
        return (
          <div key={key} className="p-4 rounded-lg bg-black/20 border border-white/10">
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(part)}
                onChange={(e) => setPart(key, e.target.checked ? { categories: {}, rules: [] } : null)}
                className="accent-[#05d9e8]"
              />
              WorkLens marks on this rubric: {label}
            </label>
            {part && (
              <div className="mt-4 space-y-4">
                {Object.entries(rubric).map(([name, points]) => (
                  <fieldset key={name} className="space-y-2">
                    <legend className="text-xs text-white">
                      {name} <span className="font-mono text-slate-400">{points}</span>
                    </legend>
                    {FIELDS.map((f) => (
                      <label key={f.key} className="block text-[11px] text-slate-400">
                        {f.label}
                        <textarea
                          rows={f.key === 'where' ? 1 : 2}
                          maxLength={f.max}
                          value={part.categories[name]?.[f.key] ?? ''}
                          onChange={(e) =>
                            setPart(key, {
                              ...part,
                              categories: { ...part.categories, [name]: { ...part.categories[name], [f.key]: e.target.value } },
                            })
                          }
                          className="mt-1 w-full rounded px-3 py-2 text-xs neon-input"
                        />
                      </label>
                    ))}
                  </fieldset>
                ))}
                <label className="block text-[11px] text-slate-400">
                  Limits, one per line (for example: no way to appeal limits “Safety” to 40)
                  <textarea
                    rows={3}
                    value={part.rules.join('\n')}
                    onChange={(e) => setPart(key, { ...part, rules: e.target.value.split('\n') })}
                    className="mt-1 w-full rounded px-3 py-2 text-xs neon-input"
                  />
                </label>
              </div>
            )}
          </div>
        );
      })}
      <div className="flex items-center gap-3">
        <button type="button" onClick={save} disabled={busy} className="px-4 py-2 rounded neon-btn neon-btn-ghost text-xs disabled:opacity-50">
          {busy ? 'Saving...' : 'Save WorkLens notes'}
        </button>
        {message && <span className="text-xs text-emerald-300">{message}</span>}
        {error && <span className="text-xs text-neon-pink">{error}</span>}
      </div>
    </div>
  );
}
