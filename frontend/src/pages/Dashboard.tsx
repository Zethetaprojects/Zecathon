import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApi, PlatformStats } from '../api/admin';
import { hackathonsApi } from '../api/hackathons';
import Icon from '../components/Icon';
import PortalMain, { roleKicker } from '../components/PortalMain';
import { useAuth } from '../hooks/useAuth';
import { Hackathon } from '../types';
import { formatHackathonDateRange, getHackathonStatus, hackathonPath } from '../utils/hackathon';
import { greeting } from '../utils/judgeDates';

const STATUS_CLASS = { open: 'ok', upcoming: 'wait', ended: 'off' } as const;
const DAY = 86_400_000;

function bannerUrl(path?: string | null) {
  if (!path) return null;
  if (path.startsWith('http')) return path;
  return path.startsWith('/') ? path : `/uploads/${path.split('/').pop()}`;
}

/** Where a contest is in time: "Starts in 19 days", "Day 3 of 18" (with progress), "Ended". */
function timeline(h: Hackathon): { text: string; pct: number | null } {
  const now = Date.now();
  const start = h.start_date ? new Date(h.start_date).getTime() : null;
  const end = h.end_date ? new Date(h.end_date).getTime() : null;
  if (start && now < start) {
    const days = Math.ceil((start - now) / DAY);
    return { text: days <= 1 ? 'Starts within a day' : `Starts in ${days} days`, pct: 0 };
  }
  if (end && now >= end) return { text: 'Ended', pct: 100 };
  if (start && end) {
    const total = Math.max(1, Math.ceil((end - start) / DAY));
    const day = Math.min(total, Math.floor((now - start) / DAY) + 1);
    const left = end - now;
    const tail = left < DAY ? `${Math.max(1, Math.round(left / 3_600_000))}h left` : `${Math.ceil(left / DAY)} days left`;
    return { text: total === 1 ? tail : `Day ${day} of ${total} · ${tail}`, pct: Math.round(((now - start) / (end - start)) * 100) };
  }
  return { text: 'Open', pct: null };
}

function ContestCard({ h, staff }: { h: Hackathon; staff: boolean }) {
  const st = getHackathonStatus(h.start_date, h.end_date);
  const t = timeline(h);
  const img = bannerUrl(h.banner_path);
  const base = `/hackathons/${h.id}`;
  return (
    <article className={`px-cc ${STATUS_CLASS[st.status]}`}>
      <Link to={hackathonPath(h)} className="px-cc-top" aria-label={h.name}>
        {img ? <img src={img} alt="" loading="lazy" /> : <span className="px-cc-mono">{h.name.slice(0, 1)}</span>}
        <span className="px-cc-tags">
          <span className={`jx-st ${STATUS_CLASS[st.status]}`}><i></i>{st.label}</span>
          {h.pinned && <span className="px-pin">Pinned</span>}
          {h.private && <span className="px-pin px-pin-p" title="Only admins and invited users can see this contest"><Icon name="lock" />Private</span>}
        </span>
      </Link>
      <div className="px-cc-body">
        <h4><Link to={hackathonPath(h)}>{h.name}</Link></h4>
        <p className="px-cc-sub"><Icon name="calendar" />{[h.partner_name, formatHackathonDateRange(h.start_date, h.end_date)].filter(Boolean).join(' · ')}</p>
        <div className="px-cc-time">
          <span>{t.text}</span>
          {t.pct != null && <i><b style={{ width: `${t.pct}%` }}></b></i>}
        </div>
        <dl className="px-cc-stats">
          <div><dt>Teams</dt><dd>{h.team_count ?? 0}</dd></div>
          {h.participant_count != null && <div><dt>People</dt><dd>{h.participant_count}</dd></div>}
          <div><dt>Statements</dt><dd>{h.problem_statement_count ?? 0}</dd></div>
        </dl>
        <div className="px-cc-acts">
          <Link className="px-cc-main" to={hackathonPath(h)}>{staff ? 'Manage' : 'Open'}<Icon name="right" /></Link>
          {staff && <>
            <Link to={`${base}/rounds`}>Rounds</Link>
            <Link to={`${base}/teams`}>Teams</Link>
            <Link to={`${base}/leaderboard`} title="Leaderboard">Results</Link>
          </>}
        </div>
      </div>
    </article>
  );
}

export default function Dashboard() {
  const { user, can } = useAuth();
  const [contests, setContests] = useState<Hackathon[] | null>(null);
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const superadmin = user?.role === 'superadmin';

  useEffect(() => {
    hackathonsApi.list().then((r) => setContests(r.data)).catch(() => setContests([]));
    if (superadmin) adminApi.stats().then((r) => setStats(r.data)).catch(() => {});
  }, [superadmin]);

  const name = (user?.display_name || user?.username || '').split(' ')[0];
  const student = user?.role === 'participant';
  const staff = !student;
  const live = (contests ?? []).filter((h) => getHackathonStatus(h.start_date, h.end_date).status !== 'ended').slice(0, 6);
  const running = (contests ?? []).filter((h) => getHackathonStatus(h.start_date, h.end_date).status === 'open').length;

  const tiles = [
    { to: '/hackathons', icon: 'flag', title: 'Hackathons', text: student ? 'Join a contest, build with your team and climb the leaderboard.' : 'Every contest on Zeckathon.', c: '#b48ff0', show: true },
    { to: '/hackathons/new', icon: 'edit', title: 'Host a hackathon', text: 'Set up rounds, tracks, problem statements and judges.', c: '#5fc9a0', show: can('create_hackathon') },
    { to: '/reports', icon: 'award', title: 'Reports', text: 'Results, scores and team performance.', c: '#f3c969', show: can('view_reports') },
    { to: '/admin', icon: 'briefcase', title: 'Admin panel', text: 'Users, roles and platform settings.', c: '#6fb6ff', show: can('view_admin_panel') },
    { to: '/profile', icon: 'user', title: 'Profile', text: student ? 'Your game scores, CV and ZeTheta account.' : 'Your account and password.', c: '#f08fb8', show: true },
  ].filter((t) => t.show);

  const kpis = stats ? [
    { label: 'Contests running', value: running, icon: 'flag', c: '#5fc9a0' },
    { label: 'People in teams', value: stats.participants, icon: 'user', c: '#b48ff0' },
    { label: 'Teams', value: stats.teams, icon: 'building', c: '#6fb6ff' },
    { label: 'Submissions', value: stats.submissions, icon: 'download', c: '#f3c969' },
    { label: 'AI evaluations', value: stats.evaluations, icon: 'star', c: '#f08fb8' },
  ] : [];

  return (
    <PortalMain
      kicker={roleKicker(user?.role)}
      title={`${greeting()}, ${name}`}
      sub={student ? 'Pick a contest, team up and start playing.' : 'Everything you look after on Zeckathon, in one place.'}
    >
      {kpis.length > 0 && (
        <div className="px-kpis">
          {kpis.map((k) => (
            <div key={k.label} className="px-kpi" style={{ '--c': k.c } as React.CSSProperties}>
              <i><Icon name={k.icon as never} /></i>
              <div><b>{k.value.toLocaleString()}</b><small>{k.label}</small></div>
            </div>
          ))}
        </div>
      )}

      <div className="px-tiles">
        {tiles.map((t) => (
          <Link key={t.to} to={t.to} className="px-tile" style={{ '--c': t.c } as React.CSSProperties}>
            <i><Icon name={t.icon as never} /></i>
            <b>{t.title}</b>
            <small>{t.text}</small>
            <em><Icon name="right" /></em>
          </Link>
        ))}
      </div>

      <section className="jx-card px-ccs-card">
        <div className="jx-sh">
          <h3>{student ? 'Contests you can join' : 'Live and upcoming contests'}</h3>
          <Link className="jx-a" to="/hackathons">All contests</Link>
        </div>
        {contests === null ? (
          <p className="jx-empty">Loading…</p>
        ) : live.length ? (
          <div className="px-ccs">
            {live.map((h) => <ContestCard key={h.id} h={h} staff={staff} />)}
          </div>
        ) : (
          <p className="jx-empty">No contests are running right now. New ones appear here as soon as they open.</p>
        )}
      </section>
      <p className="jx-help">Questions? Write to <a href="mailto:contactus@zetheta.com">contactus@zetheta.com</a></p>
    </PortalMain>
  );
}
