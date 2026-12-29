import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { JudgeContest, JudgeTrackCard, judgesApi } from '../../api/judges';
import { formatError } from '../../utils/formatError';
import { range } from '../../utils/judgeDates';
import LoadingScreen from '../../components/LoadingScreen';
import { JudgeFrame, JudgeHead, clock, dayMonth, longDay, plural } from './frame';

/** Judges' Hackathons tab: only the contests (and tracks) they are assigned to. */
export default function JudgeHackathons() {
  const [contests, setContests] = useState<JudgeContest[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    judgesApi.contests().then((r) => setContests(r.data)).catch((err) => setError(formatError(err, 'Could not load your contests')));
  }, []);

  if (!contests) return error ? <JudgeFrame><p className="jd-msg bad">{error}</p></JudgeFrame> : <LoadingScreen message="Loading your contests…" />;

  const row = (t: JudgeTrackCard) => {
    const link = `/judge/hackathons/${t.hackathon_id}${t.track_id ? `?track=${t.track_id}` : ''}`;
    const when = t.judging_at ? `Judging ${longDay(t.judging_at)}, ${clock(t.judging_at)}` : 'Judging date to be confirmed';
    const status = t.ended
      ? <span className="jd-st"><i></i>Completed</span>
      : t.reports_open ? <span className="jd-st now"><i></i>Teams open · {t.scored} of {t.teams} scored</span>
        : <span className="jd-st ok"><i></i>Teams open {t.reports_from ? dayMonth(t.reports_from) : 'on judging day'}</span>;
    return (
      <li key={`${t.hackathon_id}-${t.track_id}`}>
        <div className="t">
          <b>{t.track_name || 'Whole contest'}</b>
          <small>{[when, t.teams ? plural(t.teams, 'finalist team') : 'Finalists to be announced'].join(' · ')}</small>
        </div>
        {status}
        {t.ended
          ? <Link className="jd-link" to={`/reports?contest=${t.hackathon_id}`}>Results</Link>
          : <Link className={`jd-btn s${t.reports_open ? ' p' : ''}`} to={link}>{t.reports_open ? 'Score teams' : 'Open'}</Link>}
      </li>
    );
  };

  return (
    <JudgeFrame>
      <JudgeHead kicker="Judges' panel" title="Hackathons" sub="The contests and tracks you are judging." />
      {error && <p className="jd-msg bad">{error}</p>}
      {contests.length ? contests.map((c) => (
        <section key={c.id} className="jd-card jd-sec">
          <div className="jd-sh">
            <div>
              <h2>{c.name}</h2>
              <p className="jd-empty" style={{ fontSize: 15, marginTop: 6 }}>{[c.partner_name, range(c.start_date, c.end_date)].filter(Boolean).join(' · ')}</p>
            </div>
            <Link className="jd-link" to={`/hackathons/${c.id}`}>Contest page</Link>
          </div>
          <ul className="jd-rows">{c.tracks.map(row)}</ul>
        </section>
      )) : (
        <section className="jd-card">
          <h2>No contests yet</h2>
          <p className="jd-empty" style={{ marginTop: 10 }}>
            The Zeckathon team assigns each judge to a track. Your contests appear here once you are assigned.
          </p>
        </section>
      )}
      <p className="jd-help">Want to judge another contest? Write to <a href="mailto:contactus@zetheta.com">contactus@zetheta.com</a></p>
    </JudgeFrame>
  );
}
