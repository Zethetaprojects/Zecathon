import { useEffect, useState } from 'react';
import { JudgeContest, judgesApi } from '../../api/judges';
import { formatError } from '../../utils/formatError';
import { range } from '../../utils/judgeDates';
import LoadingScreen from '../../components/LoadingScreen';
import { JudgeFrame, JudgeHead } from './frame';
import { HackathonCard } from './cards';

/** Judges' Hackathons tab: only the contests (and tracks) they are assigned to. */
export default function JudgeHackathons() {
  const [contests, setContests] = useState<JudgeContest[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    judgesApi.contests().then((r) => setContests(r.data)).catch((err) => setError(formatError(err, 'Could not load your contests')));
  }, []);

  if (!contests) return error ? <JudgeFrame><p className="jd-msg bad">{error}</p></JudgeFrame> : <LoadingScreen message="Loading your contests…" />;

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
          </div>
          <div className="jc-grid">{c.tracks.map((t) => <HackathonCard key={`${t.hackathon_id}-${t.track_id}`} t={t} />)}</div>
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
