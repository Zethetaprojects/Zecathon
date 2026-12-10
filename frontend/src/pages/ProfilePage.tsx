import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { authApi } from '../api/auth';
import { gamesApi } from '../api/games';
import { useAuth } from '../hooks/useAuth';
import { PlayerGames } from '../types';
import { formatError } from '../utils/formatError';
import PageLayout from '../components/PageLayout';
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

  return (
    <PageLayout className="px-4 py-8 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto">
        <div className="glass-panel p-6 sm:p-8 mb-6 flex flex-col sm:flex-row sm:items-center gap-6">
          <div className="flex-1 min-w-0">
            <p className="text-[10px] uppercase tracking-widest text-slate-500 mb-1">Profile</p>
            <h1 className="font-pixel text-lg sm:text-xl text-white leading-snug truncate">{user.display_name || user.username}</h1>
            <p className="text-sm text-slate-400 mt-2">
              @{user.username} · {user.email} · {ROLE_LABEL[user.role] ?? user.role}
              {' · '}joined {new Date(user.created_at).toLocaleDateString(undefined, { dateStyle: 'medium' })}
            </p>
            {user.has_password && !(user.zetheta_linked && user.role === 'participant') && (
              <Link to="/change-password" className="inline-block mt-3 text-xs text-neon-cyan hover:text-white">
                Change password
              </Link>
            )}
          </div>
          <div className="sm:text-right">
            <p className="text-[10px] uppercase tracking-widest text-slate-500 mb-2">ZeTheta account</p>
            {user.zetheta_linked ? (
              <p className="text-sm text-neon-cyan">Connected</p>
            ) : zethetaEnabled ? (
              <button type="button" className="neon-btn neon-btn-primary px-4 py-2 text-xs" onClick={connect} disabled={linking}>
                {linking ? 'Opening ZeTheta…' : 'Connect ZeTheta'}
              </button>
            ) : (
              <p className="text-sm text-slate-500">Not connected</p>
            )}
          </div>
        </div>

        {error && <div className="mb-6 px-4 py-3 rounded bg-neon-pink/10 border border-neon-pink/30 text-neon-pink text-sm">{error}</div>}
        {notice && <div className="mb-6 px-4 py-3 rounded bg-neon-cyan/10 border border-neon-cyan/30 text-neon-cyan text-sm" role="status">{notice}</div>}

        <CvCard />

        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <h2 className="font-pixel text-sm text-white">Assessment games</h2>
          <p className="text-xs text-slate-500">Your best attempt counts. Only you and Zeckathon staff can see these scores.</p>
        </div>
        {!user.zetheta_linked && (
          <div className="mb-6 px-4 py-3 rounded bg-white/5 border border-white/10 text-slate-300 text-sm">
            Games use your ZeTheta login. Connect your ZeTheta account so your game scores show up here.
          </div>
        )}
        <PlayerGamesView data={games} canPlay />
      </div>
    </PageLayout>
  );
}
