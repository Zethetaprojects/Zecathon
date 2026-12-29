import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { JudgeRubricPage, judgesApi } from '../../api/judges';
import { formatError } from '../../utils/formatError';
import LoadingScreen from '../../components/LoadingScreen';
import { GUIDE_URL, JudgeFrame, JudgeHead } from './frame';

/** The rubric judges score with in their track, and how the teams' files were scored. */
export default function JudgeRubric() {
  const [params, setParams] = useSearchParams();
  const h = params.get('h') ? Number(params.get('h')) : undefined;
  const t = params.get('t') ? Number(params.get('t')) : undefined;
  const [data, setData] = useState<JudgeRubricPage | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    judgesApi.rubric(h, t).then((r) => setData(r.data)).catch((err) => setError(formatError(err, 'Could not load the rubric')));
    judgesApi.tick('rubric', true).catch(() => {});
  }, [h, t]);

  if (!data) return error ? <JudgeFrame><p className="jd-msg bad">{error}</p></JudgeFrame> : <LoadingScreen message="Loading the rubric…" />;

  const name = data.track?.name || data.hackathon?.name || 'Judges';
  return (
    <JudgeFrame>
      <JudgeHead kicker={data.hackathon ? data.hackathon.name : "Judges' panel"} title={`${name} rubric`}
        sub={`Give every team one mark out of ${data.rubric.total}: the points of each part below, added up.`} />
      {data.tracks.length > 1 && (
        <div className="jd-tabs" role="tablist">
          {data.tracks.map((x) => {
            const on = x.hackathon_id === data.hackathon?.id && x.track_id === (data.track?.id ?? null);
            return (
              <button key={`${x.hackathon_id}-${x.track_id}`} type="button" role="tab" aria-selected={on} className={on ? 'on' : ''}
                onClick={() => setParams({ h: String(x.hackathon_id), ...(x.track_id ? { t: String(x.track_id) } : {}) })}>
                {x.track_name || x.hackathon_name}
              </button>
            );
          })}
        </div>
      )}

      {data.rubric.criteria.map((c) => (
        <section key={c.name} className="jd-card jd-sec">
          <div className="jd-sh"><h2>{c.name}</h2><span>up to {c.max}</span></div>
          {c.description && <p className="jd-empty" style={{ fontSize: 16, marginBottom: 12 }}>{c.description}</p>}
          {c.bands && c.bands.length > 0 && (
            <table className="jd-rub">
              <thead><tr><th>Points</th><th>What you saw or heard</th></tr></thead>
              <tbody>
                {c.bands.map((b) => <tr key={`${b.from}-${b.to}`}><td>{b.from === b.to ? b.from : `${b.from} to ${b.to}`}</td><td>{b.text}</td></tr>)}
              </tbody>
            </table>
          )}
        </section>
      ))}

      {data.files && (
        <section className="jd-card jd-sec">
          <div className="jd-sh"><h2>How the teams' files were scored</h2><span>AI report, out of 1000</span></div>
          <p className="jd-empty" style={{ fontSize: 15.5, marginBottom: 10 }}>
            For reference: each team's {data.files.kind === 'tech' ? 'GitHub repository' : 'document or deck'} was scored on these, and you see the result in their AI report.
            Your mark is separate.
          </p>
          <table className="jd-rub">
            <thead><tr><th>What was checked</th><th>Points</th></tr></thead>
            <tbody>{data.files.categories.map((c) => <tr key={c.name}><td>{c.name}</td><td>{c.max}</td></tr>)}</tbody>
          </table>
        </section>
      )}
      <p className="jd-help">
        How the day runs: <a href={GUIDE_URL} target="_blank" rel="noreferrer">Judges Guide</a>
        {data.hackathon && <> · <Link to={`/judge/hackathons/${data.hackathon.id}${data.track ? `?track=${data.track.id}` : ''}`}>Your teams</Link></>}
      </p>
    </JudgeFrame>
  );
}
