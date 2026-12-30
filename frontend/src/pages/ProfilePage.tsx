import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { authApi } from '../api/auth';
import { gamesApi } from '../api/games';
import { useAuth } from '../hooks/useAuth';
import { PlayerGames } from '../types';
import { formatError } from '../utils/formatError';
import PortalMain, { roleKicker } from '../components/PortalMain';
import { initials } from '../utils/judgeDates';
import LoadingScreen from '../components/LoadingScreen';
import PlayerGamesView from '../components/PlayerGamesView';
import CvCard from '../components/CvCard';

const ROLE_LABEL: Record<string, string> = {
  superadmin: 'Superadmin', admin: 'Admin', organizer: 'Organizer', judge: 'Judge',
  participant: 'Participant', employer: 'Employer',
};

export default function ProfilePage() {
  const { user, refresh } = useAuth();
  const [params, setParams] = useSearchParams();
  const [games, setGames] = useState<PlayerGames | null>(null);
  const [zethetaEnabled, setZethetaEnabled] = useState(false);
  const [error, setError] = useState(params.get('error') || '');
  const [notice] = useState(
    params.get('linked') ? 'Your ZeTheta account is connected.'
      : params.get('password') === 'changed' ? 'Your password has been changed.' : '',
  );
  const [linking, setLinking] = useState(false);

  useEffect(() => {
    if (params.get('error') || params.get('linked') || params.get('password')) {
      setParams({}, { replace: true });
      if (params.get('linked')) refresh();
    }
    authApi.zethetaConfig().then((r) => setZethetaEnabled(r.data.enabled)).catch(() => {});
    gamesApi.mine().then((r) => setGames(r.data)).catch((err) => setError(formatError(err, 'Could not load your games')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connect = async () => {
    setLinking(true);
    setError('');
    try {
      const { data } = await authApi.zethetaLinkStart();
      window.location.href = data.url;
    } catch (err) {
      setError(formatError(err, 'Could not start connecting ZeTheta'));
      setLinking(false);
    }
  };

  if (!user || !games) return <LoadingScreen message="Loading your profile…" />;

  const name = user.display_name || user.username;
  return (
    <PortalMain kicker={roleKicker(user.role)} title="Profile" sub="Your account, CV and assessment game scores.">
      {error && <p className="jx-msg bad">{error}</p>}
      {notice && <p className="jx-msg ok" role="status">{notice}</p>}

      <section className="jx-card">
        <div className="jx-sh">
          <h3 className="flex items-center gap-3">
            <span className="db-me" style={{ padding: 0, border: 0, background: 'none' }}><i>{initials(name)}</i></span>
            {name}
          </h3>
          {user.has_password && !(user.zetheta_linked && user.role === 'participant') && (
            <Link className="jx-a" to="/change-password">Change password</Link>
          )}
        </div>
        <div className="px-acc">
          <div><small>Username</small><span>@{user.username}</span></div>
          <div><small>Email</small><span>{user.email}</span></div>
          <div><small>Role</small><span>{ROLE_LABEL[user.role] ?? user.role}</span></div>
          <div><small>Joined</small><span>{new Date(user.created_at).toLocaleDateString(undefined, { dateStyle: 'medium' })}</span></div>
          <div>
            <small>ZeTheta account</small>
            {user.zetheta_linked ? (
              <span className="jx-st ok" style={{ marginTop: 4 }}><i></i>Connected</span>
            ) : zethetaEnabled ? (
              <button type="button" className="db-btn y" style={{ marginTop: 6 }} onClick={connect} disabled={linking}>
                {linking ? 'Opening ZeTheta…' : 'Connect ZeTheta'}
              </button>
            ) : (
              <span className="jx-st off" style={{ marginTop: 4 }}><i></i>Not connected</span>
            )}
          </div>
        </div>
      </section>

      <CvCard />

      {!games.locked && (
      <section className="jx-card">
          <div className="jx-sh">
            <h3>Assessment games</h3>
            <span>Your best attempt counts. Only you and Zeckathon staff see these scores.</span>
          </div>
          {!user.zetheta_linked && (
            <p className="jx-msg ok">Games use your ZeTheta login. Connect your ZeTheta account so your game scores show up here.</p>
          )}
          <PlayerGamesView data={games} canPlay />
        </section>
      )}
    </PortalMain>
  );
}
