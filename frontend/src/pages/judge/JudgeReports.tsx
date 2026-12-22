import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { JudgeReport, ReportContest, ReportDetail, judgesApi, saveBlob } from '../../api/judges';
import { judgeApi } from '../../api/rounds';
import { reportsApi } from '../../api/reports';
import { formatError } from '../../utils/formatError';
import { monthYear, range } from '../../utils/judgeDates';
import LoadingScreen from '../../components/LoadingScreen';
import Icon from '../../components/Icon';
import { JudgeMain } from './JudgeDashboard';

const BAR_COLORS = ['#cdb4f7', '#9be8cc', '#a8dcf5', '#f3df95', '#f7c09a', '#cdb4f7', '#9be8cc', '#a8dcf5'];
const PLACE = ['', '1st', '2nd', '3rd'];
const PAGE = 12;

function Place({ rank }: { rank: number | null }) {
  if (!rank || rank > 3) return <span className="jx-dim">—</span>;
  return <span className={`jx-p${rank}`}>{PLACE[rank]}</span>;
}

function Detail({ hid, sid, onSaved }: { hid: number; sid: number; onSaved: () => void }) {
  const [d, setD] = useState<ReportDetail | null>(null);
  const [mark, setMark] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setD(null);
    setMsg(null);
    judgesApi.reportDetail(hid, sid).then(({ data }) => {
      setD(data);
      setMark(data.my_mark != null ? String(data.my_mark) : '');
      setNote(data.my_comment || '');
    }).catch((err) => setMsg({ ok: false, text: formatError(err, 'Could not load the report') }));
  }, [hid, sid]);

  if (!d) return <section className="jx-card jx-det">{msg ? <p className="jx-msg bad">{msg.text}</p> : <p className="jx-empty">Loading…</p>}</section>;

  const save = async () => {
    const value = Number(mark);
    if (!/^\d+$/.test(mark) || value > 1000) {
      setMsg({ ok: false, text: 'Enter a whole number from 0 to 1000.' });
      return;
    }
    setBusy(true);
    try {
      await judgeApi.set(sid, value, note.trim());
      setMsg({ ok: true, text: 'Mark saved.' });
      onSaved();
    } catch (err) {
      setMsg({ ok: false, text: formatError(err, 'Could not save the mark') });
    } finally {
      setBusy(false);
    }
  };

  const pdf = async () => {
    try {
      const { data } = await reportsApi.downloadPdf(sid);
      saveBlob(data as Blob, `${d.team_name}-report.pdf`);
    } catch (err) {
      setMsg({ ok: false, text: formatError(err, 'Could not download the PDF') });
    }
  };

  const link = d.github_url || d.submission_url;
  return (
    <section className="jx-card jx-det">
      <p className="jx-k">WorkLens report{d.rank && d.rank <= 3 ? ` · ${d.rank === 1 ? 'Winner' : PLACE[d.rank]}` : ''}{d.track_name ? ` · ${d.track_name}` : ''}</p>
      <h3 className="jx-dt">{d.team_name}</h3>
      <div className="jx-sc">
        <div><b>{d.ai_score ?? '—'}</b><small>WorkLens / 1000</small></div>
        <div><b>{d.my_mark ?? '—'}</b><small>Your mark / 1000</small></div>
      </div>
      {d.categories.length > 0 && (
        <ul className="jx-bars">
          {d.categories.map((c, i) => (
            <li key={c.name}>
              <span>{c.name}</span>
              <i><em style={{ width: `${c.percent ?? 0}%`, background: BAR_COLORS[i % BAR_COLORS.length] }}></em></i>
              <b>{c.percent ?? c.score}</b>
            </li>
          ))}
        </ul>
      )}
      {d.summary && <p className="jx-m">{d.summary}</p>}
      <h4>Strengths</h4>
      <ul className="jx-ul">{d.strengths.length ? d.strengths.map((s) => <li key={s}>{s}</li>) : <li className="jx-dim">None listed</li>}</ul>
      <h4>Red flags</h4>
      <ul className="jx-ul">{d.flags.length ? d.flags.map((s) => <li key={s}>{s}</li>) : <li className="jx-dim">None found</li>}</ul>
      <h4>Questions to ask</h4>
      <ul className="jx-ul">{d.questions.length ? d.questions.map((s) => <li key={s}>{s}</li>) : <li className="jx-dim">None suggested</li>}</ul>
      <h4>Your mark and notes</h4>
      {msg && <p className={`jx-msg ${msg.ok ? 'ok' : 'bad'}`}>{msg.text}</p>}
      <div className="jx-mark">
        <input value={mark} inputMode="numeric" placeholder="0–1000" aria-label="Your mark out of 1000"
          onChange={(e) => setMark(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        <span className="jx-fine" style={{ margin: 0 }}>out of 1000</span>
        <textarea value={note} maxLength={2000} placeholder="Notes for you and the other judges" onChange={(e) => setNote(e.target.value)} />
        <button type="button" className="db-btn y" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save mark'}</button>
      </div>
      <div className="jx-acts">
        {d.ai_score != null && <button type="button" className="db-btn g" onClick={pdf}><Icon name="download" />Download PDF</button>}
        {link && <a className="jx-a" href={link} target="_blank" rel="noreferrer">View submission</a>}
        {d.ppt_url && <a className="jx-a" href={d.ppt_url} target="_blank" rel="noreferrer">Deck</a>}
      </div>
    </section>
  );
}

export default function JudgeReports() {
  const [params, setParams] = useSearchParams();
  const [contests, setContests] = useState<ReportContest[] | null>(null);
  const [report, setReport] = useState<JudgeReport | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState('');
  const current = Number(params.get('contest')) || contests?.[0]?.id || null;

  useEffect(() => {
    judgesApi.reportContests().then((r) => setContests(r.data)).catch((err) => setError(formatError(err, 'Could not load your contests')));
  }, []);

  const loadReport = (id: number, keep = false) =>
    judgesApi.report(id).then(({ data }) => {
      setReport(data);
      if (!keep) setSelected(data.submissions[0]?.submission_id ?? null);
    }).catch((err) => setError(formatError(err, 'Could not load the report')));

  useEffect(() => {
    if (!current) return;
    setReport(null);
    setShowAll(false);
    loadReport(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  if (!contests) return error ? <JudgeMain title="Reports" sub=""><p className="jx-msg bad">{error}</p></JudgeMain> : <LoadingScreen message="Loading reports…" />;

  const download = async (kind: 'csv' | 'pdf') => {
    if (!report) return;
    try {
      const name = report.hackathon.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
      if (kind === 'csv') saveBlob((await judgesApi.exportScores(report.hackathon.id)).data, `${name}-my-scores.csv`);
      else saveBlob((await judgesApi.certificate(report.hackathon.id)).data, `${name}-judge-certificate.pdf`);
    } catch (err) {
      setError(formatError(err, kind === 'csv' ? 'Could not export your scores' : 'The certificate is ready once the contest ends'));
    }
  };

  const subs = report?.submissions ?? [];
  const shown = showAll ? subs : subs.slice(0, PAGE);
  const ended = report?.hackathon.end_date ? new Date(report.hackathon.end_date) < new Date() : false;
  return (
    <JudgeMain title="Reports" sub="WorkLens reports, your scores and results for the contests you judge.">
      {error && <p className="jx-msg bad">{error}</p>}
      {!contests.length ? (
        <section className="jx-card jx-lock">
          <Icon name="lock" />
          <div>
            <h3>No reports yet</h3>
            <p>Reports appear here for the contests you are confirmed to judge, once teams submit.</p>
            <Link className="jx-a" to="/hackathons">Find a contest to judge</Link>
          </div>
        </section>
      ) : (
        <div className="jx-wrap">
          <div className="jx-bar">
            <div className="jx-seg jx-seg2" role="tablist">
              {contests.map((c) => (
                <label key={c.id} className={c.id === current ? 'on' : ''} role="tab" aria-selected={c.id === current} tabIndex={0}
                  onClick={() => setParams({ contest: String(c.id) })} onKeyDown={(e) => e.key === 'Enter' && setParams({ contest: String(c.id) })}>
                  {c.name}{c.tracks.length ? ` · ${c.tracks.join(', ')}` : ''} <small>{monthYear(c.start_date)}</small>
                </label>
              ))}
            </div>
          </div>
          {!report ? <p className="jx-empty">Loading…</p> : !subs.length ? (
            <section className="jx-card jx-lock">
              <Icon name="lock" />
              <div>
                <h3>Reports unlock once submissions close</h3>
                <p>Each report has a WorkLens score, strengths, red flags and questions to ask.</p>
                <Link className="jx-a" to="/dashboard">Session details</Link>
              </div>
            </section>
          ) : (
            <div className="jx-pane show">
              <section className="jx-card jx-sum">
                <div>
                  <h2>{report.hackathon.name}</h2>
                  <p className="jx-m">
                    {[report.hackathon.partner_name, range(report.hackathon.start_date, report.hackathon.end_date),
                      `${subs.length} submission${subs.length === 1 ? '' : 's'}, ${report.scored_by_me === subs.length ? 'all' : report.scored_by_me} scored by you`,
                      report.tracks.length ? report.tracks.join(', ') : null].filter(Boolean).join(' · ')}
                  </p>
                  {report.winners.length > 0 && (
                    <p className="jx-win">
                      <span>Winners</span>
                      {report.winners.map((w) => (
                        <span key={`${w.track_name}-${w.rank}`} style={{ display: 'contents' }}>
                          <b className={`jx-p${w.rank}`}>{PLACE[w.rank]}</b> {w.team_name}{report.tracks.length !== 1 && w.track_name ? ` (${w.track_name})` : ''}{' '}
                        </span>
                      ))}
                    </p>
                  )}
                </div>
                <div className="jx-acts">
                  <button type="button" className="jx-a" onClick={() => download('csv')}><Icon name="download" />Export scores</button>
                  {ended && <button type="button" className="jx-a" onClick={() => download('pdf')}><Icon name="award" />Certificate</button>}
                </div>
              </section>
              <div className="jx-rg">
                <section className="jx-card">
                  <div className="jx-sh"><h3>Submissions</h3><span>Sorted by WorkLens score</span></div>
                  <ul className="jx-tbl">
                    <li className="jx-th"><span>Team</span><span>WorkLens</span><span>Your mark</span><span>Result</span></li>
                    {shown.map((s) => (
                      <li key={s.submission_id} className={`jx-tr${s.submission_id === selected ? ' sel' : ''}`} tabIndex={0}
                        onClick={() => setSelected(s.submission_id)} onKeyDown={(e) => e.key === 'Enter' && setSelected(s.submission_id)}>
                        <div>
                          <b>{s.team_name}</b>
                          {s.flags[0] && <small className="jx-fl"><Icon name="flag" />{s.flags[0]}</small>}
                        </div>
                        <span className="jx-wl">{s.ai_score != null ? <><em style={{ ['--w' as string]: `${s.ai_score / 10}%` }}></em>{s.ai_score}</> : <span className="jx-dim">Not scored</span>}</span>
                        <span className="jx-me">{s.my_mark ?? '—'}</span>
                        <span className="jx-res"><Place rank={s.rank} /></span>
                      </li>
                    ))}
                  </ul>
                  {subs.length > PAGE && !showAll && (
                    <p className="jx-fine c">Showing {PAGE} of {subs.length} · <button type="button" className="jx-a" onClick={() => setShowAll(true)}>Show all</button></p>
                  )}
                </section>
                {selected && <Detail hid={report.hackathon.id} sid={selected} onSaved={() => loadReport(report.hackathon.id, true)} />}
              </div>
            </div>
          )}
        </div>
      )}
    </JudgeMain>
  );
}
