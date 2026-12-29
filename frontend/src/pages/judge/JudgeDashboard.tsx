import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { JudgeDashboard as Board, judgesApi } from '../../api/judges';
import { formatError } from '../../utils/formatError';
import { calendarLink, greeting, range } from '../../utils/judgeDates';
import LoadingScreen from '../../components/LoadingScreen';
import PortalMain from '../../components/PortalMain';
import { GUIDE_URL, JudgeFrame, MEET_TEST, clock, clockRange, dayMonth, longDay, plural, plusMinutes, weekday } from './frame';

export { GUIDE_URL };

/** The older judge pages' frame (reports, profile). */
export function JudgeMain({ title, sub, children }: { title: React.ReactNode; sub: React.ReactNode; children: React.ReactNode }) {
  return <PortalMain kicker="Judges' panel" title={title} sub={sub}>{children}</PortalMain>;
}

/** morning / afternoon / evening of a session, in India time. */
function partOfDay(iso: string | null) {
  if (!iso) return 'day';
  const h = Number(new Date(iso).toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }));
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
}

/** Judges' dashboard: the track they judge, judging day, what to do before it, and their finalists. */
export default function JudgeDashboard() {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    judgesApi.dashboard().then((r) => setBoard(r.data)).catch((err) => setError(formatError(err, 'Could not load your dashboard')));
  }, []);

  if (!board) {
    return error ? <JudgeFrame><p className="jd-msg bad">{error}</p></JudgeFrame> : <LoadingScreen message="Loading your panel…" />;
  }

  const first = board.name.split(' ')[0];
  const tick = (key: string, done: boolean) => {
    setBoard({ ...board, checklist: { ...board.checklist, [key]: done } });
    judgesApi.tick(key, done).catch(() => {});
  };
  const c = board.current;
  const others = board.assignments.filter((a) => !a.ended && !(c && a.hackathon_id === c.hackathon_id && a.track_id === c.track_id));
  const past = board.assignments.filter((a) => a.ended);

  if (!c) {
    return (
      <JudgeFrame>
        {!board.setup_done && <p className="jd-msg">Finish your judge profile. <Link className="jd-link" to="/judge/setup">Continue setup</Link></p>}
        <section className="jd-hero">
          <div className="jd-hero-main">
            <p className="jd-hi">{greeting()}, {first}.</p>
            <h1>No contest yet</h1>
            <p className="jd-lead">The Zeckathon team assigns each judge to a track. Once you are assigned, your contest, judging day and teams appear here.</p>
            <div className="jd-acts">
              <Link className="jd-btn p" to="/judge/guide" onClick={() => tick('guide', true)}>Open Judges Guide</Link>
              <Link className="jd-btn" to="/profile">Your profile</Link>
            </div>
          </div>
          <aside className="jd-when">
            <p>Want to judge a contest?</p>
            <b className="d3" style={{ margin: '10px 0' }}>Write to us</b>
            <p><a href="mailto:contactus@zetheta.com">contactus@zetheta.com</a></p>
          </aside>
        </section>
        {past.length > 0 && (
          <section className="jd-card">
            <div className="jd-sh"><h2>Contests you judged</h2><Link className="jd-link" to="/hackathons">All</Link></div>
            <ul className="jd-rows">
              {past.map((a) => (
                <li key={`${a.hackathon_id}-${a.track_id}`}>
                  <div className="t"><b>{a.track_name || a.hackathon_name}</b><small>{a.hackathon_name} · {range(a.start_date, a.end_date)}</small></div>
                  <Link className="jd-link" to={`/reports?contest=${a.hackathon_id}`}>Results</Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="jd-help">Questions? Write to <a href="mailto:contactus@zetheta.com">contactus@zetheta.com</a></p>
      </JudgeFrame>
    );
  }

  const name = c.track_name || c.hackathon_name;
  const b = board.brief;
  const rubricLink = `/judge/rubric?h=${c.hackathon_id}${c.track_id ? `&t=${c.track_id}` : ''}`;
  const teamsLink = `/judge/hackathons/${c.hackathon_id}${c.track_id ? `?track=${c.track_id}` : ''}`;
  const todo = [
    { key: 'onboarding', title: 'Join the onboarding call',
      text: b?.onboarding_at ? `${longDay(b.onboarding_at)}, ${clock(b.onboarding_at)}${b.onboarding_note ? `, ${b.onboarding_note}` : ''}` : b?.onboarding_note || 'Date to be announced',
      href: b?.onboarding_url || null },
    { key: 'guide', title: 'Read the Judges Guide', text: 'How the day runs and how to judge in 4 steps', href: '/judge/guide' },
    { key: 'rubric', title: `Read the ${name} rubric`, text: 'What to score, and what earns high and low marks', href: rubricLink },
    { key: 'statements', title: `Read the ${name} problem statements`,
      text: b?.statements_at ? `Released on ${dayMonth(b.statements_at)}` : 'Released when the contest starts',
      href: `/hackathons/${c.hackathon_id}` },
    { key: 'meet', title: 'Test Google Meet', text: 'Check your camera, mic and connection', href: MEET_TEST },
  ];
  const done = todo.filter((t) => board.checklist[t.key]).length;
  const at = c.judging_at;
  const review = b?.review_minutes ?? 60;
  const perTeam = (b?.pitch_minutes ?? 5) + (b?.qa_minutes ?? 10);

  return (
    <JudgeFrame>
      {error && <p className="jd-msg bad">{error}</p>}
      {!board.setup_done && <p className="jd-msg">Finish your judge profile. <Link className="jd-link" to="/judge/setup">Continue setup</Link></p>}

      <section className="jd-hero">
        <div className="jd-hero-main">
          <p className="jd-hi">{greeting()}, {first}. You are judging</p>
          <h1>{name}</h1>
          <p className="jd-lead">
            {c.teams ? `${plural(c.teams, 'finalist team')}. The top ${c.winners} win.` : 'Your finalist teams are announced before judging day.'}
          </p>
          <div className="jd-acts">
            <Link className="jd-btn p" to="/judge/guide" onClick={() => tick('guide', true)}>Open Judges Guide</Link>
            <Link className="jd-btn" to={rubricLink} onClick={() => tick('rubric', true)}>Open {name} rubric</Link>
          </div>
          {c.track_name && <p className="jd-also">{c.hackathon_name}{others.length ? ' · ' : ''}
            {others.length > 0 && <>Also judging {others.map((o, i) => (
              <span key={`${o.hackathon_id}-${o.track_id}`}>{i ? ', ' : ''}<Link to={`/judge/hackathons/${o.hackathon_id}${o.track_id ? `?track=${o.track_id}` : ''}`}>{o.track_name || o.hackathon_name}</Link></span>
            ))}</>}
          </p>}
        </div>
        <aside className="jd-when">
          <p>We need you on</p>
          {at ? (
            <>
              <b className="d1">{weekday(at)}</b>
              <b className="d2">{dayMonth(at)}</b>
              <b className="d3">{clock(at)} onwards</b>
              {c.meet_url ? (
                <p>Live on Google Meet. <a href={c.meet_url} target="_blank" rel="noreferrer">Join the meeting</a></p>
              ) : (
                <p>Live on Google Meet. Your joining link will appear here.</p>
              )}
              <small>
                <a target="_blank" rel="noreferrer" href={calendarLink(`Zeckathon judging: ${name}`, at,
                  `${c.hackathon_name}${c.meet_url ? `\nGoogle Meet: ${c.meet_url}` : ''}\nJudges Guide: ${window.location.origin}${GUIDE_URL}`)}>Add to calendar</a>
              </small>
            </>
          ) : (
            <>
              <b className="d2" style={{ marginTop: 10 }}>Date to be</b>
              <b className="d2">confirmed</b>
              <p style={{ marginTop: 18 }}>Live on Google Meet. The date and your joining link will appear here.</p>
            </>
          )}
        </aside>
      </section>

      <div className="jd-grid">
        <section className="jd-card">
          <div className="jd-sh"><h2>Before the day</h2><span>{done} of {todo.length} done</span></div>
          <ul className="jd-todo">
            {todo.map((t) => {
              const on = Boolean(board.checklist[t.key]);
              const external = t.href && !t.href.startsWith('/judge') && !t.href.startsWith('/hackathons');
              return (
                <li key={t.key}>
                  <button type="button" className={`jd-ck${on ? ' on' : ''}`} role="checkbox" aria-checked={on}
                    aria-label={`Mark "${t.title}" ${on ? 'not done' : 'done'}`} onClick={() => tick(t.key, !on)} />
                  <div>
                    <b>
                      {t.href ? (external
                        ? <a href={t.href} target="_blank" rel="noreferrer" onClick={() => tick(t.key, true)}>{t.title}</a>
                        : <Link to={t.href} onClick={() => tick(t.key, true)}>{t.title}</Link>) : t.title}
                    </b>
                    <small>{t.text}</small>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="jd-card">
          <h2>Judge's {partOfDay(at)}</h2>
          <div className="jd-tl">
            <div>
              <em>{at ? clockRange(at, plusMinutes(at, review)) : `First ${review} minutes`}</em>
              <b>Review</b>
              <p>Go through each team's reports and submission, and read the suggested questions.</p>
            </div>
            <div>
              <em>{at ? `${clock(plusMinutes(at, review))} onwards` : 'Then'}</em>
              <b>Pitching round</b>
              <p>{perTeam} minutes per team: a {b?.pitch_minutes ?? 5}-minute pitch, then {b?.qa_minutes ?? 10} minutes for your questions.</p>
            </div>
            <div>
              <b>Then score each team</b>
              <p>Give every team one mark out of 1000, using the {name} rubric.</p>
            </div>
          </div>
        </section>
      </div>

      <section className="jd-strip">
        <div>
          <h2>{c.teams ? `Your ${plural(c.teams, 'finalist team')}` : 'Your finalist teams'}</h2>
          <p>
            {c.reports_open
              ? c.teams ? `Read their reports and submissions, then score them. ${c.scored} of ${c.teams} scored.` : 'Your finalists will appear here.'
              : `Their reports, submissions and suggested questions will be here on ${c.reports_from ? dayMonth(c.reports_from) : 'judging day'}.`}
          </p>
        </div>
        {c.reports_open
          ? <Link className="jd-btn p" to={teamsLink}>Open your teams</Link>
          : <Link className="jd-link" to="/judge/preview">See how judging day will look</Link>}
      </section>

      <p className="jd-help">Questions? Write to <a href="mailto:contactus@zetheta.com">contactus@zetheta.com</a></p>
    </JudgeFrame>
  );
}
