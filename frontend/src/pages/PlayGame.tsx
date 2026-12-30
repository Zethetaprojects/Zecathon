import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { authApi } from '../api/auth';
import { gamesApi } from '../api/games';
import { useAuth } from '../hooks/useAuth';
import { Game } from '../types';
import { formatError } from '../utils/formatError';
import PageLayout from '../components/PageLayout';
import LoadingScreen from '../components/LoadingScreen';
import { scoringSentence } from '../components/GameScoring';

/**
 * Hand-off to a game's own site. The game signs the player in with ZeTheta (usually
 * instantly, since they already have a ZeTheta session) and reports results to ZeTheta,
 * which forwards them to us. Scores only reach the player's profile when their
 * Zeckathon account is connected to the same ZeTheta account.
 */
export default function PlayGame() {
  const { slug } = useParams<{ slug: string }>();
  const { user, loading } = useAuth();
  const [game, setGame] = useState<Game | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [linking, setLinking] = useState(false);
  const [access, setAccess] = useState<{ open: boolean; opens_at: string } | null>(null);

  useEffect(() => {
    if (loading) return;
    gamesApi.access().then((r) => setAccess(r.data)).catch(() => setAccess({ open: true, opens_at: '' }));
  }, [loading, user?.id]);

  useEffect(() => {
    gamesApi.list()
      .then((r) => setGame(r.data.find((g) => g.slug === slug) ?? null))
      .catch((err) => setError(formatError(err, 'Could not load the game')));
  }, [slug]);

  // Connected players go straight to the game.
  useEffect(() => {
    if (game?.available && game.play_url && user?.zetheta_linked) window.location.assign(game.play_url);
  }, [game, user]);

  const connect = async () => {
    setLinking(true);
    try {
      const { data } = await authApi.zethetaLinkStart();
      window.location.href = data.url;
    } catch (err) {
      setError(formatError(err, 'Could not start connecting ZeTheta'));
      setLinking(false);
    }
  };

  if ((game === undefined && !error) || loading || !access) return <LoadingScreen message="Loading game…" />;
  if (game?.available && user?.zetheta_linked) return <LoadingScreen message={`Opening ${game.name}…`} />;

  return (
    <PageLayout className="px-4 py-16">
      <div className="max-w-lg mx-auto glass-panel p-8 text-center">
        {error ? (
          <p className="text-sm text-neon-pink mb-6">{error}</p>
        ) : !game ? (
          <>
            <h1 className="font-pixel text-lg text-white mb-3">Game not found</h1>
            <p className="text-sm text-slate-400 mb-6">That game doesn't exist or has been retired.</p>
          </>
        ) : !access.open ? (
          <>
            <h1 className="font-pixel text-lg text-white mb-3">{game.name}</h1>
            {game.skills && <p className="text-xs text-slate-500 mb-3">{game.skills}</p>}
            <p className="text-sm text-slate-300 mb-6">
              The games open on {new Date(access.opens_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })}, when the contest starts.
            </p>
            <Link to="/hackathons" className="neon-btn neon-btn-primary px-5 py-2">See the contests</Link>
          </>
        ) : !game.available ? (
          <>
            <h1 className="font-pixel text-lg text-white mb-3">{game.name}</h1>
            {game.skills && <p className="text-xs text-slate-500 mb-3">{game.skills}</p>}
            <p className="text-sm text-slate-300 mb-6">Coming soon. We'll open it here as soon as it launches.</p>
          </>
        ) : (
          <>
            <h1 className="font-pixel text-lg text-white mb-3">{game.name}</h1>
            <div className="text-left mb-5 rounded border border-white/10 bg-black/20 p-3">
              <p className="text-[10px] uppercase tracking-widest text-slate-400 mb-1">How it's scored</p>
              {game.scoring?.note && <p className="text-xs text-slate-300 whitespace-pre-line">{game.scoring.note}</p>}
              <p className="text-xs text-slate-300 mt-0.5">{scoringSentence(game.scoring)} Your best attempt is the one that counts.</p>
            </div>
            <p className="text-sm text-slate-300 mb-6 leading-relaxed">
              {user
                ? 'Connect your ZeTheta account so your score shows on your Zeckathon profile, or just play.'
                : 'Play now, or log in first so your score is saved to your Zeckathon profile.'}
            </p>
            <div className="flex flex-wrap gap-3 justify-center mb-4">
              {game.guest_url ? (
                <a href={game.guest_url} className="neon-btn neon-btn-primary px-5 py-2">Play as guest</a>
              ) : (
                <a href={game.play_url!} className="neon-btn neon-btn-primary px-5 py-2">Play (sign in on the game)</a>
              )}
              {user ? (
                <button type="button" className="neon-btn px-5 py-2" onClick={connect} disabled={linking}>
                  {linking ? 'Opening ZeTheta…' : 'Connect ZeTheta to save score'}
                </button>
              ) : (
                <Link to={`/login?next=${encodeURIComponent(`/play/${game.slug}`)}`} className="neon-btn px-5 py-2">
                  Log in to save score
                </Link>
              )}
            </div>
            <p className="text-xs text-slate-500 mb-4">
              {game.guest_url
                ? 'Guest scores stay on the game and are not saved to Zeckathon.'
                : 'This game has no guest mode: it asks you to sign in with ZeTheta. Scores are saved to Zeckathon only when your account is connected.'}
            </p>
          </>
        )}
        {user ? (
          <Link to="/profile" className="text-xs text-neon-cyan">← My game scores</Link>
        ) : (
          <Link to="/#games" className="text-xs text-neon-cyan">← All games</Link>
        )}
      </div>
    </PageLayout>
  );
}
