import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApi, DuplicateGroup, DuplicateUser } from '../api/admin';
import { formatError } from '../utils/formatError';
import PageLayout from '../components/PageLayout';
import BackButton from '../components/BackButton';
import LoadingScreen from '../components/LoadingScreen';

// Accounts that look like one person (same inbox, same name, or same email name on another
// domain), with a Merge that moves everything onto the account the admin keeps.
export default function AdminDuplicates() {
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [keepBy, setKeepBy] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ keep: DuplicateUser; remove: DuplicateUser } | null>(null);

  const load = () => {
    setLoading(true);
    adminApi
      .duplicates()
      .then((res) => setGroups(res.data))
      .catch((err) => setError(formatError(err, 'Failed to load possible duplicates')))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const merge = async (keep: DuplicateUser, remove: DuplicateUser) => {
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await adminApi.mergeUsers(keep.id, remove.id);
      const moved = Object.entries(data.moved).map(([k, v]) => `${v} ${k}`).join(', ');
      setSuccess(`${remove.username} was merged into ${keep.username}${moved ? ` (moved ${moved})` : ''}. ${remove.username} is now deactivated.`);
      load();
    } catch (err: any) {
      setError(formatError(err, 'Merge failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageLayout className="px-4 py-8 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto">
        <div className="mb-4">
          <BackButton to="/admin" label="Back to admin panel" />
        </div>
        <div className="glass-panel p-6 mb-6">
          <h1 className="font-pixel text-lg text-white text-shadow-neon mb-2">POSSIBLE DUPLICATES</h1>
          <p className="text-slate-400 text-sm">
            Accounts that may belong to the same person. Check they really are one person, pick the account to
            keep, and merge. Its team places, game scores, judge scores and messages move to the kept account,
            and the other account is deactivated, not deleted. A person in two different teams of one contest
            can't be merged until you take them out of one team.
          </p>
        </div>

        {error && <div className="mb-6 px-4 py-3 rounded bg-neon-pink/10 border border-neon-pink/30 text-neon-pink text-sm">{error}</div>}
        {success && <div className="mb-6 px-4 py-3 rounded bg-neon-cyan/10 border border-neon-cyan/30 text-neon-cyan text-sm">{success}</div>}

        {loading ? (
          <div className="py-16"><LoadingScreen message="Looking for duplicates..." /></div>
        ) : groups.length === 0 ? (
          <div className="glass-panel p-8 text-center"><p className="text-slate-300">No possible duplicates found.</p></div>
        ) : (
          <div className="space-y-4">
            {groups.map((g, gi) => {
              const keepId = keepBy[gi] ?? g.users[0].id;
              const keep = g.users.find((u) => u.id === keepId)!;
              return (
                <div key={gi} className="glass-panel p-4">
                  <p className="text-[11px] pixel-caps text-neon-yellow mb-3">{g.reason}</p>
                  <div className="overflow-x-auto">
                    <table className="m-cards w-full text-left text-sm">
                      <thead>
                        <tr className="text-[11px] pixel-caps text-slate-400 border-b border-white/10">
                          <th className="py-2 pr-3">Keep</th>
                          <th className="py-2 pr-3">Account</th>
                          <th className="py-2 pr-3">Email</th>
                          <th className="py-2 pr-3">Sign-in</th>
                          <th className="py-2 pr-3">Teams</th>
                          <th className="py-2 pr-3">Game scores</th>
                          <th className="py-2 pr-3">Joined</th>
                          <th className="py-2" />
                        </tr>
                      </thead>
                      <tbody>
                        {g.users.map((u) => (
                          <tr key={u.id} className="border-b border-white/5">
                            <td className="py-2 pr-3">
                              <input
                                type="radio"
                                name={`keep-${gi}`}
                                checked={u.id === keepId}
                                onChange={() => setKeepBy((k) => ({ ...k, [gi]: u.id }))}
                                aria-label={`Keep ${u.username}`}
                              />
                            </td>
                            <td className="py-2 pr-3 text-white">
                              {u.display_name || u.username}
                              <span className="block text-[11px] text-slate-500">#{u.id} · {u.username} · {u.role}</span>
                            </td>
                            <td className="py-2 pr-3 text-slate-300 break-all">{u.email}</td>
                            <td className="py-2 pr-3 text-slate-300">
                              {[u.zetheta_linked && 'ZeTheta', u.has_password && 'Password'].filter(Boolean).join(' + ') || '—'}
                            </td>
                            <td className="py-2 pr-3 text-slate-300">{u.teams}</td>
                            <td className="py-2 pr-3">
                              <Link to={`/admin/users/${u.id}/games`} className="text-neon-cyan hover:underline">{u.game_results}</Link>
                            </td>
                            <td className="py-2 pr-3 text-slate-400">{new Date(u.created_at).toLocaleDateString()}</td>
                            <td className="py-2 text-right">
                              {u.id !== keepId && (
                                <button
                                  disabled={busy}
                                  onClick={() => setConfirm({ keep, remove: u })}
                                  className="text-xs text-neon-pink hover:text-white transition disabled:opacity-50"
                                >
                                  Merge into {keep.username}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {confirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
            <div className="absolute inset-0 bg-black/80" onClick={() => setConfirm(null)} />
            <div className="relative glass-panel p-6 rounded-xl max-w-md w-full border border-white/10 shadow-2xl">
              <h3 className="font-pixel text-sm text-white mb-3">Merge accounts?</h3>
              <p className="text-sm text-slate-300 mb-3 leading-relaxed">
                Everything from <b>{confirm.remove.username}</b> ({confirm.remove.email}) moves to{' '}
                <b>{confirm.keep.username}</b> ({confirm.keep.email}), and {confirm.remove.username} is deactivated.
              </p>
              <p className="text-xs text-slate-400 mb-6 leading-relaxed">
                {confirm.keep.zetheta_linked && confirm.remove.zetheta_linked
                  ? `Both use ZeTheta. Afterwards the person must sign in to ZeTheta as ${confirm.keep.email}; signing in as ${confirm.remove.email} shows them which account to use.`
                  : 'Only one ZeTheta sign-in is involved, so the person keeps signing in the way they do now.'}{' '}
                This can't be undone from the admin panel.
              </p>
              <div className="flex justify-end gap-3">
                <button onClick={() => setConfirm(null)} className="px-4 py-2 rounded-lg text-sm text-slate-300 hover:text-white hover:bg-white/5 transition">
                  Cancel
                </button>
                <button
                  onClick={() => {
                    merge(confirm.keep, confirm.remove);
                    setConfirm(null);
                  }}
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-neon-pink hover:bg-neon-pink/90 text-white shadow-neon-pink transition"
                >
                  Merge
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </PageLayout>
  );
}
