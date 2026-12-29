import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { JudgeTeams as Data, judgesApi } from '../../api/judges';
import { formatError } from '../../utils/formatError';
import LoadingScreen from '../../components/LoadingScreen';
import { JudgeFrame, JudgeHead, clock, dayMonth, longDay, plural } from './frame';

/** One contest: the judge's finalist teams in a track, and how many they have scored. */
export default function JudgeTeams() {
  const { id } = useParams();
  const hackathonId = Number(id);
  const [params, setParams] = useSearchParams();
  const trackId = params.get('track') ? Number(params.get('track')) : null;
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setData(null);
    judgesApi.teams(hackathonId, trackId).then((r) => setData(r.data)).catch((err) => setError(formatError(err, 'Could not load your teams')));
  }, [hackathonId, trackId]);

  if (!data) return error ? <JudgeFrame><Link className="jd-back" to="/hackathons">← Hackathons</Link><p className="jd-msg bad">{error}</p></JudgeFrame> : <LoadingScreen message="Loading your teams…" />;

  const name = data.track?.name || data.hackathon.name;
  const scored = data.teams.filter((t) => t.my_score != null).length;
  const when = data.judging_at ? `Judging ${longDay(data.judging_at)}, ${clock(data.judging_at)} onwards` : 'Judging date to be confirmed';
  const tq = data.track ? `?track=${data.track.id}` : '';

  return (
    <JudgeFrame>
      <Link className="jd-back" to="/hackathons">← Hackathons</Link>
      <JudgeHead kicker={data.hackathon.name} title={name}
        sub={<>{when}{data.meet_url && <> · <a className="jd-link" href={data.meet_url} target="_blank" rel="noreferrer">Join on Google Meet</a></>}</>} />
      {data.tracks.length > 1 && (
        <div className="jd-tabs" role="tablist">
          {data.tracks.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={t.id === data.track?.id} className={t.id === data.track?.id ? 'on' : ''}
              onClick={() => setParams({ track: String(t.id) })}>{t.name}</button>
          ))}
        </div>
      )}

      {!data.reports_open ? (
        <section className="jd-strip">
          <div>
            <h2>{data.count ? `Your ${plural(data.count, 'finalist team')}` : 'Your finalist teams'}</h2>
            <p>Their reports, submissions and suggested questions open on {data.reports_from ? dayMonth(data.reports_from) : 'judging day'}. The top {data.winners} win.</p>
          </div>
          <Link className="jd-link" to="/judge/preview">See how judging day will look</Link>
        </section>
      ) : (
        <section className="jd-card">
          <div className="jd-sh">
            <h2>{plural(data.teams.length, 'finalist team')}</h2>
            <span>{scored} of {data.teams.length} scored</span>
          </div>
          <div className="jd-bar" aria-hidden="true"><i style={{ width: `${data.teams.length ? (100 * scored) / data.teams.length : 0}%` }}></i></div>
          {data.teams.length ? (
            <ul className="jd-rows" style={{ marginTop: 10 }}>
              {data.teams.map((t) => (
                <li key={t.team_id}>
                  <div className="t">
                    <b>{t.name}</b>
                    <small>{plural(t.members, 'member')}{t.ai_score != null ? ` · AI report ${t.ai_score}/1000` : ''}{t.submission_id ? '' : ' · No submission'}</small>
                  </div>
                  {t.my_score != null
                    ? <span className="jd-score">{t.my_score}<small> / 1000</small></span>
                    : <span className="jd-score no">Not scored</span>}
                  <Link className={`jd-btn s${t.my_score == null ? ' p' : ''}`} to={`/judge/hackathons/${hackathonId}/teams/${t.team_id}${tq}`}>
                    {t.my_score == null ? 'Score' : 'Review'}
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="jd-empty" style={{ marginTop: 14 }}>Your finalists will appear here.</p>}
        </section>
      )}
      <p className="jd-help">
        Score with the <Link to={`/judge/rubric?h=${hackathonId}${data.track ? `&t=${data.track.id}` : ''}`}>{name} rubric</Link>. Questions? Write to{' '}
        <a href="mailto:contactus@zetheta.com">contactus@zetheta.com</a>
      </p>
    </JudgeFrame>
  );
}
