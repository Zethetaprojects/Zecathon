import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { JudgeTeam as Data, judgesApi } from '../../api/judges';
import { formatError } from '../../utils/formatError';
import LoadingScreen from '../../components/LoadingScreen';
import { JudgeFrame, JudgeHead } from './frame';

/** What a team looks like on judging day, for "See how judging day will look". Nothing is saved. */
const SAMPLE: Data = {
  hackathon: { id: 0, name: 'Zeckathon' },
  track: { id: 0, name: 'Sample track' },
  team: { id: 0, name: 'Team Ledgerline', members: [
    { name: 'Aarav S.', college: 'Sample Institute of Technology', leader: true },
    { name: 'Meera K.', college: 'Sample Institute of Technology', leader: false },
    { name: 'Kabir D.', college: 'Sample College of Commerce', leader: false },
  ] },
  submission: { id: 0, type: 'tech', submission_url: 'https://github.com/example/ledgerline', github_url: 'https://github.com/example/ledgerline', ppt_url: null, round_number: 2 },
  report: {
    ai_score: 742, verdict: 'EXCELLENT',
    categories: [
      { name: 'Problem understanding', score: 82, max: 100 },
      { name: 'Working system', score: 190, max: 250 },
      { name: 'Proof that it works', score: 150, max: 200 },
      { name: 'Code quality and structure', score: 70, max: 100 },
      { name: 'Data problems and judgement', score: 90, max: 125 },
      { name: 'Response to the surprise change', score: 60, max: 75 },
      { name: 'README, re-run and AI log', score: 55, max: 75 },
    ],
    strengths: ['One command runs the whole system', 'Mistakes are shown, not hidden'],
    improvements: ['Little testing on cases kept aside', 'The change note is short'],
    flags: ['Check the results table against a re-run'],
    questions: ['Pick any decision. Why did the system make it?', 'Which cases does your system refuse to decide?', 'What would break first with ten times the data?'],
    summary: 'A connected, working system with honest limits. The proof of accuracy is thin.',
  },
  rubric: { criteria: [], total: 1000, custom: false },
  mine: null,
};

/** One finalist team: their submission and AI report, and the judge's marks by the track rubric. */
export default function JudgeTeam({ preview = false }: { preview?: boolean }) {
  const { id, teamId } = useParams();
  const [params] = useSearchParams();
  const hackathonId = Number(id);
  const [data, setData] = useState<Data | null>(null);
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');

  useEffect(() => {
    const fill = (d: Data) => {
      setData(d);
      setMarks(Object.fromEntries(d.rubric.criteria.map((c) => [c.name, d.mine?.marks?.[c.name] != null ? String(d.mine.marks[c.name]) : ''])));
      setComment(d.mine?.comment || '');
    };
    if (preview) {
      judgesApi.rubric().then((r) => fill({ ...SAMPLE, track: { id: 0, name: r.data.track?.name || 'Sample track' }, rubric: r.data.rubric }))
        .catch(() => fill(SAMPLE));
      return;
    }
    judgesApi.team(hackathonId, Number(teamId)).then((r) => fill(r.data)).catch((err) => setError(formatError(err, 'Could not open this team')));
  }, [preview, hackathonId, teamId]);

  const total = useMemo(() => Object.values(marks).reduce((sum, v) => sum + (Number(v) || 0), 0), [marks]);
  const back = preview ? '/dashboard' : `/judge/hackathons/${hackathonId}${params.get('track') ? `?track=${params.get('track')}` : ''}`;

  if (!data) {
    return error
      ? <JudgeFrame><Link className="jd-back" to={back}>← Your teams</Link><p className="jd-msg bad">{error}</p></JudgeFrame>
      : <LoadingScreen message="Opening the team…" />;
  }

  const criteria = data.rubric.criteria;
  const complete = criteria.every((c) => marks[c.name] !== '' && Number.isInteger(Number(marks[c.name])) && Number(marks[c.name]) >= 0 && Number(marks[c.name]) <= c.max);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!complete) {
      setError('Give every part a whole number within its points.');
      return;
    }
    if (preview) {
      setSaved(`This is a preview, so nothing was saved. On judging day this team would get ${total} / 1000.`);
      return;
    }
    setBusy(true);
    try {
      const r = await judgesApi.score(hackathonId, data.team.id, Object.fromEntries(criteria.map((c) => [c.name, Number(marks[c.name])])), comment.trim());
      setData({ ...data, mine: r.data });
      setSaved(`Saved: ${r.data.score} / 1000. You can change it later.`);
    } catch (err) {
      setError(formatError(err, 'Could not save your score'));
    } finally {
      setBusy(false);
    }
  };

  const s = data.submission;
  const rep = data.report;
  const links = s ? [
    s.github_url && { href: s.github_url, label: 'GitHub' },
    s.ppt_url && { href: s.ppt_url, label: 'Deck' },
    s.submission_url && s.submission_url !== s.github_url && { href: s.submission_url, label: 'Submission' },
  ].filter(Boolean) as { href: string; label: string }[] : [];

  return (
    <JudgeFrame>
      <Link className="jd-back" to={back}>{preview ? '← Dashboard' : '← Your teams'}</Link>
      {preview && <p className="jd-pv">Preview with a sample team: this is how each of your finalists will look on judging day.</p>}
      <JudgeHead kicker={`${data.hackathon.name}${data.track ? ` · ${data.track.name}` : ''}`} title={data.team.name}
        sub={data.team.members.map((m) => `${m.name}${m.leader ? ' (leader)' : ''}`).join(', ')} />

      <div className="jd-team">
        <div>
          <section className="jd-card jd-sec">
            <h2>Submission</h2>
            {s ? (
              <div className="jd-chips">
                {links.map((l) => <a key={l.label} href={l.href} target="_blank" rel="noreferrer">{l.label} ↗</a>)}
                <span>Round {s.round_number}</span>
              </div>
            ) : <p className="jd-empty" style={{ marginTop: 10 }}>This team has not submitted anything.</p>}
            {data.team.members.some((m) => m.college) && (
              <p className="jd-note">{[...new Set(data.team.members.map((m) => m.college).filter(Boolean))].join(' · ')}</p>
            )}
          </section>

          <section className="jd-card jd-sec">
            <h2>AI report</h2>
            {rep ? (
              <>
                <div className="jd-ai"><b>{rep.ai_score}</b><span>/ 1000{rep.verdict ? ` · ${rep.verdict.toLowerCase()}` : ''}</span></div>
                {rep.summary && <p className="jd-empty" style={{ fontSize: 15.5 }}>{rep.summary}</p>}
                {rep.categories.length > 0 && (
                  <ul className="jd-cats">
                    {rep.categories.map((c) => (
                      <li key={c.name}>
                        <div><b style={{ fontWeight: 500 }}>{c.name}</b><span>{c.score} / {c.max}</span></div>
                        <div className="jd-bar" style={{ marginTop: 6 }}><i style={{ width: `${c.max ? Math.min(100, (100 * c.score) / c.max) : 0}%` }}></i></div>
                      </li>
                    ))}
                  </ul>
                )}
                {rep.questions.length > 0 && (<><p className="jd-h3">Suggested questions</p><ol className="jd-ul jd-q">{rep.questions.map((q) => <li key={q}>{q}</li>)}</ol></>)}
                {rep.strengths.length > 0 && (<><p className="jd-h3">Strengths</p><ul className="jd-ul">{rep.strengths.map((q) => <li key={q}>{q}</li>)}</ul></>)}
                {rep.improvements.length > 0 && (<><p className="jd-h3">To improve</p><ul className="jd-ul">{rep.improvements.map((q) => <li key={q}>{q}</li>)}</ul></>)}
                {rep.flags.length > 0 && (<><p className="jd-h3">Worth checking</p><ul className="jd-ul">{rep.flags.map((q) => <li key={q}>{q}</li>)}</ul></>)}
              </>
            ) : <p className="jd-empty" style={{ marginTop: 10 }}>The AI report is not ready for this team.</p>}
          </section>
        </div>

        <form className="jd-card jd-side" onSubmit={save}>
          <h2>Your score</h2>
          <p className="jd-note" style={{ marginTop: 6 }}>Using the {data.track?.name || data.hackathon.name} rubric. Pick a band or type the points.</p>
          {criteria.map((c) => {
            const value = marks[c.name] ?? '';
            const n = Number(value);
            return (
              <div key={c.name} className="jd-crit">
                <label>
                  <span><b>{c.name}</b> <small>/ {c.max}</small></span>
                  <input className="jd-in" inputMode="numeric" value={value} aria-label={`${c.name}, out of ${c.max}`}
                    onChange={(e) => setMarks({ ...marks, [c.name]: e.target.value.replace(/[^0-9]/g, '').slice(0, 4) })} />
                </label>
                {c.description && <p>{c.description}</p>}
                {c.bands && c.bands.length > 0 && (
                  <ul className="jd-bands">
                    {c.bands.map((b) => {
                      const on = value !== '' && n >= b.from && n <= b.to;
                      return (
                        <li key={`${b.from}-${b.to}`}>
                          <button type="button" className={on ? 'on' : ''} title="Use the middle of this band"
                            onClick={() => setMarks({ ...marks, [c.name]: String(Math.round((b.from + b.to) / 2)) })}>
                            <b>{b.from === b.to ? b.from : `${b.from}–${b.to}`}</b>{b.text}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
          <div className="jd-total"><span>Total</span><b>{total}<small> / {data.rubric.total}</small></b></div>
          <textarea className="jd-ta" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="A short note for the organisers (optional)" maxLength={2000} />
          {error && <p className="jd-msg bad" style={{ margin: '12px 0 0' }}>{error}</p>}
          {saved && <p className="jd-msg" style={{ margin: '12px 0 0' }}>{saved}</p>}
          <button type="submit" className="jd-btn p" style={{ width: '100%', marginTop: 14 }} disabled={busy || (!s && !preview)}>
            {busy ? 'Saving…' : data.mine ? 'Update score' : 'Save score'}
          </button>
          {!s && !preview && <p className="jd-note">A team without a submission can't be scored.</p>}
        </form>
      </div>
    </JudgeFrame>
  );
}
