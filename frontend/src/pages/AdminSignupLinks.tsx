import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { signupLinksApi, SignupLink, SignupLinkFields } from '../api/signupLinks';
import { hackathonsApi } from '../api/hackathons';
import { Hackathon } from '../types';
import { formatError } from '../utils/formatError';
import { useConfirm } from '../hooks/useConfirm';
import PortalMain from '../components/PortalMain';
import LoadingScreen from '../components/LoadingScreen';
import CopyButton from '../components/CopyButton';

type Mode = null | 'one' | 'bulk' | { edit: SignupLink };

interface Form {
  name: string;
  slug: string;
  hackathon_id: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  valid_from: string;
  valid_to: string;
  names: string;
  name_template: string;
}

const EMPTY: Form = {
  name: '', slug: '', hackathon_id: '', utm_source: '', utm_medium: '', utm_campaign: '',
  valid_from: '', valid_to: '', names: '', name_template: '{name}',
};

const linkUrl = (slug: string) => `${window.location.origin}/join/${slug}`;
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const csvCell = (v: unknown) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Admin: trackable sign-up links (zeckathon.com/join/<slug>), one at a time or one per college. */
export default function AdminSignupLinks() {
  const confirm = useConfirm();
  const [links, setLinks] = useState<SignupLink[] | null>(null);
  const [contests, setContests] = useState<Hackathon[]>([]);
  const [mode, setMode] = useState<Mode>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    signupLinksApi.list().then((r) => setLinks(r.data)).catch((e) => { setLinks([]); setError(formatError(e, 'Could not load links')); });
    hackathonsApi.list().then((r) => setContests(r.data)).catch(() => {});
  }, []);

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const open = (m: Mode) => {
    setError('');
    setNotice('');
    if (m && typeof m === 'object') {
      const l = m.edit;
      setForm({
        ...EMPTY, name: l.name, slug: l.slug, hackathon_id: l.hackathon_id ? String(l.hackathon_id) : '',
        utm_source: l.utm_source || '', utm_medium: l.utm_medium || '', utm_campaign: l.utm_campaign || '',
        valid_from: l.valid_from || '', valid_to: l.valid_to || '',
      });
    } else {
      setForm(EMPTY);
    }
    setMode(m);
  };

  const shared = (): SignupLinkFields => ({
    hackathon_id: form.hackathon_id ? Number(form.hackathon_id) : null,
    utm_source: form.utm_source, utm_medium: form.utm_medium, utm_campaign: form.utm_campaign,
    valid_from: form.valid_from, valid_to: form.valid_to,
  });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (mode === 'bulk') {
        const names = form.names.split(/\r?\n|,(?=\s*\S)/).map((s) => s.trim()).filter(Boolean);
        const { data } = await signupLinksApi.bulk({ ...shared(), names, name_template: form.name_template || '{name}' });
        setLinks((ls) => [...data, ...(ls || [])]);
        setNotice(`Made ${data.length} link${data.length === 1 ? '' : 's'}.`);
      } else if (mode && typeof mode === 'object') {
        const { data } = await signupLinksApi.update(mode.edit.id, { ...shared(), name: form.name, slug: form.slug });
        setLinks((ls) => ls!.map((l) => (l.id === data.id ? data : l)));
        setNotice(`Saved ${data.name}.`);
      } else {
        const { data } = await signupLinksApi.create({ ...shared(), name: form.name, slug: form.slug || undefined });
        setLinks((ls) => [data, ...(ls || [])]);
        setNotice(`Made ${linkUrl(data.slug)}`);
      }
      setMode(null);
    } catch (err) {
      setError(formatError(err, 'Could not save'));
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (l: SignupLink) => {
    try {
      const { data } = await signupLinksApi.update(l.id, { is_active: !l.is_active });
      setLinks((ls) => ls!.map((x) => (x.id === data.id ? data : x)));
    } catch (err) {
      setError(formatError(err, 'Could not update'));
    }
  };

  const remove = async (l: SignupLink) => {
    const ok = await confirm({ title: 'Delete this link?', message: `${l.name} (/join/${l.slug}) and its ${l.clicks} clicks will be removed. Anyone who opens it later goes to the home page.`, confirmLabel: 'Delete', tone: 'danger' });
    if (!ok) return;
    try {
      await signupLinksApi.remove(l.id);
      setLinks((ls) => ls!.filter((x) => x.id !== l.id));
    } catch (err) {
      setError(formatError(err, 'Could not delete'));
    }
  };

  const signupsCsv = async (l: SignupLink) => {
    try {
      const { data } = await signupLinksApi.signupsCsv(l.id);
      download(`signups-${l.slug}.csv`, data);
    } catch (err) {
      setError(formatError(err, 'Could not download'));
    }
  };

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!links) return [];
    return t ? links.filter((l) => [l.name, l.slug, l.hackathon_name, l.utm_source, l.utm_campaign].some((v) => v?.toLowerCase().includes(t))) : links;
  }, [links, q]);

  const totals = useMemo(() => shown.reduce(
    (a, l) => ({ clicks: a.clicks + l.clicks, signups: a.signups + l.signups, registered: a.registered + l.registered }),
    { clicks: 0, signups: 0, registered: 0 },
  ), [shown]);

  const exportAll = () => {
    const head = ['name', 'link', 'contest', 'utm_source', 'utm_medium', 'utm_campaign', 'live', 'clicks', 'clicks_7d', 'signups', 'registered', 'teams'];
    const rows = shown.map((l) => [l.name, linkUrl(l.slug), l.hackathon_name, l.utm_source, l.utm_medium, l.utm_campaign, l.live ? 'yes' : 'no', l.clicks, l.clicks_7d, l.signups, l.registered, l.teams]);
    download('signup-links.csv', new Blob([[head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n')], { type: 'text/csv' }));
  };

  const editing = mode && typeof mode === 'object' ? mode.edit : null;

  return (
    <PortalMain
      className="adm"
      kicker="Admin panel"
      title="Sign-up links"
      sub="Make a link for each poster, college or post, and see how many people it brings in."
      actions={
        <div className="adm-acts">
          <Link to="/admin">Admin panel</Link>
          {links && links.length > 0 && <button type="button" className="db-btn sm" onClick={exportAll}>Export CSV</button>}
          <button type="button" className="db-btn sm" onClick={() => open(mode === 'bulk' ? null : 'bulk')}>{mode === 'bulk' ? 'Cancel' : 'One per college'}</button>
          <button type="button" className="db-btn y sm" onClick={() => open(mode === 'one' ? null : 'one')}>{mode === 'one' ? 'Cancel' : 'New link'}</button>
        </div>
      }
    >
      {error && <div className="mb-6 px-4 py-3 rounded bg-neon-pink/10 border border-neon-pink/30 text-neon-pink text-sm">{error}</div>}
      {notice && <div className="mb-6 px-4 py-3 rounded bg-zk-mint/10 border border-zk-mint/30 text-zk-mint text-sm break-all" role="status">{notice}</div>}

      {mode && (
        <form onSubmit={save} className="glass-panel p-6 mb-6">
          <h2 className="adm-h mb-4">{editing ? `Edit ${editing.name}` : mode === 'bulk' ? 'One link per college' : 'New sign-up link'}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
            {mode === 'bulk' ? (
              <>
                <div className="sm:col-span-2">
                  <label className="block text-xs pixel-caps mb-2" htmlFor="sl-names">College names, one per line</label>
                  <textarea id="sl-names" required rows={6} value={form.names} onChange={set('names')} className="w-full rounded px-3 py-2 neon-input" placeholder={'IIT Delhi\nBITS Pilani\nNIT Trichy'} />
                </div>
                <div>
                  <label className="block text-xs pixel-caps mb-2" htmlFor="sl-tpl">Link name pattern</label>
                  <input id="sl-tpl" value={form.name_template} onChange={set('name_template')} className="w-full rounded px-3 py-2 neon-input" placeholder="MegaThon · {name}" />
                  <p className="text-[11px] text-slate-500 mt-1">{'{name}'} becomes each college. The link ending is made from the campaign and the college.</p>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-xs pixel-caps mb-2" htmlFor="sl-name">Name</label>
                  <input id="sl-name" required minLength={2} value={form.name} onChange={set('name')} className="w-full rounded px-3 py-2 neon-input" placeholder="IIT Delhi poster" />
                </div>
                <div>
                  <label className="block text-xs pixel-caps mb-2" htmlFor="sl-slug">Link ending (optional)</label>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-slate-500 whitespace-nowrap">/join/</span>
                    <input id="sl-slug" value={form.slug} onChange={set('slug')} pattern="[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?" className="w-full rounded px-3 py-2 neon-input" placeholder="made from the name" />
                  </div>
                  {editing && editing.slug !== form.slug && <p className="text-[11px] text-neon-pink mt-1">The old link stops working once you save.</p>}
                </div>
              </>
            )}
            <div>
              <label className="block text-xs pixel-caps mb-2" htmlFor="sl-contest">Opens contest (optional)</label>
              <select id="sl-contest" value={form.hackathon_id} onChange={set('hackathon_id')} className="w-full rounded px-3 py-2 neon-input neon-select">
                <option value="">None: the sign-up page</option>
                {contests.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs pixel-caps mb-2" htmlFor="sl-from">From (optional)</label>
                <input id="sl-from" type="date" value={form.valid_from} onChange={set('valid_from')} className="w-full rounded px-3 py-2 neon-input" />
              </div>
              <div>
                <label className="block text-xs pixel-caps mb-2" htmlFor="sl-to">Until (optional)</label>
                <input id="sl-to" type="date" value={form.valid_to} onChange={set('valid_to')} className="w-full rounded px-3 py-2 neon-input" />
              </div>
            </div>
            <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(['utm_source', 'utm_medium', 'utm_campaign'] as const).map((k) => (
                <div key={k}>
                  <label className="block text-xs pixel-caps mb-2" htmlFor={`sl-${k}`}>{k.replace('_', ' ')} (optional)</label>
                  <input id={`sl-${k}`} value={form[k]} onChange={set(k)} className="w-full rounded px-3 py-2 neon-input"
                    placeholder={k === 'utm_source' ? 'instagram' : k === 'utm_medium' ? 'poster' : 'megathon-2027'} />
                </div>
              ))}
            </div>
          </div>
          <p className="text-xs text-slate-400 mb-4">
            A visit is counted once per browser. Anyone who then creates a Zeckathon account within 30 days is
            counted as a sign-up for this link.
          </p>
          <button type="submit" disabled={saving} className="db-btn y sm disabled:opacity-50">
            {saving ? 'Saving…' : editing ? 'Save' : mode === 'bulk' ? 'Make links' : 'Make link'}
          </button>
        </form>
      )}

      {links === null ? (
        <div className="py-16"><LoadingScreen message="Loading links…" /></div>
      ) : links.length === 0 ? (
        <div className="glass-panel p-8 text-center text-slate-300 text-sm">No sign-up links yet. Make one with New link.</div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
            {[
              { label: 'Clicks', value: totals.clicks },
              { label: 'Sign-ups', value: totals.signups },
              { label: 'Sign-ups per click', value: pct(totals.signups, totals.clicks) },
              { label: 'Registered for the contest', value: totals.registered },
            ].map((s) => (
              <div key={s.label} className="glass-panel p-4 text-center">
                <div className="adm-n">{s.value}</div>
                <div className="adm-l mt-1">{s.label}</div>
              </div>
            ))}
          </div>
          <div className="mb-3">
            <input value={q} onChange={(e) => setQ(e.target.value)} className="w-full sm:w-80 rounded px-3 py-2 text-sm neon-input" placeholder="Search links" aria-label="Search links" />
          </div>
          <div className="glass-panel overflow-hidden">
            <div className="overflow-x-auto">
              <table className="m-cards w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-xs pixel-caps">
                    <th className="py-3 px-4">Link</th>
                    <th className="py-3 px-4 text-right">Clicks</th>
                    <th className="py-3 px-4 text-right">Sign-ups</th>
                    <th className="py-3 px-4 text-right" title="On a team in the link's contest (any contest if the link has none)">Registered</th>
                    <th className="py-3 px-4 text-right">Teams</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((l) => (
                    <tr key={l.id} className="border-b border-white/10 hover:bg-white/5 transition align-top">
                      <td className="py-3 px-4">
                        <div className="text-white font-semibold text-sm">{l.name}</div>
                        <div className="flex items-center gap-2 mt-1">
                          <a href={linkUrl(l.slug)} target="_blank" rel="noreferrer" className="text-xs text-neon-yellow hover:underline break-all">/join/{l.slug}</a>
                          <span className="shrink-0 whitespace-nowrap"><CopyButton text={linkUrl(l.slug)} /></span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1">
                          {l.hackathon_name ? `Opens ${l.hackathon_name}` : 'Opens the sign-up page'}
                          {[l.utm_source, l.utm_medium, l.utm_campaign].some(Boolean) && ` · ${[l.utm_source, l.utm_medium, l.utm_campaign].filter(Boolean).join(' / ')}`}
                          {(l.valid_from || l.valid_to) && ` · ${l.valid_from || '…'} to ${l.valid_to || '…'}`}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-sm text-slate-200" data-label="Clicks">
                        {l.clicks}
                        <div className="text-[11px] text-slate-500">{l.clicks_7d} this week</div>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-sm text-white font-semibold" data-label="Sign-ups">
                        {l.signups}
                        <div className="text-[11px] font-normal text-slate-500">{pct(l.signups, l.clicks)}</div>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-sm text-slate-200" data-label="Registered">{l.registered}</td>
                      <td className="py-3 px-4 text-right tabular-nums text-sm text-slate-200" data-label="Teams">{l.teams}</td>
                      <td className="py-3 px-4" data-label="Status">
                        <label className="flex items-center gap-2 text-xs text-slate-300 whitespace-nowrap">
                          <input type="checkbox" checked={l.is_active} onChange={() => toggle(l)} /> On
                        </label>
                        {l.is_active && !l.live && <div className="text-[11px] text-slate-500 mt-1">Outside its dates</div>}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <button type="button" className="text-neon-yellow hover:text-white mr-3" onClick={() => open({ edit: l })}>Edit</button>
                        {l.signups > 0 && <button type="button" className="text-neon-yellow hover:text-white mr-3" onClick={() => signupsCsv(l)}>Sign-ups CSV</button>}
                        {l.signups === 0 && <button type="button" className="text-slate-400 hover:text-neon-pink" onClick={() => remove(l)}>Delete</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </PortalMain>
  );
}
