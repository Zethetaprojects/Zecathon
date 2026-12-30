import { useEffect } from 'react';
import { judgesApi } from '../../api/judges';
import { JudgeFrame, JudgeHead } from './frame';

// The Judges Guide (version of 29 December 2026), as a page in the panel.
const TRACKS: [string, string, string][] = [
  ['HR-Thon', 'Tech', 'Zone In'],
  ['Invest-Thon', 'Tech', 'Portfolio Tetris'],
  ['Bank-a-Thon', 'Tech', 'Spot a Phish'],
  ['HealthTech', 'Tech', 'Spot the Bug'],
  ['Fin-IdeaThon', 'Ideathon', 'Two Truths & AI'],
  ['Marketing Strategy IdeaThon', 'Ideathon', 'Escape Theta'],
];

const RUN: { when: string; title: string; text: string; you?: boolean }[] = [
  { when: '15 Jan, 5:00 pm onwards', title: 'Common games', text: 'Two Zetheta assessment games for all: Prompt War Game and Behavioural Analyser.' },
  { when: '15 Jan, after common games', title: 'Contest track game', text: "The team plays its contest track's Zetheta assessment game (listed in the tracks table)." },
  { when: '15 Jan, evening', title: 'Problem statement', text: "Released to every team at the same time. Each team picks one of its contest track's problem statements." },
  { when: '17 Jan, by 5:30 pm', title: 'Submission', text: 'Tech contest tracks: a GitHub repo and a deck. Ideathon contest tracks: a deck.' },
  { when: '17 Jan, after submission', title: 'AI interview', text: 'A short interview on their submission, scored by AI.' },
  { when: '18 Jan, 2:30 pm onwards', title: 'Final judging', text: 'The top 6 teams in each contest track present to the judges.', you: true },
];

const REPORTS: [string, string][] = [
  ['Common games analysis report', 'How the team did in Prompt War Game and Behavioural Analyser.'],
  ['Contest track game analysis report', "How the team did in its contest track's own game."],
  ['Solution deep-dive report', "How well the submission answers the team's chosen problem statement."],
  ['AI interview report', 'How well the team understands the project.'],
];

const PARTNERS: [string, string][] = [
  ['FTPO', 'Federation of Training & Placement Officers'],
  ['MIT', 'Arts, Commerce & Science College'],
  ['IIT Bombay', 'Tech Fest'],
  ['IIT Kharagpur', 'Finance and Economics Club'],
  ['IIT Patna', 'Trading & Investment Club'],
  ['IIT Patna', 'Finance Club'],
  ['IIT Guwahati', 'FEC Club'],
  ['NIT Trichy', 'Profnitt'],
  ['NMIMS', 'Google Developers Club'],
  ['BMU Munjal', 'SATA'],
  ['KL University', '360 Degree Club'],
  ['KL University', 'Student Activity Center'],
  ['Jaihind College of Engineering', 'Tech Titan Club'],
];

/** The Judges Guide, inside the panel. */
export default function JudgeGuide() {
  useEffect(() => {
    judgesApi.tick('guide', true).catch(() => {});
  }, []);
  return (
    <JudgeFrame>
      <JudgeHead kicker="Judges' panel" title="Judges Guide" sub="Monday 18 January, afternoon. You'll judge the final round of one contest track: six finalist teams, live on Google Meet. Your panel picks the top 3." />

      <section className="jd-card jg-sec">
        <div className="jd-sh"><h2>How to judge in 4 simple steps</h2><span>Pick the top 3 teams out of 6</span></div>
        <ol className="jg-steps">
          <li>
            <em>1</em><small>2:30 – 3:30 pm</small><b>Go through each team's reports</b>
            <ul className="jg-reports">{REPORTS.map(([t, d]) => <li key={t}><b>{t}</b><span>{d}</span></li>)}</ul>
          </li>
          <li><em>2</em><small>2:30 – 3:30 pm</small><b>Read suggested questions</b><p>Pick the ones you'd like to ask each team in the Q&amp;A, or ask your own questions.</p></li>
          <li><em>3</em><small>3:30 pm onwards</small><b>Hear the pitches</b><p>Each team pitches for 5 minutes, then takes your questions for 10.</p></li>
          <li><em>4</em><small>Pick top 3 teams out of 6</small><b>Score each team</b><p>Give one mark out of 1000 using the rubric we share with you. Judge each team against its problem statement.</p></li>
        </ol>
      </section>

      <div className="jg-two">
        <section className="jd-card jg-sec">
          <div className="jd-sh"><h2>Judge's afternoon</h2><span>18 January</span></div>
          <ul className="jg-day">
            <li><small>2:30 – 3:30 pm</small><b>Review</b><p>Go through the reports and submissions made by the finalist teams in your contest track.</p></li>
            <li><small>3:30 pm onwards</small><b>Pitching round</b><p>Finalist teams present one by one, 15 minutes each.</p></li>
          </ul>
          <h3 className="jg-h3">Each team's 15 minutes</h3>
          <div className="jg-split">
            <div><b>5 min</b><span>Pitch. The moderator stops it at 5:00.</span></div>
            <div><b>10 min</b><span>Q&amp;A. Your questions to the team.</span></div>
          </div>
          <h3 className="jg-h3">Before the day</h3>
          <ul className="jg-before">
            <li>Sign in once at www.zeckathon.com with the judge login we send you.</li>
            <li>Read your contest track's problem statements.</li>
          </ul>
        </section>

        <section className="jd-card jg-sec">
          <div className="jd-sh"><h2>The six contest tracks</h2><span>And each track's game</span></div>
          <table className="jg-table">
            <thead><tr><th>Contest track</th><th>Zetheta assessment game</th></tr></thead>
            <tbody>
              {TRACKS.map(([name, kind, game], i) => (
                <tr key={name}>
                  <td><i>{String(i + 1).padStart(2, '0')}</i><b>{name}</b><small>{kind}</small></td>
                  <td>{game}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <section className="jd-card jg-sec">
        <div className="jd-sh"><h2>How Zeckathon runs</h2><span>15 – 18 January</span></div>
        <ol className="jg-run">
          {RUN.map((r, i) => (
            <li key={r.title} className={r.you ? 'you' : ''}>
              <em>{i + 1}</em>
              <div><small>{r.when}{r.you && <span className="jg-you">You</span>}</small><b>{r.title}</b><p>{r.text}</p></div>
            </li>
          ))}
        </ol>
      </section>

      <section className="jd-card jg-sec">
        <div className="jd-sh"><h2>Sponsor and partners</h2></div>
        <p className="jg-sponsor"><small>Sponsor</small><b>WhiteOak Capital Asset Management Limited</b></p>
        <small className="jg-k">In association with</small>
        <ul className="jg-partners">{PARTNERS.map(([a, b]) => <li key={`${a}-${b}`}><b>{a}</b><span>{b}</span></li>)}</ul>
      </section>

      <p className="jd-help">Let's build the extraordinary. Questions? Write to <a href="mailto:contactus@zetheta.com">contactus@zetheta.com</a></p>
    </JudgeFrame>
  );
}
