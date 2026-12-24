import { useEffect, useState } from 'react';
import { gamesApi } from '../api/games';
import { GameAdmin } from '../types';
import { formatError } from '../utils/formatError';
import PageLayout from '../components/PageLayout';
import BackButton from '../components/BackButton';
import LoadingScreen from '../components/LoadingScreen';
import { scoringSentence } from '../components/GameScoring';

type Draft = {
  play_url: string; guest_url: string; zetheta_client_id: string; launch_url: string; events_url: string;
  score_facets: string; scoring_note: string; name: string; skills: string; description: string; is_active: boolean;
  /** JSON list of the round settings the game's events API accepts; empty = not declared. */
  event_options: string;
};
type KeyKind = 'api' | 'events';

const draftOf = (g: GameAdmin): Draft => ({
  play_url: g.play_url ?? '', guest_url: g.guest_url ?? '', zetheta_client_id: g.zetheta_client_id ?? '', launch_url: g.launch_url ?? '',
  events_url: g.events_url ?? '', score_facets: (g.score_facets ?? []).join(', '), scoring_note: g.scoring_note ?? '', name: g.name,
  skills: g.skills ?? '', description: g.description ?? '', is_active: g.is_active,
  event_options: g.event_options ? JSON.stringify(g.event_options, null, 1) : '',
});

const KEYS: Record<KeyKind, { label: string; prefix: string; replaceWarning: string }> = {
  api: {
    label: 'API key for reporting hackathon scores', prefix: 'zkg_',
    replaceWarning: 'The game stops working with the old key until it switches to the new one.',
  },
  events: {
    label: 'Events key (Zeckathon uses it to create rounds on the game)', prefix: 'zkp_',
    replaceWarning: 'Launches fail until the game adds the new key.',
  },
};

/** Staff: where each game lives and which ZeTheta client id its results arrive under. */
export default function AdminGames() {
  const [games, setGames] = useState<GameAdmin[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // A newly issued key, shown once.
  const [newKey, setNewKey] = useState<{ slug: string; kind: KeyKind; key: string } | null>(null);

  const issueKey = async (g: GameAdmin, kind: KeyKind) => {
    const hint = kind === 'api' ? g.api_key_hint : g.events_key_hint;
    if (hint && !window.confirm(`Replace ${g.name}'s ${kind === 'api' ? 'API' : 'events'} key? ${KEYS[kind].replaceWarning}`)) return;
    setBusy(g.slug);
    setError('');
    try {
      if (kind === 'api') {
        const { data } = await gamesApi.issueApiKey(g.slug);
        setNewKey({ slug: g.slug, kind, key: data.api_key });
        setGames((gs) => gs!.map((x) => (x.slug === g.slug ? { ...x, api_key_hint: data.hint } : x)));
      } else {
        const { data } = await gamesApi.issueEventsKey(g.slug);
        setNewKey({ slug: g.slug, kind, key: data.events_key });
        setGames((gs) => gs!.map((x) => (x.slug === g.slug ? { ...x, events_key_hint: data.hint } : x)));
      }
    } catch (err) {
      setError(formatError(err, 'Could not issue a key'));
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
      const { score_facets, event_options, ...rest } = drafts[slug];
      const facets = score_facets.split(/[\s,]+/).filter(Boolean);
      let options = null;
      if (event_options.trim()) {
        try {
          options = JSON.parse(event_options);
        } catch {
          throw new Error('Round settings must be valid JSON, e.g. [{"key": "timeLimitSeconds", "label": "Time per match (seconds)", "min": 60, "max": 600, "default": 300}]');
        }
      }
      const { data } = await gamesApi.adminUpdate(slug, { ...rest, score_facets: facets, event_options: options });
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
                  <label className="text-xs text-slate-400 sm:col-span-2">Events API URL{' '}
                    <span className="text-slate-500">(only for games that need each round created on their side first; empty = not needed)</span>
                    <input className="w-full rounded px-3 py-2 neon-input mt-1" placeholder="https://game.example/api/events/external" value={d.events_url} onChange={(e) => set(g.slug, { events_url: e.target.value })} />
                  </label>
                  <label className="text-xs text-slate-400 sm:col-span-2">Round settings the events API accepts{' '}
                    <span className="text-slate-500">(JSON list; organisers set these per round and they are sent as <code>config</code>. Empty = not declared: only <code>maxAttemptsPerPlayer</code> is sent, for first-attempt rounds. Once declared, only listed keys are sent; add <code>{'{"key": "maxAttemptsPerPlayer"}'}</code> to keep that one)</span>
                    <textarea rows={3} className="w-full rounded px-3 py-2 neon-input mt-1 font-mono text-xs"
                      placeholder='[{"key": "timeLimitSeconds", "label": "Time per match (seconds)", "min": 60, "max": 600, "default": 300}]'
                      value={d.event_options} onChange={(e) => set(g.slug, { event_options: e.target.value })} />
                  </label>
                  <label className="text-xs text-slate-400 sm:col-span-2">Score from facets{' '}
                    <span className="text-slate-500">(comma-separated facet names; their average is the round score. Empty = use the score the game reports)</span>
                    <input className="w-full rounded px-3 py-2 neon-input mt-1 font-mono" placeholder="fluidReasoning, p2Accuracy" value={d.score_facets} onChange={(e) => set(g.slug, { score_facets: e.target.value })} />
                  </label>
                  <label className="text-xs text-slate-400 sm:col-span-2">How the game scores a run{' '}
                    <span className="text-slate-500">(shown to players on hackathon pages, leaderboards and the game page; what the game measures and what counts)</span>
                    <textarea rows={2} maxLength={1000} className="w-full rounded px-3 py-2 neon-input mt-1" placeholder="Five puzzles that test reasoning, memory and attention."
                      value={d.scoring_note} onChange={(e) => set(g.slug, { scoring_note: e.target.value })} />
                    <span className="block mt-1 text-slate-500">
                      Players also see:{' '}
                      <span className="text-slate-300">
                        {scoringSentence({
                          method: d.score_facets.trim() ? 'facets' : 'score',
                          facets: d.score_facets.split(/[\s,]+/).filter(Boolean).map((k) => ({ key: k, label: k.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ') })),
                        })}
                      </span>
                    </span>
                  </label>
                  {(['api', 'events'] as KeyKind[]).map((kind) => {
                    const hint = kind === 'api' ? g.api_key_hint : g.events_key_hint;
                    return (
                      <div key={kind} className="text-xs text-slate-400 sm:col-span-2 flex flex-wrap items-center justify-between gap-2 p-3 rounded border border-white/10 bg-black/20">
                        <span>
                          {KEYS[kind].label}:{' '}
                          {hint ? <span className="font-mono text-slate-200">{KEYS[kind].prefix}…{hint}</span> : <span className="text-slate-500">none yet</span>}
                        </span>
                        <button type="button" className="px-3 py-1 rounded border border-neon-cyan/40 text-neon-cyan hover:bg-neon-cyan/10" disabled={busy === g.slug} onClick={() => issueKey(g, kind)}>
                          {hint ? 'Replace key' : 'Create key'}
                        </button>
                        {newKey?.slug === g.slug && newKey.kind === kind && (
                          <div className="w-full mt-2 p-3 rounded border border-neon-yellow/40 bg-neon-yellow/5 text-neon-yellow">
                            <p className="mb-1">Copy this now and send it to the game's developer privately. It won't be shown again.</p>
                            <code className="block break-all font-mono text-slate-100 select-all">{newKey.key}</code>
                          </div>
                        )}
                      </div>
                    );
                  })}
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
