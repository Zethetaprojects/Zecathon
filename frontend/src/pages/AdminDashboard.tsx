import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApi, CreateUserPayload, PlatformStats, SignupStats } from '../api/admin';
import { Hackathon, User, UserRole } from '../types';
import { formatError } from '../utils/formatError';
import { isSuperAdmin } from '../utils/role';
import { useAuth } from '../hooks/useAuth';
import PageLayout from '../components/PageLayout';
import BackButton from '../components/BackButton';
import LoadingScreen from '../components/LoadingScreen';
import CopyButton from '../components/CopyButton';
import TrackAnalytics from '../components/TrackAnalytics';
import { hackathonsApi } from '../api/hackathons';

const ALL_ROLES: UserRole[] = ['superadmin', 'admin', 'organizer', 'judge', 'participant', 'employer'];
const ADMIN_ROLES: UserRole[] = ['admin', 'organizer', 'judge', 'participant', 'employer'];

const INITIAL_FORM: CreateUserPayload = {
  username: '',
  email: '',
  role: 'judge',
};

const roleLabel = (role: string) =>
  role === 'superadmin' ? 'Superadmin' : role.charAt(0).toUpperCase() + role.slice(1);

export default function AdminDashboard() {
  const { user } = useAuth();
  const isSuper = user ? isSuperAdmin(user.role) : false;
  const roles = isSuper ? ALL_ROLES : ADMIN_ROLES;

  const [users, setUsers] = useState<User[]>([]);
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [updating, setUpdating] = useState<Record<number, boolean>>({});
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<CreateUserPayload>(INITIAL_FORM);
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<Record<number, boolean>>({});
  // A temporary password just made by create or reset, shown once.
  const [tempPassword, setTempPassword] = useState<{ username: string; password: string } | null>(null);
  const [confirm, setConfirm] = useState<{
    title: string;
    message: string;
    action: () => void;
  } | null>(null);

  const fetchUsers = () => {
    setLoading(true);
    adminApi
      .listUsers()
      .then((res) => setUsers(res.data))
      .catch((err) => setError(formatError(err, 'Failed to load users')))
      .finally(() => setLoading(false));
  };

  const fetchStats = () => {
    if (!isSuper) return;
    adminApi
      .stats()
      .then((res) => setStats(res.data))
      .catch((err) => setError(formatError(err, 'Failed to load stats')));
  };

  useEffect(() => {
    fetchUsers();
    fetchStats();
  }, []);

  const executeChangeRole = async (id: number, role: UserRole) => {
    setUpdating((prev) => ({ ...prev, [id]: true }));
    setError('');
    setSuccess('');
    try {
      const { data } = await adminApi.updateRole(id, role);
      setUsers((prev) => prev.map((u) => (u.id === id ? data : u)));
      setSuccess(`${data.username}'s role updated to ${roleLabel(data.role)}.`);
    } catch (err: any) {
      setError(formatError(err, 'Failed to update role'));
    } finally {
      setUpdating((prev) => ({ ...prev, [id]: false }));
    }
  };

  const changeRole = (id: number, role: UserRole) => {
    const target = users.find((u) => u.id === id);
    if (!target) return;
    setConfirm({
      title: 'Change role?',
      message: `Change ${target.username}'s role from ${roleLabel(target.role)} to ${roleLabel(role)}?`,
      action: () => executeChangeRole(id, role),
    });
  };

  const executeResetPassword = async (id: number) => {
    setError('');
    setSuccess('');
    setTempPassword(null);
    setResetting((prev) => ({ ...prev, [id]: true }));
    try {
      const { data } = await adminApi.resetPassword(id);
      if (data.temp_password) setTempPassword({ username: data.username, password: data.temp_password });
      setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, must_change_password: true } : u)));
    } catch (err: any) {
      setError(formatError(err, 'Failed to reset password'));
    } finally {
      setResetting((prev) => ({ ...prev, [id]: false }));
    }
  };

  const handleResetPassword = (id: number) => {
    const target = users.find((u) => u.id === id);
    if (!target) return;
    setConfirm({
      title: 'Reset password?',
      message: `${target.username} gets a new temporary password and must choose their own when they next log in. Their current password stops working.`,
      action: () => executeResetPassword(id),
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setCreating(true);
    try {
      setTempPassword(null);
      const { data } = await adminApi.createUser(form);
      setUsers((prev) => [data, ...prev]);
      setForm(INITIAL_FORM);
      setShowForm(false);
      setSuccess(`User ${data.username} created as ${roleLabel(data.role)}.`);
      if (data.temp_password) setTempPassword({ username: data.username, password: data.temp_password });
      fetchStats();
    } catch (err: any) {
      setError(formatError(err, 'Failed to create user'));
    } finally {
      setCreating(false);
    }
  };

  return (
    <PageLayout className="px-4 py-8 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto">
        <div className="mb-4">
          <BackButton tone="yellow" to="/dashboard" label="Back to dashboard" />
        </div>
        <div className="glass-panel p-6 mb-8">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <div className="flex items-center gap-3 mb-2">
                <h1 className="font-pixel text-lg text-white text-shadow-neon">ADMIN PANEL</h1>
                {isSuper && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider bg-neon-purple/20 text-neon-purple border border-neon-purple/40">
                    SUPERADMIN
                  </span>
                )}
              </div>
              <p className="text-slate-400 text-sm">Manage platform users, roles, and passwords.</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Link to="/admin/games" className="text-xs text-neon-yellow hover:text-white transition">Games</Link>
              <Link to="/admin/support" className="text-xs text-neon-yellow hover:text-white transition">Support inbox</Link>
              <Link to="/admin/duplicates" className="text-xs text-neon-yellow hover:text-white transition">Duplicates</Link>
              {isSuper && (
                <>
                  <Link
                    to="/admin/settings"
                    className="hidden sm:inline-block text-xs text-neon-yellow hover:text-white transition"
                  >
                    Settings
                  </Link>
                  <Link
                    to="/api-docs"
                    className="hidden sm:inline-block text-xs text-neon-yellow hover:text-white transition"
                  >
                    API docs
                  </Link>
                </>
              )}
              <button
                onClick={() => setShowForm((s) => !s)}
                className="neon-btn neon-btn-primary px-4 py-2 text-sm whitespace-nowrap"
              >
                {showForm ? 'Cancel' : 'Add user'}
              </button>
            </div>
          </div>
        </div>

        {error && (
          <div className="mb-6 px-4 py-3 rounded bg-neon-pink/10 border border-neon-pink/30 text-neon-pink text-sm">
            {error}
          </div>
        )}

        {success && (
          <div className="mb-6 px-4 py-3 rounded bg-neon-cyan/10 border border-neon-cyan/30 text-neon-cyan text-sm">
            {success}
          </div>
        )}
        {tempPassword && (
          <div className="mb-6 px-4 py-3 rounded border border-neon-yellow/40 bg-neon-yellow/5 text-neon-yellow text-sm" role="status">
            <p className="mb-2">
              Temporary password for <b>{tempPassword.username}</b>. Copy it now and give it to them privately: it
              isn't shown again. They choose their own password when they first log in.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <code className="font-mono text-slate-100 select-all break-all">{tempPassword.password}</code>
              <CopyButton text={tempPassword.password} />
              <button type="button" className="text-xs text-slate-400 hover:text-white" onClick={() => setTempPassword(null)}>Done</button>
            </div>
          </div>
        )}

        <SignupsPanel />

        <TracksPanel />

        {isSuper && stats && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-4 mb-6">
            {[
              { label: 'Users', value: stats.users },
              { label: 'Hackathons', value: stats.hackathons },
              { label: 'Teams', value: stats.teams },
              { label: 'Participants', value: stats.participants },
              { label: 'Submissions', value: stats.submissions },
              { label: 'Evaluations', value: stats.evaluations },
              { label: 'Admins', value: stats.users_by_role.admin + stats.users_by_role.superadmin },
            ].map((s) => (
              <div key={s.label} className="glass-panel p-4 text-center">
                <div className="font-pixel text-xl text-neon-yellow">{s.value}</div>
                <div className="text-[10px] pixel-caps text-slate-400 mt-1">{s.label}</div>
              </div>
            ))}
          </div>
        )}

        {showForm && (
          <form onSubmit={handleCreate} className="glass-panel p-6 mb-6">
            <h2 className="font-pixel text-xs text-neon-yellow mb-4">CREATE USER</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="block text-xs pixel-caps text-slate-300 mb-2">Username</label>
                <input
                  type="text"
                  required
                  value={form.username}
                  onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
                  className="w-full rounded px-3 py-2 neon-input"
                  placeholder="username"
                />
              </div>
              <div>
                <label className="block text-xs pixel-caps text-slate-300 mb-2">Email</label>
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  className="w-full rounded px-3 py-2 neon-input"
                  placeholder="user@example.com"
                />
              </div>
              <div>
                <label className="block text-xs pixel-caps text-slate-300 mb-2">Role</label>
                <select
                  value={form.role}
                  onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as UserRole }))}
                  className="w-full rounded px-3 py-2 neon-input neon-select"
                >
                  {roles.map((role) => (
                    <option key={role} value={role}>
                      {roleLabel(role)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="text-xs text-slate-400 mb-4">
              For judges, organisers and admins. Participants sign up themselves with ZeTheta. Zeckathon makes a
              temporary password and shows it once; the person chooses their own when they first log in.
            </div>
            <button
              type="submit"
              disabled={creating}
              className="neon-btn neon-btn-primary px-4 py-2 text-sm disabled:opacity-50"
            >
              {creating ? 'Creating...' : 'Create user'}
            </button>
          </form>
        )}

        {loading ? (
          <div className="py-16">
            <LoadingScreen message="Loading users..." />
          </div>
        ) : users.length === 0 ? (
          <div className="glass-panel p-8 text-center">
            <p className="text-slate-300">No users found.</p>
          </div>
        ) : (
          <div className="glass-panel overflow-hidden">
            <div className="overflow-x-auto">
              <table className="m-cards w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-xs pixel-caps text-slate-400">
                    <th className="py-3 px-4">ID</th>
                    <th className="py-3 px-4">Username</th>
                    <th className="py-3 px-4">Email</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id} className="border-b border-white/10 hover:bg-white/5 transition">
                      <td className="py-4 px-4 font-pixel text-neon-yellow text-xs">#{u.id}</td>
                      <td className="py-4 px-4 text-white font-semibold text-sm">
                        {u.username}
                        <Link to={`/admin/users/${u.id}/games`} className="block text-[11px] font-normal text-neon-yellow hover:underline">
                          Game scores{u.zetheta_linked ? '' : ' · no ZeTheta'}
                        </Link>
                      </td>
                      <td className="py-4 px-4 text-slate-300 text-sm">{u.email}</td>
                      <td className="py-4 px-4">
                        <select
                          value={u.role}
                          disabled={updating[u.id]}
                          onChange={(e) => changeRole(u.id, e.target.value as UserRole)}
                          className="rounded px-3 py-2 text-sm neon-input neon-select disabled:opacity-50"
                        >
                          {roles.map((role) => (
                            <option key={role} value={role}>
                              {roleLabel(role)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-4 px-4">
                        <button
                          onClick={() => handleResetPassword(u.id)}
                          disabled={resetting[u.id]}
                          className="text-xs text-neon-yellow hover:text-white transition disabled:opacity-50"
                        >
                          {resetting[u.id] ? 'Resetting…' : 'Reset password'}
                        </button>
                        {u.must_change_password && <p className="text-[10px] text-slate-500 mt-1">Temporary password</p>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {confirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
            <div className="absolute inset-0 bg-black/80" onClick={() => setConfirm(null)} />
            <div className="relative glass-panel p-6 rounded-xl max-w-md w-full border border-white/10 shadow-2xl">
              <h3 className="font-pixel text-sm text-white mb-3">{confirm.title}</h3>
              <p className="text-sm text-slate-300 mb-6 leading-relaxed">{confirm.message}</p>
              <div className="flex justify-end gap-3">
                <button
                  onClick={() => setConfirm(null)}
                  className="px-4 py-2 rounded-lg text-sm text-slate-300 hover:text-white hover:bg-white/5 transition"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    confirm.action();
                    setConfirm(null);
                  }}
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-neon-pink hover:bg-neon-pink/90 text-white shadow-neon-pink transition"
                >
                  Confirm
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </PageLayout>
  );
}

const istTime = (iso: string) =>
  new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** New accounts per day (India time): tiles, the last 14 days and who joined today. */
function SignupsPanel() {
  const [data, setData] = useState<SignupStats | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const load = () =>
    adminApi
      .signups()
      .then((r) => setData(r.data))
      .catch((err) => setError(formatError(err, 'Could not load sign-ups')));
  useEffect(() => {
    load();
  }, []);

  if (error) return <div className="mb-6 px-4 py-3 rounded bg-neon-pink/10 border border-neon-pink/30 text-neon-pink text-sm">{error}</div>;
  if (!data) return null;
  const max = Math.max(1, ...data.daily.map((d) => d.count));

  return (
    <section className="glass-panel p-5 mb-6" aria-labelledby="signups-h">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
        <h2 id="signups-h" className="font-pixel text-xs text-neon-yellow">NEW SIGN-UPS</h2>
        <span className="text-[11px] text-slate-500">
          India time · as of {istTime(data.as_of)} ·{' '}
          <button type="button" onClick={load} className="text-neon-yellow hover:text-white">Refresh</button>
        </span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-5">
        {[
          ['Today', data.today, `${data.today_via_zetheta} via ZeTheta`],
          ['Yesterday', data.yesterday, ''],
          ['Last 7 days', data.last_7_days, ''],
          ['Last 30 days', data.last_30_days, ''],
          ['All accounts', data.total, ''],
        ].map(([label, value, hint]) => (
          <div key={label as string} className="rounded-lg border border-white/10 bg-black/20 p-3 text-center">
            <div className="font-pixel text-xl text-white">{value}</div>
            <div className="text-[10px] pixel-caps text-slate-400 mt-1">{label}</div>
            {hint && <div className="text-[10px] text-slate-500 mt-0.5">{hint}</div>}
          </div>
        ))}
      </div>
      <div className="flex items-end gap-1.5 h-28" role="img" aria-label={`Sign-ups per day: ${data.daily.map((d) => `${dayLabel(d.date)} ${d.count}`).join(', ')}`}>
        {data.daily.map((d, i) => (
          <div key={d.date} className="flex-1 flex flex-col items-center justify-end h-full" title={`${dayLabel(d.date)}: ${d.count}`}>
            <span className="text-[10px] text-slate-400 mb-1">{d.count || ''}</span>
            <div
              className={`w-full rounded-t ${i === data.daily.length - 1 ? 'bg-neon-yellow' : 'bg-neon-yellow/40'}`}
              style={{ height: `${(d.count / max) * 80}%`, minHeight: d.count ? 3 : 1 }}
            />
            <span className="text-[9px] text-slate-500 mt-1 whitespace-nowrap">{i % 2 === 1 || i === data.daily.length - 1 ? dayLabel(d.date) : ''}</span>
          </div>
        ))}
      </div>
      {data.today_users.length > 0 && (
        <div className="mt-4">
          <button type="button" onClick={() => setOpen(!open)} className="text-xs text-neon-yellow hover:text-white" aria-expanded={open}>
            {open ? 'Hide' : 'Show'} today's {data.today_users.length} sign-up{data.today_users.length === 1 ? '' : 's'}
          </button>
          {open && (
            <ul className="mt-2 divide-y divide-white/5 text-sm">
              {data.today_users.map((u) => (
                <li key={u.id} className="py-1.5 flex flex-wrap justify-between gap-2">
                  <span className="text-white">
                    {u.name} <span className="text-slate-500 text-xs">@{u.username} · {u.role}</span>
                  </span>
                  <span className="text-xs text-slate-400">
                    {istTime(u.created_at)}
                    {u.via_zetheta ? ' · ZeTheta' : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** Track-wise teams and participants for a contest (default: contest 37). */
function TracksPanel() {
  const [contests, setContests] = useState<Hackathon[]>([]);
  const [id, setId] = useState<number | null>(null);
  useEffect(() => {
    hackathonsApi.list().then((r) => {
      const withTracks = [...r.data].sort((a, b) => b.id - a.id);
      setContests(withTracks);
      setId(withTracks.find((h) => h.id === 37)?.id ?? withTracks[0]?.id ?? null);
    }).catch(() => setContests([]));
  }, []);
  if (!contests.length || id == null) return null;
  return (
    <section className="mb-6" aria-labelledby="tracks-h">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h2 id="tracks-h" className="font-pixel text-xs text-neon-yellow">TRACKS</h2>
        <label className="text-xs text-slate-400 flex items-center gap-2">
          Contest
          <select value={id} onChange={(e) => setId(Number(e.target.value))}
            className="bg-black/40 border border-white/10 rounded px-2 py-1 text-sm text-white">
            {contests.map((h) => <option key={h.id} value={h.id}>{h.name} (#{h.id})</option>)}
          </select>
        </label>
      </div>
      <TrackAnalytics key={id} hackathonId={id} emptyText="This contest has no tracks." />
    </section>
  );
}
