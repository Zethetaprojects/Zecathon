import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { hackathonsApi } from '../api/hackathons';
import Icon from '../components/Icon';
import PortalMain, { roleKicker } from '../components/PortalMain';
import { useAuth } from '../hooks/useAuth';
import { Hackathon } from '../types';
import { formatHackathonDateRange, getHackathonStatus, hackathonPath } from '../utils/hackathon';
import { greeting } from '../utils/judgeDates';

const STATUS_CLASS = { open: 'ok', upcoming: 'wait', ended: 'off' } as const;

export default function Dashboard() {
  const { user, can } = useAuth();
  const [contests, setContests] = useState<Hackathon[] | null>(null);

  useEffect(() => {
    hackathonsApi.list().then((r) => setContests(r.data)).catch(() => setContests([]));
  }, []);

  const name = (user?.display_name || user?.username || '').split(' ')[0];
  const student = user?.role === 'participant';
  const live = (contests ?? []).filter((h) => getHackathonStatus(h.start_date, h.end_date).status !== 'ended').slice(0, 5);

  const tiles = [
    { to: '/hackathons', icon: 'flag', title: 'Hackathons', text: student ? 'Join a contest, build with your team and climb the leaderboard.' : 'Every contest on Zeckathon.', show: true },
    { to: '/profile', icon: 'user', title: 'Profile', text: student ? 'Your game scores, CV and ZeTheta account.' : 'Your account and password.', show: true },
    { to: '/reports', icon: 'award', title: 'Reports', text: 'Results, scores and team performance.', show: can('view_reports') },
    { to: '/admin', icon: 'briefcase', title: 'Admin panel', text: 'Users, roles and platform settings.', show: can('view_admin_panel') },
    { to: '/hackathons/new', icon: 'edit', title: 'Host a hackathon', text: 'Set up rounds, tracks, problem statements and judges.', show: can('create_hackathon') },
  ].filter((t) => t.show);

  return (
    <PortalMain
      kicker={roleKicker(user?.role)}
      title={`${greeting()}, ${name}`}
      sub={student ? 'Pick a contest, team up and start playing.' : 'Everything you look after on Zeckathon, in one place.'}
    >
      <div className="px-tiles">
        {tiles.map((t) => (
          <Link key={t.to} to={t.to} className="px-tile">
            <i><Icon name={t.icon as never} /></i>
            <b>{t.title}</b>
            <small>{t.text}</small>
          </Link>
        ))}
      </div>

      <section className="jx-card">
        <div className="jx-sh">
          <h3>{student ? 'Contests you can join' : 'Live and upcoming contests'}</h3>
          <Link className="jx-a" to="/hackathons">All contests</Link>
        </div>
        {contests === null ? (
          <p className="jx-empty">Loading…</p>
        ) : live.length ? (
          <ul className="jx-list px-rows">
            {live.map((h) => {
              const st = getHackathonStatus(h.start_date, h.end_date);
              return (
                <li key={h.id}>
                  <div>
                    <b>{h.name}{h.pinned && <span className="px-pin">Pinned</span>}{h.private && <span className="px-pin" title="Only admins and invited users can see this contest">Private</span>}</b>
                    <small>{[h.partner_name, formatHackathonDateRange(h.start_date, h.end_date)].filter(Boolean).join(' · ')}</small>
                  </div>
                  <span className="px-kv"><b>{h.team_count ?? 0}</b>Teams</span>
                  {h.participant_count != null && <span className="px-kv"><b>{h.participant_count}</b>People</span>}
                  <span className={`jx-st ${STATUS_CLASS[st.status]}`}><i></i>{st.label}</span>
                  <Link className="jx-a" to={hackathonPath(h)}>{student ? 'Open' : 'Manage'}</Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="jx-empty">No contests are running right now. New ones appear here as soon as they open.</p>
        )}
      </section>
      <p className="jx-help">Questions? Write to <a href="mailto:contactus@zetheta.com">contactus@zetheta.com</a></p>
    </PortalMain>
  );
}
