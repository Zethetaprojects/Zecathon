import { useEffect, useState } from 'react';
import { supportApi } from '../api/support';
import { SupportMessage } from '../types';
import { formatError } from '../utils/formatError';
import PageLayout from '../components/PageLayout';
import BackButton from '../components/BackButton';
import LoadingScreen from '../components/LoadingScreen';

/** Staff inbox for the Support page's "Send a message" form. */
export default function AdminSupport() {
  const [messages, setMessages] = useState<SupportMessage[] | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setMessages(null);
    supportApi.list(showResolved)
      .then((r) => setMessages(r.data))
      .catch((err) => { setMessages([]); setError(formatError(err, 'Could not load messages')); });
  }, [showResolved]);

  const toggle = async (m: SupportMessage) => {
    try {
      const { data } = await supportApi.resolve(m.id, !m.resolved);
      setMessages((ms) => (showResolved ? ms!.map((x) => (x.id === m.id ? data : x)) : ms!.filter((x) => x.id !== m.id)));
    } catch (err) {
      setError(formatError(err, 'Could not update'));
    }
  };

  return (
    <PageLayout className="px-4 py-8 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto">
        <div className="mb-4"><BackButton to="/admin" label="Admin" /></div>
        <div className="glass-panel p-6 sm:p-8 mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-pixel text-lg text-white">Support messages</h1>
          <label className="text-xs text-slate-300 flex items-center gap-2">
            <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} /> Show resolved
          </label>
        </div>
        {error && <div className="mb-6 px-4 py-3 rounded bg-neon-pink/10 border border-neon-pink/30 text-neon-pink text-sm">{error}</div>}
        {messages === null ? (
          <LoadingScreen message="Loading messages…" />
        ) : messages.length === 0 ? (
          <p className="glass-panel p-6 text-sm text-slate-400">No open messages.</p>
        ) : (
          <div className="space-y-3">
            {messages.map((m) => (
              <div key={m.id} className={`glass-panel p-5 ${m.resolved ? 'opacity-60' : ''}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <a href={`mailto:${m.email}`} className="text-sm text-neon-cyan">{m.email}</a>
                  <span className="text-xs text-slate-500">
                    {new Date(m.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                    {m.user_id ? ' · signed in' : ''}
                  </span>
                </div>
                <p className="text-sm text-slate-200 whitespace-pre-wrap mb-3">{m.message}</p>
                <button type="button" className="neon-btn px-3 py-1 text-xs" onClick={() => toggle(m)}>
                  {m.resolved ? 'Reopen' : 'Mark resolved'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </PageLayout>
  );
}
