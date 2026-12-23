import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { JudgeDashboard as Board, judgesApi } from '../../api/judges';
import { formatError } from '../../utils/formatError';
import { calendarLink, day, greeting, range, relative, shortDay, time, monthYear } from '../../utils/judgeDates';
import PortalMain from '../../components/PortalMain';
import LoadingScreen from '../../components/LoadingScreen';
import Icon from '../../components/Icon';

export const GUIDE_URL = '/judges-guide.pdf';
const MEET_TEST = 'https://meet.google.com/landing';

export function JudgeMain({ title, sub, children }: { title: React.ReactNode; sub: React.ReactNode; children: React.ReactNode }) {
  return <PortalMain kicker="Judges' panel" title={title} sub={sub}>{children}</PortalMain>;
}

const STATUS = {
  confirmed: ['ok', 'Confirmed'],
  interested: ['wait', 'Interest sent'],
  completed: ['off', 'Completed'],
} as const;

export default function JudgeDashboard() {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<Record<number, boolean>>({});

  const load = () => judgesApi.dashboard().then((r) => setBoard(r.data)).catch((err) => setError(formatError(err, 'Could not load your dashboard')));
  useEffect(() => {
    load();
  }, []);

  if (!board) {
    return error ? <JudgeMain title="Dashboard" sub=""><p className="jx-msg bad">{error}</p></JudgeMain> : <LoadingScreen message="Loading your panel…" />;
  }

  const first = board.name.split(' ')[0];
  const next = board.next_session;
  const tick = async (key: string, done: boolean) => {
    setBoard({ ...board, checklist: { ...board.checklist, [key]: done } });
    judgesApi.tick(key, done).catch(() => {});
  };
  const interested = async (hid: number, tid: number) => {
    setSent((s) => ({ ...s, [tid]: true }));
    try {
      await judgesApi.interest(hid, tid);
    } catch (err) {
      setSent((s) => ({ ...s, [tid]: false }));
      setError(formatError(err, 'Could not send your interest'));
    }
  };

  const pending = board.contests.filter((c) => c.status === 'interested');
  const upcoming = board.next_contest;
  const todo = next
    ? [
        { key: 'guide', title: 'Read the judge guide', text: 'Rubric, scoring and session flow · 5 min', href: GUIDE_URL, cta: 'Open' },
        { key: 'meet', title: 'Test your Google Meet setup', text: 'Camera, mic and connection', href: MEET_TEST, cta: 'Test' },
        { key: 'reports', title: `Review your ${next.teams} team${next.teams === 1 ? "'s" : "s'"} report${next.teams === 1 ? '' : 's'}`,
          text: next.reports_ready ? 'Ready now' : next.reports_from ? `Available from ${day(next.reports_from, false)}` : 'Available after submissions close',
          href: next.reports_ready ? '/reports' : null, cta: 'Open' },
      ]
    : [
        // Before any session is booked: the same checklist, with picking tracks instead of reports.
        { key: 'pick', title: 'Say which tracks you would like to judge', text: pending.length ? `Interest sent for ${pending.map((c) => c.track_name || c.hackathon_name).join(', ')}` : 'The Zeckathon team confirms each judge',
          href: '/hackathons', cta: 'Pick', done: board.contests.length > 0 },
        { key: 'guide', title: 'Read the judge guide', text: 'Rubric, scoring and session flow · 5 min', href: GUIDE_URL, cta: 'Open' },
        { key: 'meet', title: 'Test your Google Meet setup', text: 'Camera, mic and connection', href: MEET_TEST, cta: 'Test' },
      ];
  const isDone = (t: { key: string; done?: boolean }) => Boolean(t.done ?? board.checklist[t.key]);
  const left = todo.filter((t) => !isDone(t)).length;
  const sessionLine = next
    ? [next.partner_name || next.hackathon_name, next.judging_at ? `${day(next.judging_at)}, ${time(next.judging_at)} (IST)` : 'Date to be confirmed',
       'Google Meet', `${next.teams} team${next.teams === 1 ? '' : 's'}`].join(' · ')
    : '';
  const sub = next
    ? `${board.sessions.length === 1 ? 'One session' : `${board.sessions.length} sessions`} coming up${left ? `, and ${left === 1 ? 'one thing' : `${left} things`} to do before it` : ''}.`
    : `No session booked yet${left ? `, and ${left === 1 ? 'one thing' : `${left} things`} to do before your first one` : ''}.`;

  return (
    <JudgeMain title={`${greeting()}, ${first}`} sub={sub}>
      {error && <p className="jx-msg bad">{error}</p>}
      {!board.setup_done && (
        <p className="jx-msg ok">
          Finish your judge profile so organisers can match you to tracks. <Link className="jx-a" to="/judge/setup">Continue setup</Link>
        </p>
      )}

      {next ? (
        <section className="jx-card jx-next">
          <div>
            <p className="jx-k">Next session{next.judging_at ? ` · ${relative(next.judging_at)}` : ''}</p>
            <h2>{next.track_name || next.hackathon_name}</h2>
            <p className="jx-m">{sessionLine}</p>
            {next.meet_url ? (
              <p className="jx-note"><Icon name="video" />Meeting link: <a className="jx-a" href={next.meet_url} target="_blank" rel="noreferrer">{next.meet_url.replace(/^https:\/\//, '')}</a></p>
            ) : (
              <p className="jx-note"><Icon name="clock" />The meeting link and your teams' reports will appear here before the session.</p>
            )}
          </div>
          <div className="jx-acts">
            {next.judging_at && (
              <a className="db-btn y" target="_blank" rel="noreferrer"
                href={calendarLink(`Zeckathon judging: ${next.track_name || next.hackathon_name}`, next.judging_at,
                  `${next.hackathon_name}${next.meet_url ? `\nGoogle Meet: ${next.meet_url}` : ''}\nJudge guide: ${window.location.origin}${GUIDE_URL}`)}>
                <Icon name="calendar" />Add to calendar
              </a>
            )}
            <a className="db-btn g" href={GUIDE_URL} target="_blank" rel="noreferrer" onClick={() => tick('guide', true)}>Judge guide</a>
          </div>
        </section>
      ) : (
        <section className="jx-card jx-next">
          <div>
            <p className="jx-k">{pending.length ? 'Waiting for confirmation' : upcoming ? (upcoming.start_date && new Date(upcoming.start_date) <= new Date() ? 'Contest running now' : `Next contest${upcoming.start_date ? ` · ${relative(upcoming.start_date)}` : ''}`) : 'Judges\' panel'}</p>
            <h2>{pending.length ? pending[0].track_name || pending[0].hackathon_name : upcoming ? upcoming.name : 'Get ready to judge'}</h2>
            <p className="jx-m">
              {pending.length
                ? [pending[0].hackathon_name, pending[0].date ? shortDay(pending[0].date) : null, 'Interest sent'].filter(Boolean).join(' · ')
                : upcoming
                  ? [upcoming.partner_name || 'Zeckathon', range(upcoming.start_date, upcoming.end_date), upcoming.judging_at ? `Judging ${day(upcoming.judging_at, false)}` : null,
                     upcoming.tracks ? `${upcoming.tracks} track${upcoming.tracks === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ')
                  : 'New contests appear here as soon as they are announced.'}
            </p>
            <p className="jx-note"><Icon name="clock" />{pending.length ? 'The Zeckathon team will confirm you. Your session, meeting link and teams appear here then.' : 'Pick the tracks you would like to judge. Your session, meeting link and teams appear here once you are confirmed.'}</p>
          </div>
          <div className="jx-acts">
            <Link className="db-btn y" to="/hackathons"><Icon name="flag" />{pending.length ? 'My contests' : 'Pick tracks'}</Link>
            <a className="db-btn g" href={GUIDE_URL} target="_blank" rel="noreferrer" onClick={() => tick('guide', true)}>Judge guide</a>
          </div>
        </section>
      )}

      {(
        <section className="jx-card jx-t1">
          <div className="jx-sh"><h3>{next ? `Before ${next.judging_at ? shortDay(next.judging_at, false) : 'the session'}` : 'Before your first session'}</h3><span>{left ? `${left} left` : 'All done'}</span></div>
          <ul className="jx-todo">
            {todo.map((t) => {
              const done = isDone(t);
              return (
                <li key={t.key}>
                  <span className={`jx-ck${done ? ' ok' : ''}`} role="checkbox" aria-checked={done} tabIndex={0} aria-label={`Mark "${t.title}" done`}
                    onClick={() => t.key !== 'pick' && tick(t.key, !done)}
                    onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && t.key !== 'pick') { e.preventDefault(); tick(t.key, !done); } }}></span>
                  <div><b>{t.title}</b><small>{t.text}</small></div>
                  {t.href ? (
                    t.href.startsWith('/') && !t.href.endsWith('.pdf') ? <Link className="jx-b" to={t.href} onClick={() => t.key !== 'pick' && tick(t.key, true)}>{t.cta}</Link>
                      : <a className="jx-b" href={t.href} target="_blank" rel="noreferrer" onClick={() => tick(t.key, true)}>{t.cta}</a>
                  ) : (
                    <span className="jx-lk0"><Icon name="lock" />{next?.reports_from ? day(next.reports_from, false) : 'Soon'}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="jx-2">
        <section className="jx-card jx-t2">
          <div className="jx-sh"><h3>My contests</h3><Link className="jx-a" to="/reports">All reports</Link></div>
          {board.contests.length ? (
            <ul className="jx-list jx-mine">
              {board.contests.map((c) => {
                const [cls, label] = STATUS[c.status];
                const detail = c.status === 'completed' ? `${monthYear(c.date)} · ${c.scored} scored` : `${c.track_name ? c.hackathon_name : 'Whole contest'}${c.date ? ` · ${shortDay(c.date)}` : ''}`;
                return (
                  <li key={`${c.hackathon_id}-${c.track_id}`}>
                    <div><b>{c.track_name || c.hackathon_name}</b><small>{detail}</small></div>
                    <span className={`jx-st ${cls}`}><i></i>{label}</span>
                    {c.status === 'completed' || c.scored ? <Link className="jx-a" to={`/reports?contest=${c.hackathon_id}`}>Results</Link> : <span></span>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="jx-empty">No contests yet. Pick one from Open for you or Hackathons.</p>
          )}
        </section>
        <section className="jx-card jx-t3">
          <div className="jx-sh"><h3>Open for you</h3><Link className="jx-a" to="/hackathons">All contests</Link></div>
          {board.open_for_you.length ? (
            <ul className="jx-list">
              {board.open_for_you.map((o) => (
                <li key={o.track_id}>
                  <div><b>{o.track_name}</b><small>{[o.hackathon_name, o.date ? shortDay(o.date, false) : null, o.areas.join(', ')].filter(Boolean).join(' · ')}</small></div>
                  {sent[o.track_id] ? <span className="jx-st wait"><i></i>Interest sent</span>
                    : <button type="button" className="jx-b" onClick={() => interested(o.hackathon_id, o.track_id)}>I'm interested</button>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="jx-empty">No open tracks right now. New contests appear here as soon as they are announced.</p>
          )}
          <p className="jx-fine">{board.open_matched ? 'Matched to your expertise.' : 'Open tracks. Add your areas of expertise to see the best matches first.'} The Zeckathon team confirms each judge.</p>
        </section>
      </div>
      <p className="jx-help">Questions? Write to <a href="mailto:contactus@zetheta.com">contactus@zetheta.com</a></p>
    </JudgeMain>
  );
}
