import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { JudgeProfile as Profile, judgesApi, saveBlob } from '../../api/judges';
import { useAuth } from '../../hooks/useAuth';
import { useConfirm } from '../../hooks/useConfirm';
import { formatError } from '../../utils/formatError';
import { initials, monthYear, shortDay } from '../../utils/judgeDates';
import LoadingScreen from '../../components/LoadingScreen';
import Icon from '../../components/Icon';
import { JudgeMain } from './JudgeDashboard';
import { KINDS } from './JudgeSetup';

function Avatar({ p }: { p: Profile }) {
  return <i>{p.photo_path ? <img src={p.photo_path} alt="" /> : initials(p.full_name || p.username)}</i>;
}

export default function JudgeProfile() {
  const { logout } = useAuth();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const [p, setP] = useState<Profile | null>(null);
  const [certs, setCerts] = useState<{ hackathon_id: number; name: string; date: string | null }[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    judgesApi.me().then((r) => setP(r.data)).catch((err) => setError(formatError(err, 'Could not load your profile')));
    judgesApi.certificates().then((r) => setCerts(r.data)).catch(() => {});
  }, []);

  if (!p) return error ? <JudgeMain title="Profile" sub=""><p className="jx-msg bad">{error}</p></JudgeMain> : <LoadingScreen message="Loading your profile…" />;

  const flip = async (key: 'show_public' | 'whatsapp') => {
    const next = { ...p, [key]: !p[key] };
    setP(next);
    try {
      setP((await judgesApi.update({ [key]: next[key] })).data);
    } catch (err) {
      setP(p);
      setError(formatError(err, 'Could not save'));
    }
  };
  const cert = async (id: number, name: string) => {
    try {
      saveBlob((await judgesApi.certificate(id)).data, `${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-judge-certificate.pdf`);
    } catch (err) {
      setError(formatError(err, 'Could not download the certificate'));
    }
  };
  const logoutAll = async () => {
    const ok = await confirm({ title: 'Log out of all devices?', message: 'You will be signed out everywhere, including here.', confirmLabel: 'Log out everywhere' });
    if (!ok) return;
    try {
      await judgesApi.logoutAll();
    } finally {
      logout();
      navigate('/login');
    }
  };

  const role = [p.designation, p.company].filter(Boolean).join(' · ');
  const kind = KINDS.find((k) => k.key === p.judges_kind);
  const edit = (step: number) => (
    <Link className="jx-b" to={`/judge/setup?step=${step}&from=profile`}><Icon name="edit" />Edit</Link>
  );
  const row = (label: string, value: React.ReactNode) => (
    <>
      <dt>{label}</dt>
      <dd>{value || <span className="jx-dim">Not added</span>}</dd>
    </>
  );
  const keyToggle = (fn: () => void) => ({
    tabIndex: 0, onClick: fn, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); fn(); } },
  });

  return (
    <JudgeMain title="Profile" sub="Your details, what you judge, and how you appear on contest pages.">
      {error && <p className="jx-msg bad">{error}</p>}
      {!p.setup_done_at && (
        <p className="jx-msg ok">Your judge profile isn't finished yet. <Link className="jx-a" to="/judge/setup">Continue setup</Link></p>
      )}
      <div className="jx-pg">
        <div>
          <section className="jx-card jx-t1">
            <div className="jx-sh"><h3>About you</h3>{edit(1)}</div>
            <div className="jx-me0"><Avatar p={p} /><div><b>{p.full_name || p.username}</b><small>{role || 'Add your role and company'}</small></div></div>
            <dl className="jx-kv">
              {row('Industry', p.industry)}
              {row('Experience', p.experience)}
              {row('LinkedIn', p.linkedin && (
                <a className="jx-a" href={p.linkedin.startsWith('http') ? p.linkedin : `https://${p.linkedin}`} target="_blank" rel="noreferrer">
                  {p.linkedin.replace(/^https?:\/\/(www\.)?/, '')}
                </a>
              ))}
            </dl>
            {p.bio && <div className="jx-bio"><small>Short bio</small><p>{p.bio}</p></div>}
          </section>
          <section className="jx-card jx-t2">
            <div className="jx-sh"><h3>Expertise &amp; availability</h3>{edit(2)}</div>
            <dl className="jx-kv">
              {row('Areas', p.areas.length > 0 && <div className="jx-chips">{p.areas.map((a) => <span key={a} className="jx-chip">{a}</span>)}</div>)}
              {row('Judges', kind && (kind.key === 'both' ? 'Tech and non-tech submissions' : kind.title))}
              {row('Usually free', p.availability.join(', '))}
            </dl>
            <p className="jx-fine">We use these to suggest contests that match you.</p>
          </section>
          <section className="jx-card jx-t3">
            <div className="jx-sh"><h3>Contact</h3>{edit(2)}</div>
            <dl className="jx-kv">
              {row('Login email', <>{p.email} <span className="jx-lk0"><Icon name="lock" />Can't be changed</span></>)}
              {row('Mobile / WhatsApp', p.mobile)}
              {row('City', [p.city, p.country].filter(Boolean).join(', '))}
              {row('Time zone', p.timezone)}
            </dl>
            <p className="jx-fine">Only the Zeckathon team sees your mobile number.</p>
          </section>
        </div>
        <aside>
          <section className="jx-card jx-pub">
            <div className="jx-sh"><h3>On contest pages</h3></div>
            <div className="jx-pv">
              <Avatar p={p} />
              <b>{p.full_name || p.username}</b>
              {p.designation && <small>{p.designation}</small>}
              {p.company && <span>{p.company}</span>}
              <em>Judge</em>
            </div>
            <label className="jx-row1" role="switch" aria-checked={p.show_public} {...keyToggle(() => flip('show_public'))}>
              <span>Show me as a judge</span><span className={`jx-sw${p.show_public ? ' on' : ''}`}><i></i></span>
            </label>
            <p className="jx-fine">Participants see your photo, name, designation and company on the contests you judge.</p>
          </section>
          <section className="jx-card">
            <div className="jx-sh"><h3>Notifications</h3></div>
            <label className="jx-row1"><span>Email<small>Session links and reminders</small></span><span className="jx-on">Always on</span></label>
            <label className="jx-row1" role="switch" aria-checked={p.whatsapp} {...keyToggle(() => flip('whatsapp'))}>
              <span>WhatsApp<small>Reminders on judging days</small></span><span className={`jx-sw${p.whatsapp ? ' on' : ''}`}><i></i></span>
            </label>
          </section>
          <section className="jx-card">
            <div className="jx-sh"><h3>Certificates</h3></div>
            {certs.length ? (
              <ul className="jx-list">
                {certs.map((c) => (
                  <li key={c.hackathon_id}>
                    <div><b>{c.name}</b><small>Judge · {monthYear(c.date)}</small></div>
                    <button type="button" className="jx-b" onClick={() => cert(c.hackathon_id, c.name)}><Icon name="download" />PDF</button>
                  </li>
                ))}
              </ul>
            ) : <p className="jx-empty">Your certificates appear here after each contest you judge.</p>}
          </section>
          <section className="jx-card">
            <div className="jx-sh"><h3>Account</h3></div>
            <ul className="jx-list jx-acc">
              <li><div><b>Password</b><small>For your Zeckathon login</small></div><Link className="jx-b" to="/change-password">Change</Link></li>
              <li>
                <div><b>Judge pledge</b><small>{p.pledge_signed_at ? `Signed on ${shortDay(p.pledge_signed_at)}` : 'Not signed yet'}</small></div>
                <Link className="jx-a" to="/judge/setup?step=3&from=profile">View</Link>
              </li>
              <li><div><b>Log out of all devices</b><small>If you used a shared computer</small></div><button type="button" className="jx-b" onClick={logoutAll}>Log out</button></li>
            </ul>
          </section>
        </aside>
      </div>
    </JudgeMain>
  );
}
