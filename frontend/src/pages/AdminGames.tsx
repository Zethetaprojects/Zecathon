import { useEffect, useState } from 'react';
import { gamesApi } from '../api/games';
import { GameAdmin } from '../types';
import { formatError } from '../utils/formatError';
import PageLayout from '../components/PageLayout';
import BackButton from '../components/BackButton';
import LoadingScreen from '../components/LoadingScreen';

type Draft = { play_url: string; guest_url: string; zetheta_client_id: string; launch_url: string; name: string; skills: string; description: string; is_active: boolean };

const draftOf = (g: GameAdmin): Draft => ({
  play_url: g.play_url ?? '', guest_url: g.guest_url ?? '', zetheta_client_id: g.zetheta_client_id ?? '', launch_url: g.launch_url ?? '', name: g.name,
  skills: g.skills ?? '', description: g.description ?? '', is_active: g.is_active,
});

/** Staff: where each game lives and which ZeTheta client id its results arrive under. */
export default function AdminGames() {
  const [games, setGames] = useState<GameAdmin[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // A newly issued API key, shown once.
  const [newKey, setNewKey] = useState<{ slug: string; key: string } | null>(null);

  const issueKey = async (g: GameAdmin) => {
    if (g.api_key_hint && !window.confirm(`Replace ${g.name}'s API key? The game stops working with the old key until it switches to the new one.`)) return;
    setBusy(g.slug);
    setError('');
    try {
      const { data } = await gamesApi.issueApiKey(g.slug);
      setNewKey({ slug: g.slug, key: data.api_key });
      setGames((gs) => gs!.map((x) => (x.slug === g.slug ? { ...x, api_key_hint: data.hint } : x)));
    } catch (err) {
      setError(formatError(err, 'Could not issue an API key'));
    } finally {
      setBusy('');
    }
  };

  useEffect(() => {
    gamesApi.adminList()
      .then((r) => {
        setGames(r.data);
        setDrafts(Object.fromEntries(r.data.map((g) => [g.slug, draftOf(g)])));
      })
      .catch((err) => setError(formatError(err, 'Could not load games')));
  }, []);

  const save = async (slug: string) => {
    setBusy(slug);
    setError('');
    try {
      const { data } = await gamesApi.adminUpdate(slug, drafts[slug]);
      setGames((gs) => gs!.map((g) => (g.slug === slug ? data : g)));
      setDrafts((d) => ({ ...d, [slug]: draftOf(data) }));
      setNotice(`${data.name} saved.`);
      window.setTimeout(() => setNotice(''), 3000);
    } catch (err) {
      setError(formatError(err, 'Could not save'));
    } finally {
      setBusy('');
    }
  };

  const set = (slug: string, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [slug]: { ...d[slug], ...patch } }));

  if (!games && !error) return <LoadingScreen message="Loading games…" />;

  return (
    <PageLayout className="px-4 py-8 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto">
        <div className="mb-4"><BackButton to="/admin" label="Admin" /></div>
        <div className="glass-panel p-6 sm:p-8 mb-6">
          <h1 className="font-pixel text-lg text-white mb-2">Assessment games</h1>
          <p className="text-sm text-slate-400 leading-relaxed">
            A game is playable once it has a play URL. Results arrive from ZeTheta and are matched to a game by its
            ZeTheta client id (the <code>zt_…</code> id the game signs in with). Results that arrive before a game is
            mapped are kept and count as soon as you add the id.
          </p>
        </div>
        {error && <div className="mb-6 px-4 py-3 rounded bg-neon-pink/10 border border-neon-pink/30 text-neon-pink text-sm">{error}</div>}
        {notice && <div className="mb-6 px-4 py-3 rounded bg-neon-cyan/10 border border-neon-cyan/30 text-neon-cyan text-sm" role="status">{notice}</div>}
        <div className="space-y-4">
          {games?.map((g) => {
            const d = drafts[g.slug];
            return (
              <div key={g.slug} className="glass-panel p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <p className="font-pixel text-sm text-white">{g.name} <span className="text-[11px] text-slate-500 font-mono">{g.slug}</span></p>
                  <span className={`text-xs ${g.available ? 'text-neon-cyan' : 'text-slate-500'}`}>{g.available ? 'Live' : 'Coming soon'}</span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs text-slate-400">Play URL
                    <input className="w-full rounded px-3 py-2 neon-input mt-1" placeholder="https://…" value={d.play_url} onChange={(e) => set(g.slug, { play_url: e.target.value })} />
                  </label>
                  <label className="text-xs text-slate-400">Guest URL <span className="text-slate-500">("Play without saving"; empty = no guest mode)</span>
                    <input className="w-full rounded px-3 py-2 neon-input mt-1" placeholder="https://…" value={d.guest_url} onChange={(e) => set(g.slug, { guest_url: e.target.value })} />
                  </label>
                  <label className="text-xs text-slate-400">ZeTheta client id
                    <input className="w-full rounded px-3 py-2 neon-input mt-1 font-mono" placeholder="zt_…" value={d.zetheta_client_id} onChange={(e) => set(g.slug, { zetheta_client_id: e.target.value })} />
                  </label>
                  <label className="text-xs text-slate-400 sm:col-span-2">Hackathon launch URL{' '}
                    <span className="text-slate-500">(game rounds send players here with <code>?token=</code>; empty = players sign in with ZeTheta instead)</span>
                    <input className="w-full rounded px-3 py-2 neon-input mt-1" placeholder="https://game.example/auth/login" value={d.launch_url} onChange={(e) => set(g.slug, { launch_url: e.target.value })} />
                  </label>
                  <div className="text-xs text-slate-400 sm:col-span-2 flex flex-wrap items-center justify-between gap-2 p-3 rounded border border-white/10 bg-black/20">
                    <span>
                      API key for reporting hackathon scores:{' '}
                      {g.api_key_hint ? <span className="font-mono text-slate-200">zkg_…{g.api_key_hint}</span> : <span className="text-slate-500">none yet</span>}
                    </span>
                    <button type="button" className="px-3 py-1 rounded border border-neon-cyan/40 text-neon-cyan hover:bg-neon-cyan/10" disabled={busy === g.slug} onClick={() => issueKey(g)}>
                      {g.api_key_hint ? 'Replace key' : 'Create key'}
                    </button>
                    {newKey?.slug === g.slug && (
                      <div className="w-full mt-2 p-3 rounded border border-neon-yellow/40 bg-neon-yellow/5 text-neon-yellow">
                        <p className="mb-1">Copy this now and send it to the game's developer privately. It won't be shown again.</p>
                        <code className="block break-all font-mono text-slate-100 select-all">{newKey.key}</code>
                      </div>
                    )}
                  </div>
                  <label className="text-xs text-slate-400">Name
                    <input className="w-full rounded px-3 py-2 neon-input mt-1" value={d.name} onChange={(e) => set(g.slug, { name: e.target.value })} />
                  </label>
                  <label className="text-xs text-slate-400">Tests
                    <input className="w-full rounded px-3 py-2 neon-input mt-1" value={d.skills} onChange={(e) => set(g.slug, { skills: e.target.value })} />
                  </label>
                  <label className="text-xs text-slate-400 sm:col-span-2">Description
                    <input className="w-full rounded px-3 py-2 neon-input mt-1" value={d.description} onChange={(e) => set(g.slug, { description: e.target.value })} />
                  </label>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
                  <label className="text-xs text-slate-300 flex items-center gap-2">
                    <input type="checkbox" checked={d.is_active} onChange={(e) => set(g.slug, { is_active: e.target.checked })} /> Shown on the site
                  </label>
                  <button type="button" className="neon-btn neon-btn-primary px-4 py-1.5 text-xs" disabled={busy === g.slug} onClick={() => save(g.slug)}>
                    {busy === g.slug ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </PageLayout>
  );
}
