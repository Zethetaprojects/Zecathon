import { Link } from 'react-router-dom';
import { JudgeTeamRow, JudgeTrackCard } from '../../api/judges';
import { clock, dayMonth, longDay, plural } from './frame';

const initials = (name: string) => name.replace(/^(team|demo)\s+/i, '').split(/[\s·]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'T';

/** A contest track the judge is assigned to. */
export function HackathonCard({ t }: { t: JudgeTrackCard }) {
  const link = `/judge/hackathons/${t.hackathon_id}${t.track_id ? `?track=${t.track_id}` : ''}`;
  const status = t.ended ? { cls: '', text: 'Completed' }
    : t.reports_open ? { cls: 'now', text: `Teams open · ${t.scored} of ${t.teams} scored` }
      : { cls: 'ok', text: `Teams open ${t.reports_from ? dayMonth(t.reports_from) : 'on judging day'}` };
  return (
    <article className="jc jc-hack">
      <div className="jc-name">
        <p className="jc-kick">{t.hackathon_name}</p>
        <h3>{t.track_name || 'Whole contest'}</h3>
      </div>
      <dl className="jc-facts three">
        <div><dt>Judging</dt><dd>{t.judging_at ? `${longDay(t.judging_at)}, ${clock(t.judging_at)}` : 'Date to be confirmed'}</dd></div>
        <div><dt>Teams</dt><dd>{t.teams ? plural(t.teams, 'finalist team') : 'To be announced'}</dd></div>
        <div><dt>Winners</dt><dd>Top {t.winners}</dd></div>
      </dl>
      <div className="jc-prog">
        <span className={`jd-st ${status.cls}`}><i></i>{status.text}</span>
        {t.reports_open && t.teams > 0 && (
          <div className="jd-bar" aria-hidden="true"><i style={{ width: `${(100 * t.scored) / t.teams}%` }}></i></div>
        )}
      </div>
      <div className="jc-go">
        {t.ended
          ? <Link className="jd-btn s" to={`/reports?contest=${t.hackathon_id}`}>Results</Link>
          : <Link className={`jd-btn s${t.reports_open ? ' p' : ''}`} to={link}>{t.reports_open ? 'Go to scoring' : 'Open'}</Link>}
      </div>
    </article>
  );
}

/** A finalist team: its Zetheta score and the judge's score. */
export function TeamCard({ t, to }: { t: JudgeTeamRow; to: string }) {
  return (
    <Link className={`jc jc-team${t.my_score != null ? ' done' : ''}`} to={to}>
      <div className="jc-top">
        <span className="jt-av s">{initials(t.name)}</span>
        <div>
          <h3>{t.name}</h3>
          <small>{plural(t.members, 'member')}{t.submission_id ? '' : ' · No submission'}</small>
        </div>
      </div>
      <dl className="jc-facts two">
        <div><dt>Zetheta score</dt><dd>{t.ai_score != null ? `${(t.ai_score / 10).toFixed(1).replace(/\.0$/, '')}%` : '—'}</dd></div>
        <div><dt>Your score</dt><dd className={t.my_score != null ? 'ok' : 'no'}>{t.my_score != null ? `${t.my_score} / 1000` : 'Not scored'}</dd></div>
      </dl>
      <span className={`jd-btn s${t.my_score == null ? ' p' : ''}`}>{t.my_score == null ? 'Score this team' : 'Review your score'}</span>
    </Link>
  );
}
