import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { authApi } from '../../api/auth';
import { cvApi } from '../../api/cv';
import { gamesApi } from '../../api/games';
import { MyContest, ParticipantProfile as Profile, participantsApi } from '../../api/participants';
import PortalMain from '../../components/PortalMain';
import LoadingScreen from '../../components/LoadingScreen';
import PlayerGamesView from '../../components/PlayerGamesView';
import { useAuth } from '../../hooks/useAuth';
import { useConfirm } from '../../hooks/useConfirm';
import { PlayerGames } from '../../types';
import { formatError } from '../../utils/formatError';
import { initials, monthYear, shortDay } from '../../utils/judgeDates';
import PpIcon from './PpIcon';
import { contestTitle, hostLine } from './ParticipantDashboard';

const MAX_CV = 5 * 1024 * 1024;

/** Profile strength: details 30%, skills 25%, CV 25%, GitHub 20%. */
export function strength(p: Profile) {
  const items = [
    { label: 'Details and college', ok: Boolean(p.full_name && p.mobile && p.college && p.course && p.grad_year && p.city), w: 30, to: '/participant/setup?step=1&from=profile' },
    { label: 'Skills and interests', ok: Boolean(p.interests.length && p.skills.length), w: 25, to: '/participant/setup?step=2&from=profile' },
    { label: 'CV uploaded', ok: p.has_cv, w: 25, to: '' },
    { label: 'Add your GitHub', okLabel: 'GitHub added', ok: Boolean(p.github), w: 20, to: '/participant/setup?step=2&from=profile' },
  ];
  return { items, pct: items.reduce((n, i) => n + (i.ok ? i.w : 0), 0) };
}

const ext = (url: string) => (/^https?:\/\//i.test(url) ? url : `https://${url}`);
const bare = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

export default function ParticipantProfile() {
  const { user, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const [p, setP] = useState<Profile | null>(null);
  const [contests, setContests] = useState<MyContest[]>([]);
  const [games, setGames] = useState<PlayerGames | null>(null);
  const [zethetaEnabled, setZethetaEnabled] = useState(false);
  const [error, setError] = useState(params.get('error') || '');
  const [notice] = useState(params.get('linked') ? 'Your ZeTheta account is connected.'
    : params.get('password') === 'changed' ? 'Your password has been changed.' : '');
  const [busy, setBusy] = useState('');
  const cvInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (params.get('error') || params.get('linked') || params.get('password')) {
      setParams({}, { replace: true });
      if (params.get('linked')) refresh();
    }
    participantsApi.me().then((r) => setP(r.data)).catch((err) => setError(formatError(err, 'Could not load your profile')));
    participantsApi.contests().then((r) => setContests(r.data)).catch(() => {});
    gamesApi.mine().then((r) => setGames(r.data)).catch(() => {});
    authApi.zethetaConfig().then((r) => setZethetaEnabled(r.data.enabled)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!p || !user) return error ? <PortalMain className="pp" kicker="Profile" title="Profile"><p className="jx-msg bad">{error}</p></PortalMain>
    : <LoadingScreen message="Loading your profile…" />;

  const name = p.full_name || user.display_name || user.username;
  const { items, pct } = strength(p);
  const save = async (patch: Partial<Profile>) => {
    setP({ ...p, ...patch });
    try {
      setP((await participantsApi.update(patch)).data);
    } catch (err) {
      setError(formatError(err, 'Could not save'));
    }
  };
  const uploadCv = async (file?: File) => {
    if (!file) return;
    if (!/\.(pdf|docx?)$/i.test(file.name)) return setError('Upload your CV as a PDF or Word file');
    if (file.size > MAX_CV) return setError('The CV can be up to 5 MB');
    setBusy('cv');
    setError('');
    try {
      await cvApi.upload(file);
      setP((await participantsApi.me()).data);
      refresh();
    } catch (err) {
      setError(formatError(err, 'Could not upload your CV'));
    } finally {
      setBusy('');
    }
  };
  const viewCv = async () => {
    try {
      await cvApi.open(user.id, p.cv_filename || 'cv');
    } catch (err) {
      setError(formatError(err, 'Could not open your CV'));
    }
  };
  const logoutAll = async () => {
    const ok = await confirm({ title: 'Log out of all devices?', message: 'You will be signed out everywhere, including here.', confirmLabel: 'Log out everywhere' });
    if (!ok) return;
    try {
      await authApi.logoutAll();
    } catch {
      // Signed out here regardless.
    }
    logout();
    navigate('/');
  };
  const connect = async () => {
    setBusy('zt');
    try {
      window.location.href = (await authApi.zethetaLinkStart()).data.url;
    } catch (err) {
      setError(formatError(err, 'Could not start connecting ZeTheta'));
      setBusy('');
    }
  };
  const meta = [[p.course, p.college].filter(Boolean).join(' · '), p.city, p.grad_year].filter(Boolean).join(', ').replace(', ', ' · ');

  return (
    <PortalMain className="pp" kicker="Profile" title={name} sub="This is what organisers and recruiters see when you compete.">
      {error && <p className="jx-msg bad" role="alert">{error}</p>}
      {notice && <p className="jx-msg ok" role="status">{notice}</p>}
      <div className="jx-pg">
        <div>
          <section className="jx-card">
            <div className="jx-sh"><h3>About you</h3><Link className="jx-b" to="/participant/setup?step=1&from=profile"><PpIcon name="edit" />Edit</Link></div>
            <div className="jx-me0">
              <i className="pp-av">{p.photo_path ? <img src={p.photo_path} alt="" /> : initials(name)}</i>
              <div><b>{name}</b><small>{meta || 'Add your college and course'}</small></div>
            </div>
            <dl className="jx-kv">
              <dt>City</dt><dd>{p.city || <span className="jx-dim">Not added</span>}</dd>
              <dt>Mobile</dt><dd>{p.mobile || <span className="jx-dim">Not added</span>}</dd>
              <dt>Login email</dt><dd>{p.email} <span className="jx-lk0"><PpIcon name="lock" />Can't be changed</span></dd>
            </dl>
          </section>

          <section className="jx-card">
            <div className="jx-sh"><h3>Skills &amp; links</h3><Link className="jx-b" to="/participant/setup?step=2&from=profile"><PpIcon name="edit" />Edit</Link></div>
            <dl className="jx-kv">
              <dt>Interested in</dt>
              <dd>{p.interests.length ? <div className="jx-chips">{p.interests.map((a) => <span key={a} className="jx-chip">{a}</span>)}</div> : <span className="jx-dim">Not added</span>}</dd>
              <dt>Skills</dt>
              <dd>{p.skills.length ? <div className="jx-chips">{p.skills.map((a) => <span key={a} className="jx-chip pp-sk">{a}</span>)}</div> : <span className="jx-dim">Not added</span>}</dd>
              <dt>LinkedIn</dt>
              <dd>{p.linkedin ? <a className="jx-a" href={ext(p.linkedin)} target="_blank" rel="noreferrer">{bare(p.linkedin)}</a>
                : <><span className="jx-dim">Not added</span> <Link className="jx-b" to="/participant/setup?step=2&from=profile">Add</Link></>}</dd>
              <dt>GitHub</dt>
              <dd>{p.github ? <a className="jx-a" href={ext(p.github)} target="_blank" rel="noreferrer">{bare(p.github)}</a>
                : <><span className="jx-dim">Not added</span> <Link className="jx-b" to="/participant/setup?step=2&from=profile">Add</Link></>}</dd>
            </dl>
          </section>

          <section className="jx-card">
            <div className="jx-sh"><h3>Contests</h3><Link className="jx-a" to="/hackathons">Find more</Link></div>
            {contests.length ? (
              <ul className="jx-list jx-mine pp-hist">
                {contests.map((c) => {
                  const over = Boolean(c.hackathon.end_date && new Date(c.hackathon.submission_deadline || c.hackathon.end_date).getTime() < Date.now());
                  return (
                    <li key={c.team.id}>
                      <div>
                        <Link to={c.hackathon.partner_slug && c.hackathon.partner_number ? `/hackathons/${c.hackathon.partner_slug}/${c.hackathon.partner_number}` : `/hackathons/${c.hackathon.id}`}>
                          <b>{c.track ? `${hostLine(c.hackathon).replace(/ by .*/, '')} · ${contestTitle(c)}` : hostLine(c.hackathon)}</b>
                        </Link>
                        <small>{[monthYear(c.hackathon.start_date), `Team ${c.team.name.replace(/^team\s+/i, '')}`].filter(Boolean).join(' · ')}</small>
                      </div>
                      <span className={`jx-st ${over ? 'off' : 'ok'}`}><i></i>{over ? 'Participated' : 'Registered'}</span>
                      <span></span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="jx-empty">No contests yet. <Link className="jx-a" to="/hackathons">Find one to join</Link></p>
            )}
          </section>

          {games && !games.locked && (
            <section className="jx-card">
              <div className="jx-sh"><h3>Assessment games</h3><span>Your best attempt counts</span></div>
              {!user.zetheta_linked && <p className="jx-msg ok">Games use your ZeTheta login. Connect your ZeTheta account (under Account) so your game scores show up here.</p>}
              <PlayerGamesView data={games} canPlay />
            </section>
          )}
        </div>

        <aside>
          <section className="jx-card pp-str">
            <div className="jx-sh"><h3>Profile strength</h3><span>{pct}%</span></div>
            <div className="pp-pr big"><i style={{ width: `${pct}%` }}></i></div>
            <ul className="pp-chk">
              {items.map((i) => (
                <li key={i.label} className={i.ok ? 'ok' : ''}>
                  <PpIcon name={i.ok ? 'check' : 'plus'} />
                  {i.ok ? i.okLabel || i.label : i.to ? <Link to={i.to}>{i.label}</Link> : <button type="button" className="px-plain" onClick={() => cvInput.current?.click()}>Upload your CV</button>}
                </li>
              ))}
            </ul>
          </section>

          <section className="jx-card pp-cv">
            <div className="jx-sh"><h3>Your CV</h3></div>
            <input ref={cvInput} type="file" accept=".pdf,.doc,.docx" hidden onChange={(e) => { uploadCv(e.target.files?.[0]); e.target.value = ''; }} />
            {p.has_cv ? (
              <>
                <div className="pp-file"><PpIcon name="file" /><div><b>{p.cv_filename || 'Your CV'}</b><small>Uploaded {shortDay(p.cv_uploaded_at, false)}</small></div></div>
                <div className="jx-acts">
                  <button type="button" className="jx-b" onClick={() => cvInput.current?.click()} disabled={busy === 'cv'}><PpIcon name="upload2" />{busy === 'cv' ? 'Uploading…' : 'Replace'}</button>
                  <button type="button" className="jx-a" onClick={viewCv}>View</button>
                </div>
              </>
            ) : (
              <>
                <p className="jx-fine" style={{ marginTop: 0 }}>Needed to unlock problem statements in team contests. PDF or Word, up to 5 MB.</p>
                <div className="jx-acts">
                  <button type="button" className="db-btn y sm" onClick={() => cvInput.current?.click()} disabled={busy === 'cv'}><PpIcon name="upload2" />{busy === 'cv' ? 'Uploading…' : 'Upload CV'}</button>
                </div>
              </>
            )}
          </section>

          <section className="jx-card">
            <div className="jx-sh"><h3>Recruiters</h3></div>
            <label className="jx-row1" onClick={(e) => { e.preventDefault(); save({ recruiter_visible: !p.recruiter_visible }); }}>
              <span>Let recruiters find me<small>Profile, CV and results</small></span><span className={`jx-sw${p.recruiter_visible ? ' on' : ''}`}><i></i></span>
            </label>
            <label className="jx-row1" onClick={(e) => { e.preventDefault(); save({ whatsapp: !p.whatsapp }); }}>
              <span>WhatsApp updates<small>Round reminders and results</small></span><span className={`jx-sw${p.whatsapp ? ' on' : ''}`}><i></i></span>
            </label>
          </section>

          <section className="jx-card">
            <div className="jx-sh"><h3>Account</h3></div>
            <ul className="jx-list jx-acc">
              {user.has_password && !user.zetheta_linked && (
                <li><div><b>Password</b><small>Change the password you sign in with</small></div><Link className="jx-b" to="/change-password">Change</Link></li>
              )}
              <li>
                <div><b>ZeTheta account</b><small>{user.zetheta_linked ? 'Connected · you sign in and play games with it' : 'Needed to play the assessment games'}</small></div>
                {user.zetheta_linked ? <span className="jx-st ok"><i></i>Connected</span>
                  : zethetaEnabled ? <button type="button" className="jx-b" onClick={connect} disabled={busy === 'zt'}>{busy === 'zt' ? 'Opening…' : 'Connect'}</button> : <span className="jx-dim">—</span>}
              </li>
              <li><div><b>Log out of all devices</b><small>If you used a shared computer</small></div><button type="button" className="jx-b" onClick={logoutAll}>Log out</button></li>
            </ul>
          </section>
        </aside>
      </div>
    </PortalMain>
  );
}
