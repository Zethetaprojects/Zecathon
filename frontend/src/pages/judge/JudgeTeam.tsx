import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { JudgeTeam as Data, judgesApi } from '../../api/judges';
import { formatError } from '../../utils/formatError';
import LoadingScreen from '../../components/LoadingScreen';
import { JudgeFrame } from './frame';

/** What a team looks like on judging day, for "See how judging day will look". Nothing is saved. */
const SAMPLE: Data = {
  hackathon: { id: 0, name: 'Zeckathon' },
  track: { id: 0, name: 'Sample track' },
  team: { id: 0, name: 'Team Ledgerline', members: [
    { user_id: 1, name: 'Aarav S.', college: 'Sample Institute of Technology', leader: true, course: 'B.Tech CSE', grad_year: 2027, city: 'Pune' },
    { user_id: 2, name: 'Meera K.', college: 'Sample Institute of Technology', leader: false, course: 'B.Tech ECE', grad_year: 2027, city: 'Pune' },
    { user_id: 3, name: 'Kabir D.', college: 'Sample College of Commerce', leader: false, course: 'B.Com', grad_year: 2026, city: 'Mumbai' },
  ] },
  submission: { id: 0, type: 'tech', submission_url: 'https://github.com/example/ledgerline', github_url: 'https://github.com/example/ledgerline', ppt_url: null, round_number: 2 },
  problem_statement: { id: 0, title: 'Invoice discounting for small suppliers', description: 'Build a system that decides which supplier invoices a bank should discount early, and explains each decision.' },
  work: [{ id: 0, round_number: 2, type: 'tech', title: 'Invoice discounting for small suppliers', ai_score: 742, submitted_at: null, judged: true }],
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
  games: [{ number: 1, name: 'Round 1', score: 76, members: [
    { user_id: 1, score: 81, played: true, games: [{ name: 'Market Maker', percent: 81 }] },
    { user_id: 2, score: 74, played: true, games: [{ name: 'Market Maker', percent: 74 }] },
    { user_id: 3, score: 72, played: true, games: [{ name: 'Market Maker', percent: 72 }] },
  ] }],
  interviews: [
    { user_id: 1, round_number: 4, title: 'AI interview', status: 'completed', scoring_status: 'scored', total: 41, max_total: 50, flags: 0, completed_at: null },
    { user_id: 2, round_number: 4, title: 'AI interview', status: 'completed', scoring_status: 'scored', total: 36, max_total: 50, flags: 1, completed_at: null },
  ],
  rubric: { criteria: [], total: 1000, custom: false },
  mine: null,
};

const initials = (name: string) => name.replace(/^team\s+/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'T';
const pct = (score: number | null | undefined) => (score == null ? null : `${(score / 10).toFixed(1).replace(/\.0$/, '')}%`);
const isFile = (url?: string | null) => !!url && url.startsWith('/uploads/');
const isPdf = (url?: string | null) => !!url && /\.pdf($|\?)/i.test(url);
const fileName = (url: string) => decodeURIComponent(url.split('/').pop() || 'file');
const repoOf = (url?: string | null) => {
  const m = url?.match(/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#?]|$)/i);
  return m ? { owner: m[1], repo: m[2], url: `https://github.com/${m[1]}/${m[2]}` } : null;
};

type Tab = 'statement' | 'submission' | 'questions';
type ReportTab = 'evaluation' | 'interview' | 'games';

/** The team's own work: an uploaded PDF inline, a file to download, or a GitHub repo with its README. */
function SubmissionPane({ s }: { s: NonNullable<Data['submission']> }) {
  const repo = repoOf(s.github_url) || repoOf(s.submission_url);
  const [readme, setReadme] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!repo) return;
    let live = true;
    fetch(`https://api.github.com/repos/${repo.owner}/${repo.repo}/readme`, { headers: { Accept: 'application/vnd.github.raw+json' } })
      .then((r) => (r.ok ? r.text() : null)).then((t) => live && setReadme(t)).catch(() => live && setReadme(null));
    return () => { live = false; };
  }, [repo?.url]); // eslint-disable-line react-hooks/exhaustive-deps

  const files = [s.submission_url, s.ppt_url].filter((u, i, all) => isFile(u) && all.indexOf(u) === i) as string[];
  const pdf = files.find(isPdf);
  return (
    <div className="jt-pane-body">
      {pdf && <iframe className="jt-doc" src={pdf} title="Submission" />}
      {files.filter((f) => f !== pdf).map((f) => (
        <div key={f} className="jt-file">
          <span>{fileName(f)}</span>
          <a className="jd-btn s" href={f} target="_blank" rel="noreferrer" download>Download</a>
        </div>
      ))}
      {repo && (
        <div className="jt-repo">
          <div className="jt-file">
            <span><b>GitHub</b> {repo.owner}/{repo.repo}</span>
            <a className="jd-btn s" href={repo.url} target="_blank" rel="noreferrer">Open repo ↗</a>
          </div>
          {readme === undefined && <p className="jd-note">Loading the README…</p>}
          {readme === null && <p className="jd-note">The README could not be loaded here. Open the repo to read it.</p>}
          {readme && <><p className="jt-label">README</p><pre className="jt-readme">{readme.slice(0, 30000)}</pre></>}
        </div>
      )}
      {!pdf && !repo && !files.length && s.submission_url && (
        <div className="jt-file"><span>{s.submission_url}</span><a className="jd-btn s" href={s.submission_url} target="_blank" rel="noreferrer">Open ↗</a></div>
      )}
    </div>
  );
}

/** The AI report as data, where there is no PDF (the preview, or a report still being made). */
function ReportData({ rep }: { rep: NonNullable<Data['report']> }) {
  return (
    <div className="jt-pane-body jt-pad">
      <div className="jd-ai"><b>{rep.ai_score}</b><span>/ 1000{rep.verdict ? ` · ${rep.verdict.toLowerCase()}` : ''}</span></div>
      {rep.summary && <p className="jd-empty" style={{ fontSize: 15 }}>{rep.summary}</p>}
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
    </div>
  );
}

/** The bar above a PDF: what it is, and Open / Download. */
function DocBar({ label, href, file }: { label: string; href: string; file: string }) {
  return (
    <div className="jt-docbar">
      <span>{label}</span>
      <div>
        <a className="jt-docbtn" href={href} target="_blank" rel="noreferrer">Open ↗</a>
        <a className="jt-docbtn" href={href} download={file}>Download</a>
      </div>
    </div>
  );
}

const nameOf = (data: Data, userId: number) => data.team.members.find((m) => m.user_id === userId)?.name || 'A member';

/** Each member's AI interview: status and marks. */
function InterviewReport({ data }: { data: Data }) {
  const rows = data.interviews || [];
  if (!rows.length) return <p className="jd-empty jt-pad">No AI interview for this team yet.</p>;
  return (
    <div className="jt-pane-body jt-pad">
      <table className="jt-table">
        <thead><tr><th scope="col">Member</th><th scope="col">Round</th><th scope="col">Status</th><th scope="col">Marks</th><th scope="col">Flags</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <th scope="row">{nameOf(data, r.user_id)}</th>
              <td>{r.round_number}</td>
              <td>{r.status === 'completed' ? (r.scoring_status && r.scoring_status !== 'scored' ? 'Being marked' : 'Done') : r.status.replace(/_/g, ' ')}</td>
              <td>{r.total != null && r.max_total ? <b>{r.total} / {r.max_total}</b> : '–'}</td>
              <td>{r.flags ?? '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The team's game rounds: team score and each member's percent per game. */
function GamesReport({ data }: { data: Data }) {
  const rounds = data.games || [];
  if (!rounds.length) return <p className="jd-empty jt-pad">This contest has no game rounds.</p>;
  return (
    <div className="jt-pane-body jt-pad">
      {rounds.map((g) => {
        const gameNames = [...new Set(g.members.flatMap((m) => m.games.map((x) => x.name)))];
        return (
          <div key={g.number} className="jt-round">
            <div className="jt-round-h"><b>{g.name}</b><span>Team score {g.score != null ? <b>{Math.round(g.score)}%</b> : 'not played'}</span></div>
            {g.members.length > 0 ? (
              <table className="jt-table">
                <thead><tr><th scope="col">Member</th>{gameNames.map((n) => <th scope="col" key={n}>{n}</th>)}<th scope="col">Score</th></tr></thead>
                <tbody>
                  {g.members.map((m) => (
                    <tr key={m.user_id}>
                      <th scope="row">{nameOf(data, m.user_id)}</th>
                      {gameNames.map((n) => {
                        const pc = m.games.find((x) => x.name === n)?.percent;
                        return <td key={n}>{pc != null ? `${Math.round(pc)}%` : 'Not played'}</td>;
                      })}
                      <td><b>{m.played ? `${Math.round(m.score)}%` : '–'}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="jd-note">No one in this team played this round.</p>}
          </div>
        );
      })}
    </div>
  );
}

/** One finalist team, laid out like an employer's candidate page: who they are, what they handed in,
 *  their work beside the AI report, and the judge's marks by the track rubric. */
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
  const [tab, setTab] = useState<Tab>('statement');
  const [repTab, setRepTab] = useState<ReportTab>('evaluation');
  const [full, setFull] = useState(false);
  const [pdfs, setPdfs] = useState<{ report?: string | null; statement?: string | null }>({});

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

  // The report and problem statement PDFs need the login, so they come through the API as blobs.
  useEffect(() => {
    if (preview || !data) return;
    const made: string[] = [];
    const load = (which: 'report' | 'statement', want: boolean) => {
      if (!want) { setPdfs((p) => ({ ...p, [which]: null })); return; }
      judgesApi.teamPdf(hackathonId, data.team.id, which)
        .then((r) => { const u = URL.createObjectURL(r.data); made.push(u); setPdfs((p) => ({ ...p, [which]: u })); })
        .catch(() => setPdfs((p) => ({ ...p, [which]: null })));
    };
    load('report', !!data.report);
    load('statement', !!data.problem_statement);
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, [preview, hackathonId, data?.team.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!full) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [full]);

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
  const members = data.team.members;
  const repo = s ? repoOf(s.github_url) || repoOf(s.submission_url) : null;
  const questions = rep?.questions || [];
  const reportName = `${data.team.name.replace(/[^\w-]+/g, '_')}-report.pdf`;

  return (
    <JudgeFrame>
      <Link className="jd-back" to={back}>{preview ? '← Dashboard' : '← Your teams'}</Link>
      {preview && <p className="jd-pv">Preview with a sample team: this is how each of your finalists will look on judging day.</p>}

      {/* Who the team is */}
      <section className="jd-card jt-prof">
        <div className="jt-av">{initials(data.team.name)}</div>
        <div className="jt-who">
          <p className="jt-kick">{data.hackathon.name}{data.track ? ` · ${data.track.name}` : ''}</p>
          <h1>{data.team.name}</h1>
          <ul className="jt-meta">
            <li><i className="i-people" />{members.length} {members.length === 1 ? 'member' : 'members'}</li>
            {s && <li><i className="i-doc" />{s.type === 'tech' ? 'Tech' : 'Non-tech'} submission</li>}
          </ul>
          <div className="jt-links">
            {repo && <a className="jd-link" href={repo.url} target="_blank" rel="noreferrer">Open GitHub ↗</a>}
            {pdfs.report && <a className="jd-link" href={pdfs.report} download={reportName}>Download Zetheta evaluation report</a>}
          </div>
        </div>
        <div className="jt-side">
          <div>
            <p className="jt-label">Zetheta score</p>
            <p className="jt-big">{pct(rep?.ai_score) ?? '—'}</p>
            {rep && <p className="jd-note" style={{ marginTop: 2 }}>{rep.ai_score} / 1000{rep.verdict ? ` · ${rep.verdict.toLowerCase()}` : ''}</p>}
          </div>
          <div>
            <p className="jt-label">Your score</p>
            {data.mine
              ? <p className="jt-pill ok">{data.mine.score} / {data.rubric.total}</p>
              : <p className="jt-pill">Not scored yet</p>}
            <a className="jd-link jt-go" href="#score">{data.mine ? 'Change your score ↓' : 'Score this team ↓'}</a>
          </div>
        </div>
      </section>

      {/* The team */}
      <section className="jd-card jt-sec">
        <p className="jt-label">Team ({members.length})</p>
        {!members.length && <p className="jd-empty" style={{ marginTop: 10 }}>No members are listed for this team.</p>}
        <ul className="jt-members">
          {members.map((m) => (
            <li key={m.name}>
              <span className="jt-av s">{initials(m.name)}</span>
              <div>
                <b>{m.name}</b>
                {m.leader && <em>Team leader</em>}
                {m.college && <small>{m.college}</small>}
                {(m.course || m.grad_year) && <small>{[m.course, m.grad_year].filter(Boolean).join(', ')}</small>}
                {m.city && <small>{m.city}</small>}
                {!m.college && !m.course && !m.city && <small>No profile details</small>}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {data.problem_statement && (
        <section className="jt-ps">
          <p className="jt-label">Problem statement</p>
          <h2>{data.problem_statement.title}</h2>
          {data.problem_statement.description && <p>{data.problem_statement.description}</p>}
          <button type="button" className="jd-link" onClick={() => { setTab('statement'); document.getElementById('work')?.scrollIntoView({ behavior: 'smooth' }); }}>
            Read the full statement ↓
          </button>
        </section>
      )}

      {/* Their work beside the AI report */}
      <section id="work" className={`jd-card jt-work${full ? ' full' : ''}`}>
        <div className="jt-work-h">
          <h2>Work and report</h2>
          <button type="button" className="jd-btn s" onClick={() => setFull(!full)}>{full ? 'Close full screen' : '⤢ Full screen'}</button>
        </div>
        <div className="jt-panes">
          <div className="jt-pane">
            <div className="jt-tabs" role="tablist" aria-label="Reports">
              {([['evaluation', 'Evaluation report'], ['interview', 'Interview report'], ['games', 'Games report']] as [ReportTab, string][]).map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={repTab === k} className={repTab === k ? 'on' : ''} onClick={() => setRepTab(k)}>{label}</button>
              ))}
            </div>
            {repTab === 'evaluation' && (pdfs.report
              ? <><DocBar label="Zetheta evaluation report" href={pdfs.report} file={reportName} /><iframe className="jt-doc" src={pdfs.report} title="Zetheta evaluation report" /></>
              : rep
                ? (preview || pdfs.report === null ? <ReportData rep={rep} /> : <p className="jd-note jt-pad">Loading the report…</p>)
                : <p className="jd-empty jt-pad">The Zetheta evaluation report is not ready for this team.</p>)}
            {repTab === 'interview' && <InterviewReport data={data} />}
            {repTab === 'games' && <GamesReport data={data} />}
          </div>

          <div className="jt-pane">
            <div className="jt-tabs" role="tablist" aria-label="Their work">
              {([['statement', 'Problem statement'], ['submission', 'Submission'], ['questions', `Suggested questions${questions.length ? ` (${questions.length})` : ''}`]] as [Tab, string][]).map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
              ))}
            </div>
            {tab === 'statement' && (
              data.problem_statement ? (
                pdfs.statement
                  ? <><DocBar label="Problem statement" href={pdfs.statement} file="problem-statement.pdf" /><iframe className="jt-doc" src={pdfs.statement} title="Problem statement" /></>
                  : <div className="jt-pane-body jt-pad">
                      <p className="jt-label">{data.problem_statement.title}</p>
                      <p className="jt-text">{data.problem_statement.description || 'No description.'}</p>
                    </div>
              ) : <p className="jd-empty jt-pad">No problem statement for this team.</p>
            )}
            {tab === 'submission' && (s ? <SubmissionPane s={s} /> : <p className="jd-empty jt-pad">This team has not submitted anything.</p>)}
            {tab === 'questions' && (
              <div className="jt-pane-body jt-pad">
                {rep ? (
                  <>
                    {questions.length > 0 && (<><p className="jd-h3" style={{ marginTop: 0 }}>Suggested questions</p><ol className="jd-ul jd-q">{questions.map((q) => <li key={q}>{q}</li>)}</ol></>)}
                    {rep.flags.length > 0 && (<><p className="jd-h3">Worth checking</p><ul className="jd-ul">{rep.flags.map((q) => <li key={q}>{q}</li>)}</ul></>)}
                    {rep.strengths.length > 0 && (<><p className="jd-h3">Strengths</p><ul className="jd-ul">{rep.strengths.map((q) => <li key={q}>{q}</li>)}</ul></>)}
                    {rep.improvements.length > 0 && (<><p className="jd-h3">To improve</p><ul className="jd-ul">{rep.improvements.map((q) => <li key={q}>{q}</li>)}</ul></>)}
                  </>
                ) : <p className="jd-empty">The suggested questions come with the Zetheta evaluation report, which is not ready for this team.</p>}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* The judge's marks */}
      <form id="score" className="jd-card jt-score" onSubmit={save}>
        <div className="jt-work-h">
          <div>
            <h2>Your score</h2>
            <p className="jd-note" style={{ marginTop: 6 }}>Using the {data.track?.name || data.hackathon.name} rubric. Pick a band or type the points.</p>
          </div>
          <div className="jd-total" style={{ margin: 0, padding: 0, border: 0, gap: 12 }}><span>Total</span><b>{total}<small> / {data.rubric.total}</small></b></div>
        </div>
        <div className="jt-crits">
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
        </div>
        <p className="jt-label" style={{ marginTop: 18 }}>Your note</p>
        <textarea className="jd-ta" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="A short note for the organisers (optional)" maxLength={2000} />
        {error && <p className="jd-msg bad" style={{ margin: '12px 0 0' }}>{error}</p>}
        {saved && <p className="jd-msg" style={{ margin: '12px 0 0' }}>{saved}</p>}
        <div className="jt-save">
          {!s && !preview && <p className="jd-note" style={{ margin: 0 }}>A team without a submission can't be scored.</p>}
          <button type="submit" className="jd-btn p" disabled={busy || (!s && !preview)}>
            {busy ? 'Saving…' : data.mine ? 'Update score' : 'Save score'}
          </button>
        </div>
      </form>
    </JudgeFrame>
  );
}
