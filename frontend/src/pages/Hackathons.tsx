import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { hackathonsApi } from '../api/hackathons';
import { Hackathon } from '../types';
import { formatError } from '../utils/formatError';
import { useConfirm } from '../hooks/useConfirm';
import { isManagerRole } from '../utils/role';
import { useAuth } from '../hooks/useAuth';
import { getHackathonStatus, formatHackathonDateRange, getCountdownTarget, hackathonPath } from '../utils/hackathon';
import PartnerBadge from '../components/PartnerBadge';
import Countdown from '../components/Countdown';
import PortalMain, { roleKicker } from '../components/PortalMain';
import Icon from '../components/Icon';
import LoadingScreen from '../components/LoadingScreen';

function EmptyState({ canCreate }: { canCreate: boolean }) {
  return (
    <div
      className="glass-panel p-10 sm:p-16 text-center micro-lift cursor-pointer"
    >
      <div className="w-24 h-24 mx-auto mb-6 rounded-full bg-neon-cyan/10 border border-neon-cyan/20 flex items-center justify-center">
        <svg className="w-12 h-12 text-neon-cyan" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19.428 15.428a2 2 0 00-1.022-.547l-2.384-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
        </svg>
      </div>
      <h2 className="font-pixel text-xs text-white text-shadow-neon mb-3">NO ARENAS YET</h2>
      <p className="text-slate-300 text-sm max-w-md mx-auto mb-6">
        {canCreate
          ? 'The arena is quiet. Launch the first hackathon and invite teams to compete.'
          : 'No hackathons are live right now. Check back soon or wait for an organiser to open an arena.'}
      </p>
      {canCreate && (
        <Link to="/hackathons/new" className="px-6 py-3 rounded neon-btn neon-btn-cyan text-xs micro-lift micro-pop">
          + Create hackathon
        </Link>
      )}
    </div>
  );
}

const statusStyles = {
  upcoming: 'bg-neon-purple/10 text-neon-purple border-neon-purple/20',
  open: 'bg-neon-cyan/10 text-neon-cyan border-neon-cyan/20',
  ended: 'bg-neon-pink/10 text-neon-pink border-neon-pink/20',
};

function resolveBannerUrl(path?: string | null) {
  if (!path) return null;
  if (path.startsWith('http')) return path;
  return path.startsWith('/') ? path : `/uploads/${path.split('/').pop()}`;
}

type CardProps = {
  h: Hackathon;
  canPin: boolean;
  canDelete: boolean;
  pinning: number | null;
  deleting: Record<number, boolean>;
  togglePin: (h: Hackathon) => void;
  handleDelete: (id: number) => void;
};

/** Students and employers: a contest card with its banner. */
function ContestCard({ h, canPin, canDelete, pinning, deleting, togglePin, handleDelete }: CardProps) {
  const status = getHackathonStatus(h.start_date, h.end_date);
  const { target, label } = getCountdownTarget(h.start_date, h.end_date);
  const bannerUrl = resolveBannerUrl(h.banner_path);
  return (
    <Link
      to={hackathonPath(h)}
      className="group glass-panel block border-l-4 border-neon-cyan/40 hover:border-neon-cyan transition-all duration-300 hover:-translate-y-1 hover:shadow-neon-cyan micro-lift overflow-hidden"
    >
      {/* Banner */}
      <div className="relative h-32 sm:h-40 bg-gradient-to-br from-space-900 to-slate-900 overflow-hidden">
        {bannerUrl ? (
          <img
            src={bannerUrl}
            alt={`${h.name} banner`}
            className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-slate-600">
            <svg className="w-12 h-12 opacity-30" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </div>
        )}
        {h.pinned && (
          <div className="absolute top-3 left-3">
            <span className="px-2 py-1 rounded text-[10px] border uppercase tracking-wider bg-neon-yellow/10 text-neon-yellow border-neon-yellow/40">
              Pinned
            </span>
          </div>
        )}
        <div className="absolute top-3 right-3">
          <span className={`px-2 py-1 rounded text-[10px] border uppercase tracking-wider ${statusStyles[status.status]}`}>
            {status.label}
          </span>
        </div>
      </div>

      <div className="p-6">
        {h.partner_name && (
          <div className="mb-3">
            <PartnerBadge hackathon={h} />
          </div>
        )}
        <div className="flex items-start justify-between gap-4 mb-3">
          <h2 className="font-pixel text-xs text-white group-hover:text-neon-cyan transition">
            {h.name}
          </h2>
        </div>
        <p className="text-slate-300 text-sm line-clamp-2 mb-4">
          {h.description || 'No description provided.'}
        </p>
        <div className={`grid ${h.participant_count != null ? 'grid-cols-3' : 'grid-cols-2'} gap-3 text-xs text-slate-400 mb-4`}>
          <div className="glass-panel px-3 py-2">
            <span className="block text-[10px] text-slate-500 uppercase tracking-wider">Problems</span>
            <span className="text-white font-semibold">{h.problem_statement_count ?? 0}</span>
          </div>
          <div className="glass-panel px-3 py-2">
            <span className="block text-[10px] text-slate-500 uppercase tracking-wider">Teams</span>
            <span className="text-white font-semibold">{h.team_count ?? 0}</span>
          </div>
          {h.participant_count != null && (
            <div className="glass-panel px-3 py-2">
              <span className="block text-[10px] text-slate-500 uppercase tracking-wider">People</span>
              <span className="text-white font-semibold">{h.participant_count}</span>
            </div>
          )}
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="text-slate-400">
            {status.status === 'ended' ? (
              <span className="text-slate-500">{formatHackathonDateRange(h.start_date, h.end_date)}</span>
            ) : (
              <Countdown targetDate={target} label={label} className="text-neon-cyan font-mono" />
            )}
          </div>
          <div className="flex items-center gap-3">
            {canPin && (
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  togglePin(h);
                }}
                disabled={pinning === h.id}
                title={h.pinned ? 'Unpin from the top of the list' : 'Pin to the top of the hackathon lists (here and on the home page)'}
                className="text-neon-yellow hover:text-white transition disabled:opacity-50"
              >
                {h.pinned ? 'Unpin' : 'Pin to top'}
              </button>
            )}
            {canDelete && (
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleDelete(h.id);
                }}
                disabled={deleting[h.id]}
                className="text-neon-pink hover:text-white transition disabled:opacity-50"
                title="Delete hackathon"
              >
                {deleting[h.id] ? '...' : 'Delete'}
              </button>
            )}
            <span className="text-neon-cyan group-hover:translate-x-1 transition transform">
              View arena →
            </span>
          </div>
        </div>
        <div className="mt-3 text-[10px] text-slate-500">
          {formatHackathonDateRange(h.start_date, h.end_date)}
        </div>
      </div>
    </Link>
  );
}

type Tab = 'live' | 'past' | 'all';
const STATUS_CLASS = { open: 'ok', upcoming: 'wait', ended: 'off' } as const;

/** Staff (admins, organisers, judges): a calm contest card with its numbers and actions. */
function StaffCard({ h, canPin, canDelete, pinning, deleting, togglePin, handleDelete }: CardProps) {
  const st = getHackathonStatus(h.start_date, h.end_date);
  const { target, label } = getCountdownTarget(h.start_date, h.end_date);
  const bannerUrl = resolveBannerUrl(h.banner_path);
  const path = hackathonPath(h);
  return (
    <article className={`sc-card${h.pinned ? ' pinned' : ''}`}>
      <Link to={path} className="sc-ban" tabIndex={-1} aria-hidden="true">
        {bannerUrl ? <img src={bannerUrl} alt="" loading="lazy" /> : <span className="sc-mono">{h.name.trim().charAt(0).toUpperCase()}</span>}
        <span className="sc-tags">
          {h.pinned && <span className="px-pin">Pinned</span>}
          {h.private && <span className="px-pin sc-priv" title="Only admins and invited users can see this contest">Private</span>}
        </span>
        <span className={`jx-st ${STATUS_CLASS[st.status]}`}><i></i>{st.label}</span>
      </Link>
      <div className="sc-body">
        <h2><Link to={path}>{h.name}</Link></h2>
        <p className="sc-meta">{[h.partner_name, formatHackathonDateRange(h.start_date, h.end_date)].filter(Boolean).join(' · ')}</p>
        {st.status !== 'ended' && <Countdown targetDate={target} label={label} className="sc-cd" />}
        <div className="sc-kv">
          <span><b>{h.problem_statement_count ?? 0}</b>Problems</span>
          <span><b>{h.team_count ?? 0}</b>Teams</span>
          {h.participant_count != null && <span><b>{h.participant_count}</b>People</span>}
        </div>
      </div>
      <footer className="sc-foot px-acts">
        {canPin && (
          <button type="button" className="pin" disabled={pinning === h.id} onClick={() => togglePin(h)}
            title={h.pinned ? 'Unpin from the top of the list' : 'Pin to the top of the hackathon lists (here and on the home page)'}>
            {h.pinned ? 'Unpin' : 'Pin'}
          </button>
        )}
        {canDelete && (
          <button type="button" className="del" disabled={deleting[h.id]} onClick={() => handleDelete(h.id)}>
            {deleting[h.id] ? '…' : 'Delete'}
          </button>
        )}
        <Link className="jx-a" to={path}>Open</Link>
      </footer>
    </article>
  );
}

export default function Hackathons() {
  const [hackathons, setHackathons] = useState<Hackathon[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState<Record<number, boolean>>({});
  const { user, can } = useAuth();
  const confirm = useConfirm();
  const canCreate = can('create_hackathon');
  const canDelete = isManagerRole(user?.role) && can('delete_hackathon');
  const canPin = user?.role === 'superadmin' || user?.role === 'admin';
  const [pinning, setPinning] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>('live');
  const [query, setQuery] = useState('');

  // Pinned first (latest pin first, as the server sends them), the rest keep their order.
  const togglePin = async (h: Hackathon) => {
    setPinning(h.id);
    setError('');
    try {
      await hackathonsApi.pin(h.id, !h.pinned);
      const { data } = await hackathonsApi.list();
      setHackathons(data);
    } catch (err: any) {
      setError(formatError(err, 'Could not change the pin'));
    } finally {
      setPinning(null);
    }
  };

  useEffect(() => {
    hackathonsApi
      .list()
      .then((res) => setHackathons(res.data))
      .catch((err) => setError(formatError(err, 'Failed to load hackathons')))
      .finally(() => setLoading(false));
  }, []);

  const handleDelete = async (id: number) => {
    const target = hackathons.find((h) => h.id === id);
    const ok = await confirm({
      title: 'Delete this hackathon?',
      message: (
        <>
          <span className="text-white">{target?.name}</span> and all its problem statements, teams, submissions, evaluations, and
          reports will be permanently deleted. This cannot be undone.
        </>
      ),
      confirmLabel: 'Delete hackathon',
      tone: 'danger',
      requireText: target?.name,
    });
    if (!ok) return;
    setDeleting((prev) => ({ ...prev, [id]: true }));
    setError('');
    try {
      await hackathonsApi.delete(id);
      setHackathons((prev) => prev.filter((h) => h.id !== id));
    } catch (err: any) {
      setError(formatError(err, 'Failed to delete hackathon'));
    } finally {
      setDeleting((prev) => ({ ...prev, [id]: false }));
    }
  };

  const cards = !user || user.role === 'participant' || user.role === 'employer';
  const ended = (h: Hackathon) => getHackathonStatus(h.start_date, h.end_date).status === 'ended';
  const q = query.trim().toLowerCase();
  const found = hackathons.filter((h) => !q || `${h.name} ${h.partner_name ?? ''}`.toLowerCase().includes(q));
  const lists = { live: found.filter((h) => !ended(h)), past: found.filter(ended), all: found };
  const shown = lists[tab];
  const tabs: [Tab, string][] = [['live', 'Live & upcoming'], ['past', 'Past'], ['all', 'All']];

  return (
    <PortalMain
      kicker={roleKicker(user?.role)}
      title="Hackathons"
      sub={cards ? 'Browse open contests, join a team, submit your project and climb the leaderboard.' : 'Every contest you can see, with its teams and status.'}
      actions={canCreate ? <Link to="/hackathons/new" className="db-btn y">+ Create hackathon</Link> : undefined}
    >
      {error && <p className="jx-msg bad">{error}</p>}
      {loading ? (
        <div className="py-16"><LoadingScreen message="Loading contests..." /></div>
      ) : hackathons.length === 0 ? (
        <EmptyState canCreate={canCreate} />
      ) : (
        <div className="jx-wrap">
          <div className="jx-bar">
            <div className="jx-seg" role="tablist">
              {tabs.map(([key, label]) => (
                <label key={key} className={tab === key ? 'on' : ''} role="tab" aria-selected={tab === key} tabIndex={0}
                  onClick={() => setTab(key)} onKeyDown={(e) => e.key === 'Enter' && setTab(key)}>
                  {label} <em>{lists[key].length}</em>
                </label>
              ))}
            </div>
            <div className="jx-search">
              <Icon name="search" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search contests" />
            </div>
          </div>
          {!shown.length ? (
            <section className="jx-card jx-sec show"><p className="jx-empty">No contests here{q ? ' match your search' : ''}.</p></section>
          ) : cards ? (
            <div className="px-cards">
              {shown.map((h) => (
                <ContestCard key={h.id} h={h} canPin={canPin} canDelete={canDelete} pinning={pinning} deleting={deleting}
                  togglePin={togglePin} handleDelete={handleDelete} />
              ))}
            </div>
          ) : (
            <div className="sc-grid">
              {shown.map((h) => (
                <StaffCard key={h.id} h={h} canPin={canPin} canDelete={canDelete} pinning={pinning} deleting={deleting}
                  togglePin={togglePin} handleDelete={handleDelete} />
              ))}
            </div>
          )}
        </div>
      )}
    </PortalMain>
  );
}
