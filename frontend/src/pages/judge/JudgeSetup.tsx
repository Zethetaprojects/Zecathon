import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { authApi } from '../../api/auth';
import { JudgeProfile, judgesApi } from '../../api/judges';
import { useAuth } from '../../hooks/useAuth';
import { formatError } from '../../utils/formatError';
import Icon from '../../components/Icon';
import PasswordInput from '../../components/PasswordInput';
import LoadingScreen from '../../components/LoadingScreen';
import { markJudgeSetupDone } from '../../components/JudgeGate';

export const INDUSTRIES = [
  'Banking & financial services', 'Investment management', 'Fintech', 'Consulting', 'Technology & software',
  'Healthcare & life sciences', 'Marketing & media', 'HR & people', 'Education & research', 'Government & public sector',
  'Startups & venture capital', 'Other',
];
export const EXPERIENCE = ['0-2 years', '3-5 years', '6-9 years', '10-15 years', '16-20 years', '20+ years'];
export const AVAILABILITY = ['Weekday evenings', 'Saturdays', 'Sundays', 'Weekday daytime'];
export const COUNTRIES = ['India', 'United Arab Emirates', 'Singapore', 'United Kingdom', 'United States', 'Other'];
export const TIMEZONES = [
  'India (IST, UTC+5:30)', 'Gulf (GST, UTC+4)', 'Singapore (SGT, UTC+8)', 'UK (GMT/BST)', 'US Eastern (ET)', 'US Pacific (PT)',
];
export const KINDS: { key: 'tech' | 'non_tech' | 'both'; title: string; text: string }[] = [
  { key: 'tech', title: 'Tech submissions', text: 'Code on GitHub, with a deck' },
  { key: 'non_tech', title: 'Non-tech submissions', text: 'Ideas, decks and documents' },
  { key: 'both', title: 'Both', text: 'Match me to any track' },
];
const PLEDGE = [
  ['Confidentiality', 'I will keep submissions, team details, scores and discussions private, during and after the contest.'],
  ['Conflict of interest', 'I will tell the Zeckathon team and step aside if I know a participant personally, have mentored a team, or have any other interest in a result.'],
  ['Fair judging', 'I will score every team against the published rubric, on the work they submit and present.'],
  ['AI as support', 'I understand that ZeTheta WorkLens reports and suggested questions are there to help me, and the final scores are mine.'],
];
const STEPS = [
  ['About you', 'Name, role and company'],
  ['Expertise & contact', 'What you judge best'],
  ['Judge pledge', 'Fair, private, conflict-free'],
];

type Form = {
  full_name: string; designation: string; company: string; industry: string; experience: string; linkedin: string; bio: string;
  areas: string[]; judges_kind: string; availability: string[]; mobile: string; city: string; country: string; timezone: string;
  linked_orgs: string; show_public: boolean; whatsapp: boolean;
};

const fromProfile = (p: JudgeProfile): Form => ({
  full_name: p.full_name || '', designation: p.designation || '', company: p.company || '', industry: p.industry || '',
  experience: p.experience || '', linkedin: p.linkedin || '', bio: p.bio || '', areas: p.areas, judges_kind: p.judges_kind || '',
  availability: p.availability, mobile: p.mobile || '', city: p.city || '', country: p.country || 'India',
  timezone: p.timezone || TIMEZONES[0], linked_orgs: p.linked_orgs || '', show_public: p.show_public, whatsapp: p.whatsapp,
});

// The server's rules (schemas.check_password_strength), checked here so the judge sees why.
const SYMBOLS = "!@#$%^&*()_+-=[]{}|;':\",./<>?";
const passwordProblem = (v: string) =>
  v.length < 8 ? 'Use at least 8 characters'
    : !/[a-zA-Z]/.test(v) ? 'Add at least one letter'
      : !/[0-9]/.test(v) ? 'Add at least one number'
        : ![...v].some((c) => SYMBOLS.includes(c)) ? 'Add at least one symbol, e.g. ! @ # $ %'
          : '';

const stepOneDone = (f: Form) => Boolean(f.full_name && f.designation && f.company && f.industry && f.experience && f.linkedin);
const stepTwoDone = (f: Form) => Boolean(f.areas.length && f.judges_kind && f.availability.length && f.mobile && f.city && f.country && f.timezone);

/** Space or Enter activates a div that acts as a button. */
const keys = (fn: () => void) => ({
  role: 'button' as const,
  tabIndex: 0,
  onClick: fn,
  onKeyDown: (e: React.KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      fn();
    }
  },
});

export function SetupShell({ children, judge = true }: { children: React.ReactNode; judge?: boolean }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  return (
    <div className={`v2-root zk-shell min-h-screen flex flex-col jx-page${judge ? ' jt' : ''}`}>
      <div className="v2-aur1" aria-hidden="true"></div>
      <div className="v2-aur2" aria-hidden="true"></div>
      <div className="v2-dots" aria-hidden="true"></div>
      <header className="v2-nav">
        <div className="v2-wrap v2-navin">
          <Link to="/" className="v2-brand">
            <img src="/zeckathon-emblem.png" alt="Zeckathon logo" />
            <span>
              <b className="v2-bt">ZECKATHON</b>
              <small>by Zetheta</small>
            </span>
          </Link>
          <span className="jo-ph0"></span>
          <div className="v2-navr">
            <span className="jo-help">
              Need help? <a href="mailto:contactus@zetheta.com">contactus@zetheta.com</a>
            </span>
            <button type="button" className="db-out" onClick={() => { logout(); navigate('/'); }}>Log out</button>
          </div>
        </div>
      </header>
      {children}
      <footer className="v2-foot">
        <div className="v2-wrap">
          <div className="v2-fbot">
            <span>Need help? Reach out at <a href="mailto:contactus@zetheta.com">contactus@zetheta.com</a></span>
            <span>© {new Date().getFullYear()} Zetheta Algorithms Private Limited. All rights reserved.</span>
            <span><Link to="/privacy">Privacy Policy</Link> · <Link to="/terms">Terms of Service</Link></span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function JudgeSetup() {
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const step = Math.min(3, Math.max(1, Number(params.get('step')) || 1));
  const [profile, setProfile] = useState<JudgeProfile | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [pw, setPw] = useState({ next: '', again: '' });
  const [pledge, setPledge] = useState<boolean[]>([false, false, false, false]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    judgesApi.me().then(({ data }) => {
      setProfile(data);
      setForm(fromProfile(data));
      if (data.pledge_signed_at) setPledge([true, true, true, true]);
    }).catch((err) => setError(formatError(err, 'Could not load your profile')));
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);

  // Setup can't be skipped: until it is finished, a judge can't open a step whose earlier steps are incomplete.
  const reachable = !profile ? 1 : profile.setup_done_at ? 3
    : user?.must_change_password || !stepOneDone(fromProfile(profile)) ? 1 : !stepTwoDone(fromProfile(profile)) ? 2 : 3;
  useEffect(() => {
    if (profile && step > reachable) setParams({ step: String(reachable) }, { replace: true });
  }, [profile, step, reachable, setParams]);

  if (!form || !profile) {
    return error ? <SetupShell><main className="jo-main"><div className="v2-wrap"><p className="jo-alert">{error}</p></div></main></SetupShell>
      : <LoadingScreen message="Loading your judge profile…" />;
  }

  const mustSetPassword = Boolean(user?.must_change_password);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => (f ? { ...f, [k]: v } : f));
    setErrors((e) => ({ ...e, [k]: '' }));
  };
  const toggle = (k: 'areas' | 'availability', v: string, max?: number) => {
    const list = form[k];
    if (list.includes(v)) set(k, list.filter((x) => x !== v));
    else if (!max || list.length < max) set(k, [...list, v]);
  };
  const backToProfile = params.get('from') === 'profile';
  const go = (n: number) => setParams(backToProfile ? { step: String(n), from: 'profile' } : { step: String(n) });
  const after = (n: number) => (backToProfile ? navigate('/profile') : go(n));

  const need = (fields: (keyof Form)[]) => {
    const missing: Record<string, string> = {};
    fields.forEach((f) => {
      const v = form[f];
      if (Array.isArray(v) ? !v.length : !String(v).trim()) missing[f] = 'Required';
    });
    return missing;
  };

  const saveStep1 = async () => {
    const missing = need(['full_name', 'designation', 'company', 'industry', 'experience', 'linkedin']);
    if (mustSetPassword) {
      const weak = passwordProblem(pw.next);
      if (weak) missing.pw = weak;
      else if (pw.next !== pw.again) missing.pw2 = "The two passwords don't match";
    }
    setErrors(missing);
    if (Object.keys(missing).length) return;
    setBusy(true);
    setError('');
    try {
      if (mustSetPassword) {
        await authApi.changePassword('', pw.next);
        await refresh();
      }
      const { full_name, designation, company, industry, experience, linkedin, bio } = form;
      const { data } = await judgesApi.update({ full_name, designation, company, industry, experience, linkedin, bio });
      setProfile(data);
      after(2);
    } catch (err) {
      setError(formatError(err, 'Could not save'));
    } finally {
      setBusy(false);
    }
  };

  const saveStep2 = async () => {
    const missing = need(['areas', 'judges_kind', 'availability', 'mobile', 'city', 'country', 'timezone']);
    setErrors(missing);
    if (Object.keys(missing).length) return;
    setBusy(true);
    setError('');
    try {
      const { areas, judges_kind, availability, mobile, city, country, timezone } = form;
      const { data } = await judgesApi.update({
        areas, judges_kind: judges_kind as JudgeProfile['judges_kind'], availability, mobile, city, country, timezone,
      });
      setProfile(data);
      after(3);
    } catch (err) {
      setError(formatError(err, 'Could not save'));
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    if (pledge.some((p) => !p)) {
      setErrors({ pledge: 'Tick all four commitments to finish' });
      return;
    }
    setBusy(true);
    setError('');
    try {
      await judgesApi.update({
        linked_orgs: form.linked_orgs, show_public: form.show_public, whatsapp: form.whatsapp, pledge: true, finish: true,
      });
      markJudgeSetupDone();
      navigate(backToProfile ? '/profile' : '/dashboard', { replace: true });
    } catch (err) {
      setError(formatError(err, 'Could not finish setup'));
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    try {
      const { data } = await judgesApi.uploadPhoto(file);
      setProfile(data);
    } catch (err) {
      setError(formatError(err, 'Could not upload the photo'));
    }
  };

  const done = [stepOneDone(form) && !mustSetPassword, stepTwoDone(form), Boolean(profile.pledge_signed_at)];
  const field = (k: keyof Form, label: string, icon: string | null, placeholder: string, opts: { required?: boolean; full?: boolean; max?: number } = {}) => (
    <div className={`jo-f${opts.full ? ' full' : ''}`}>
      <label htmlFor={`jo-${k}`}>{label}{opts.required !== false ? <em>*</em> : <small>Optional</small>}</label>
      <div className={`jo-in${errors[k] ? ' bad' : ''}`}>
        {icon && <Icon name={icon} />}
        <input id={`jo-${k}`} value={String(form[k] ?? '')} maxLength={opts.max ?? 120} placeholder={placeholder}
          onChange={(e) => set(k, e.target.value as Form[typeof k])} />
      </div>
      {errors[k] && <p className="jo-err">{errors[k]}</p>}
    </div>
  );
  const select = (k: keyof Form, label: string, icon: string | null, options: string[], placeholder: string) => (
    <div className="jo-f">
      <label htmlFor={`jo-${k}`}>{label}<em>*</em></label>
      <div className={`jo-in${errors[k] ? ' bad' : ''}`}>
        {icon && <Icon name={icon} />}
        <select id={`jo-${k}`} required value={String(form[k] ?? '')} onChange={(e) => set(k, e.target.value as Form[typeof k])}>
          <option value="">{placeholder}</option>
          {options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
        <Icon name="chevron" />
      </div>
      {errors[k] && <p className="jo-err">{errors[k]}</p>}
    </div>
  );

  return (
    <SetupShell>
      <main className="jo-main">
        <div className="v2-wrap">
          <div className="jo-grid">
            <aside className="jo-side">
              <div className="jo-badge"><Icon name="star" />Judges' panel</div>
              <h1>Welcome to the <span>Zeckathon</span> judges' panel</h1>
              <p className="jo-lead">
                Thank you for judging with us. Three quick steps to set up your judge profile: it takes about two minutes, and you only do it once.
              </p>
              <ol className="jo-steps">
                {STEPS.map(([title, sub], i) => (
                  <li key={title} className={i + 1 === step ? 'now' : done[i] ? 'done' : ''}>
                    <span>{done[i] && i + 1 !== step ? <Icon name="check" /> : i + 1}</span>
                    <div><b>{title}</b><small>{sub}</small></div>
                  </li>
                ))}
              </ol>
              <div className="jo-why">
                <Icon name="eye" />
                <p><b>Why we ask.</b> Organisers match judges to tracks by expertise, and participants see your name, role and company on the contest page if you agree in step 3.</p>
              </div>
            </aside>

            <section className="jo-card">
              <div className="jo-top"><small>Step {step} of 3</small><div className="jo-bar"><i style={{ width: `${Math.round((step / 3) * 100)}%` }}></i></div></div>
              {error && <p className="jo-alert" role="alert">{error}</p>}

              {step === 1 && (
                <>
                  <h2>About you</h2>
                  <p className="jo-sub">This is how participants and organisers will know you.</p>
                  <div className="jo-photo">
                    <span className="jo-av">{profile.photo_path ? <img src={profile.photo_path} alt="" /> : <Icon name="camera" />}</span>
                    <div><b>Profile photo</b><p>Optional. Shown with your name on contest pages. JPG or PNG, up to 2 MB.</p></div>
                    <input ref={photoInput} type="file" accept=".jpg,.jpeg,.png,.webp" hidden onChange={(e) => upload(e.target.files?.[0])} />
                    <button type="button" className="jo-ghost" onClick={() => photoInput.current?.click()}>
                      {profile.photo_path ? 'Change photo' : 'Upload photo'}
                    </button>
                  </div>
                  <div className="jo-form">
                    {field('full_name', 'Full name', 'user', 'Your full name')}
                    {field('designation', 'Designation / occupation', 'briefcase', 'e.g. VP, Investment Banking')}
                    {field('company', 'Company / organisation', 'building', 'Your firm or institution')}
                    {select('industry', 'Industry', null, INDUSTRIES, 'Select your industry')}
                    {select('experience', 'Years of experience', null, EXPERIENCE, 'Select')}
                    {field('linkedin', 'LinkedIn profile', 'link', 'linkedin.com/in/your-name', { max: 200 })}
                    <div className="jo-f full">
                      <label htmlFor="jo-bio">Short bio<small>Optional</small></label>
                      <div className="jo-in">
                        <textarea id="jo-bio" rows={2} maxLength={300} value={form.bio} placeholder="Two or three lines about your work, shown on the contest page"
                          onChange={(e) => set('bio', e.target.value)} />
                      </div>
                      <p className="jo-note">Up to 300 characters.</p>
                    </div>
                  </div>
                  {mustSetPassword && (
                    <>
                      <div className="jo-sec">
                        <h3><Icon name="lock" />Set your own password</h3>
                        <p>You signed in with the login details we sent you. Choose a new password to keep your account secure.</p>
                      </div>
                      <div className="jo-form">
                        <div className="jo-f">
                          <label>Login email<em>*</em></label>
                          <div className="jo-in lock"><Icon name="at" /><span className="jo-v">{profile.email}</span><Icon name="lock" className="pg-ic jo-lk" /></div>
                        </div>
                        <div className="jo-sp"></div>
                        <div className="jo-f">
                          <label htmlFor="jo-pw">New password<em>*</em></label>
                          <div className={`jo-in${errors.pw ? ' bad' : ''}`}>
                            <Icon name="lock" />
                            <PasswordInput id="jo-pw" value={pw.next} autoComplete="new-password" placeholder="At least 8 characters"
                              onChange={(e) => { setPw({ ...pw, next: e.target.value }); setErrors((x) => ({ ...x, pw: '' })); }} />
                          </div>
                          {errors.pw ? <p className="jo-err">{errors.pw}</p> : <p className="jo-note">8+ characters with a letter, a number and a symbol.</p>}
                        </div>
                        <div className="jo-f">
                          <label htmlFor="jo-pw2">Confirm new password<em>*</em></label>
                          <div className={`jo-in${errors.pw2 ? ' bad' : ''}`}>
                            <Icon name="lock" />
                            <PasswordInput id="jo-pw2" value={pw.again} autoComplete="new-password" placeholder="Type it again"
                              onChange={(e) => { setPw({ ...pw, again: e.target.value }); setErrors((x) => ({ ...x, pw2: '' })); }} />
                          </div>
                          {errors.pw2 && <p className="jo-err">{errors.pw2}</p>}
                        </div>
                      </div>
                    </>
                  )}
                  <div className="jo-foot">
                    <span className="jo-save">{mustSetPassword ? 'Set your password to continue' : 'Your details are saved as you go'}</span>
                    <div className="jo-fr">
                      <button type="button" className="db-btn y" onClick={saveStep1} disabled={busy}>
                        {busy ? 'Saving…' : 'Save & continue'} <Icon name="right" />
                      </button>
                    </div>
                  </div>
                </>
              )}

              {step === 2 && (
                <>
                  <h2>Expertise & contact</h2>
                  <p className="jo-sub">We use this to match you to the right tracks and sessions.</p>
                  <div className="jo-blk">
                    <label>Areas of expertise<em>*</em><small className="jo-r">Pick up to 4</small></label>
                    <div className="jo-chips">
                      {profile.area_choices.map((a) => (
                        <span key={a} className={`jo-chip${form.areas.includes(a) ? ' on' : ''}`} aria-pressed={form.areas.includes(a)} {...keys(() => toggle('areas', a, 4))}>
                          {form.areas.includes(a) && <Icon name="check" />}{a}
                        </span>
                      ))}
                    </div>
                    {errors.areas && <p className="jo-err">Pick at least one area</p>}
                  </div>
                  <div className="jo-blk">
                    <label>What would you like to judge?<em>*</em></label>
                    <div className="jo-opts" role="radiogroup">
                      {KINDS.map((k) => (
                        <div key={k.key} className={`jo-opt${form.judges_kind === k.key ? ' on' : ''}`} aria-checked={form.judges_kind === k.key}
                          {...keys(() => set('judges_kind', k.key))} role="radio">
                          <span className="jo-rd"></span><div><b>{k.title}</b><p>{k.text}</p></div>
                        </div>
                      ))}
                    </div>
                    {errors.judges_kind && <p className="jo-err">Choose one</p>}
                  </div>
                  <div className="jo-blk">
                    <label>When are you usually free to judge?<em>*</em></label>
                    <div className="jo-chips">
                      {AVAILABILITY.map((a) => (
                        <span key={a} className={`jo-chip${form.availability.includes(a) ? ' on' : ''}`} aria-pressed={form.availability.includes(a)} {...keys(() => toggle('availability', a))}>
                          {form.availability.includes(a) && <Icon name="check" />}{a}
                        </span>
                      ))}
                    </div>
                    {errors.availability && <p className="jo-err">Pick at least one</p>}
                  </div>
                  <div className="jo-sec">
                    <h3><Icon name="phone" />Contact for judging days</h3>
                    <p>Only the Zeckathon team uses these, to share session links and reach you on the day.</p>
                  </div>
                  <div className="jo-form">
                    {field('mobile', 'Mobile / WhatsApp', 'phone', '+91 98xxx xxxxx', { max: 25 })}
                    {field('city', 'City', 'pin', 'e.g. Mumbai')}
                    {select('country', 'Country', 'globe', COUNTRIES, 'Select')}
                    <div className="jo-f">
                      <label htmlFor="jo-timezone">Time zone<em>*</em></label>
                      <div className="jo-in">
                        <Icon name="clock" />
                        <select id="jo-timezone" value={form.timezone} onChange={(e) => set('timezone', e.target.value)}>
                          {TIMEZONES.map((t) => <option key={t} value={t}>{t}</option>)}
                        </select>
                        <Icon name="chevron" />
                      </div>
                      <p className="jo-note">Session times are shown in India time (IST).</p>
                    </div>
                  </div>
                  <div className="jo-foot">
                    <button type="button" className="jo-back" onClick={() => go(1)}><Icon name="left" />Back</button>
                    <div className="jo-fr">
                      <button type="button" className="db-btn y" onClick={saveStep2} disabled={busy}>
                        {busy ? 'Saving…' : 'Save & continue'} <Icon name="right" />
                      </button>
                    </div>
                  </div>
                </>
              )}

              {step === 3 && (
                <>
                  <h2>Judge pledge</h2>
                  <p className="jo-sub">Four short commitments that keep judging fair for every team.</p>
                  <div className="jo-pls">
                    {PLEDGE.map(([title, text], i) => (
                      <div key={title} className="jo-pl" role="checkbox" aria-checked={pledge[i]} tabIndex={0}
                        onClick={() => { setPledge(pledge.map((p, j) => (j === i ? !p : p))); setErrors({}); }}
                        onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setPledge(pledge.map((p, j) => (j === i ? !p : p))); } }}>
                        <span className={`jo-cb${pledge[i] ? ' on' : ''}`}>{pledge[i] && <Icon name="check" />}</span>
                        <div><b>{title}</b><p>{text}</p></div>
                      </div>
                    ))}
                  </div>
                  {errors.pledge && <p className="jo-err">{errors.pledge}</p>}
                  <div className="jo-form one">
                    <div className="jo-f full">
                      <label htmlFor="jo-orgs">Colleges or companies you are closely linked with<small>Optional</small></label>
                      <div className="jo-in">
                        <input id="jo-orgs" value={form.linked_orgs} maxLength={500} placeholder="e.g. your alma mater, employer or companies you advise"
                          onChange={(e) => set('linked_orgs', e.target.value)} />
                      </div>
                      <p className="jo-note">Helps us avoid assigning you teams you are connected with.</p>
                    </div>
                  </div>
                  <div className="jo-sec"><h3><Icon name="eye" />Your public listing</h3></div>
                  <div className="jo-tg" {...keys(() => set('show_public', !form.show_public))} role="switch" aria-checked={form.show_public}>
                    <div><b>Show me as a judge on contest pages</b><p>Your photo, name, designation and company appear on the contests you judge.</p></div>
                    <span className={`jo-sw${form.show_public ? ' on' : ''}`}><i></i></span>
                  </div>
                  <div className="jo-tg" {...keys(() => set('whatsapp', !form.whatsapp))} role="switch" aria-checked={form.whatsapp}>
                    <div><b>Updates on WhatsApp</b><p>Session reminders and links. Email updates are always on.</p></div>
                    <span className={`jo-sw${form.whatsapp ? ' on' : ''}`}><i></i></span>
                  </div>
                  <p className="jo-terms">
                    By finishing setup you agree to the Zeckathon <Link to="/terms">Terms of Service</Link> and <Link to="/privacy">Privacy Policy</Link>.
                  </p>
                  <div className="jo-foot">
                    <button type="button" className="jo-back" onClick={() => go(2)}><Icon name="left" />Back</button>
                    <div className="jo-fr">
                      <button type="button" className="db-btn y" onClick={finish} disabled={busy}>
                        {busy ? 'Saving…' : profile.setup_done_at ? 'Save' : 'Finish setup'} <Icon name="right" />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </section>
          </div>
        </div>
      </main>
    </SetupShell>
  );
}
