import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { gamesApi } from '../api/games';
import { GameAttempt, PlayerGames } from '../types';
import { formatError } from '../utils/formatError';
import { useConfirm } from '../hooks/useConfirm';
import PageLayout from '../components/PageLayout';
import BackButton from '../components/BackButton';
import LoadingScreen from '../components/LoadingScreen';
import PlayerGamesView from '../components/PlayerGamesView';

/** Staff: one user's game scores, with void/restore for suspicious attempts. */
export default function AdminUserGames() {
  const { id } = useParams<{ id: string }>();
  const confirm = useConfirm();
  const [data, setData] = useState<PlayerGames | null>(null);
  const [error, setError] = useState('');

  const load = () => gamesApi.forUser(Number(id)).then((r) => setData(r.data))
    .catch((err) => setError(formatError(err, 'Could not load scores')));
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);

  const onVoid = async (a: GameAttempt) => {
    const voiding = !a.voided;
    const ok = await confirm({
      title: voiding ? 'Void this attempt?' : 'Restore this attempt?',
      message: voiding
        ? 'It stays in the history but no longer counts towards best scores or hackathons.'
        : 'It will count again towards best scores and hackathons.',
      confirmLabel: voiding ? 'Void' : 'Restore',
      tone: voiding ? 'danger' : undefined,
    });
    if (!ok) return;
    try {
      await gamesApi.voidAttempt(a.id, voiding);
      await load();
    } catch (err) {
      setError(formatError(err, 'Could not update the attempt'));
    }
  };

  if (!data && !error) return <LoadingScreen message="Loading scores…" />;
  return (
    <PageLayout className="px-4 py-8 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto">
        <div className="mb-4"><BackButton to="/admin" label="Admin" /></div>
        {error && <div className="mb-6 px-4 py-3 rounded bg-neon-pink/10 border border-neon-pink/30 text-neon-pink text-sm">{error}</div>}
        {data && (
          <>
            <div className="glass-panel p-6 mb-6">
              <h1 className="font-pixel text-lg text-white">@{data.username} · game scores</h1>
              <p className="text-sm text-slate-400 mt-2">
                {data.zetheta_linked ? 'ZeTheta connected.' : 'No ZeTheta account connected, so no game results can be matched yet.'}
              </p>
            </div>
            <PlayerGamesView data={data} onVoid={onVoid} />
          </>
        )}
      </div>
    </PageLayout>
  );
}
