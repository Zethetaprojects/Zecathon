import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { cvApi } from '../../api/cv';
import { ParticipantProfile, participantsApi } from '../../api/participants';
import { useAuth } from '../../hooks/useAuth';
import { formatError } from '../../utils/formatError';
import LoadingScreen from '../../components/LoadingScreen';
import { SetupShell } from '../judge/JudgeSetup';
import PpIcon from './PpIcon';
import { markParticipantSetupPassed } from './common';

const STEPS = [
  ['About you', 'Name, college and course'],
  ['Skills & CV', "What you're good at"],
];
// Graduates of any year as well as students: newest first, from six years ahead back to 1970.
const YEARS = Array.from({ length: new Date().getFullYear() + 6 - 1970 + 1 }, (_, i) => new Date().getFullYear() + 6 - i);
const CV_TYPES = '.pdf,.doc,.docx';
const MAX_CV = 5 * 1024 * 1024; // the server's limit (routers/cv.py)

type Form = {
  full_name: string; mobile: string; college: string; course: string; grad_year: string; city: string;
  interests: string[]; skills: string[]; linkedin: string; github: string; recruiter_visible: boolean;
};

const fromProfile = (p: ParticipantProfile): Form => ({
  full_name: p.full_name || '', mobile: p.mobile || '', college: p.college || '', course: p.course || '',
  grad_year: p.grad_year ? String(p.grad_year) : '', city: p.city || '', interests: p.interests, skills: p.skills,
  linkedin: p.linkedin || '', github: p.github || '', recruiter_visible: p.recruiter_visible,
});

const STEP_ONE: (keyof Form)[] = ['full_name', 'mobile', 'college', 'course', 'grad_year', 'city'];
const stepOneDone = (f: Form) => STEP_ONE.every((k) => String(f[k]).trim());

/** Space or Enter activates an element that acts as a button. */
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

export default function ParticipantSetup() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const step = params.get('step') === '2' ? 2 : 1;
  const backToProfile = params.get('from') === 'profile';
  const [profile, setProfile] = useState<ParticipantProfile | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cvBusy, setCvBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const cvInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    participantsApi.me().then(({ data }) => {
      setProfile(data);
      setForm(fromProfile(data));
    }).catch((err) => setError(formatError(err, 'Could not load your profile')));
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);

  if (!form || !profile) {
    return error ? <SetupShell judge={false}><main className="jo-main"><div className="v2-wrap"><p className="jo-alert">{error}</p></div></main></SetupShell>
      : <LoadingScreen message="Loading your profile…" />;
  }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => (f ? { ...f, [k]: v } : f));
    setErrors((e) => ({ ...e, [k]: '' }));
  };
  const toggle = (k: 'interests' | 'skills', v: string, max?: number) => {
    const list = form[k];
    if (list.includes(v)) set(k, list.filter((x) => x !== v));
    else if (!max || list.length < max) set(k, [...list, v]);
  };
  const go = (n: number) => setParams(backToProfile ? { step: String(n), from: 'profile' } : { step: String(n) });
  const leave = () => {
    markParticipantSetupPassed();
    navigate(backToProfile ? '/profile' : '/dashboard', { replace: true });
  };

  const skip = async () => {
    setBusy(true);
    try {
      await participantsApi.update({ skip: true });
    } catch {
      // Skipping only saves a reminder; go on even if it fails.
    }
    setBusy(false);
    leave();
  };

  const saveStep1 = async () => {
    const missing: Record<string, string> = {};
    STEP_ONE.forEach((k) => {
      if (!String(form[k]).trim()) missing[k] = 'Required';
    });
    if (form.mobile && (form.mobile.match(/\d/g) || []).length < 8) missing.mobile = 'Enter a valid mobile number';
    setErrors(missing);
    if (Object.keys(missing).length) return;
    setBusy(true);
    setError('');
    try {
      const { full_name, mobile, college, course, grad_year, city } = form;
      const { data } = await participantsApi.update({ full_name, mobile, college, course, grad_year: Number(grad_year), city });
      setProfile(data);
      refresh();
      if (backToProfile) navigate('/profile');
      else go(2);
    } catch (err) {
      setError(formatError(err, 'Could not save'));
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    const missing: Record<string, string> = {};
    if (!form.interests.length) missing.interests = 'Pick at least one track';
    if (!form.skills.length) missing.skills = 'Pick at least one skill';
    if (!profile.has_cv) missing.cv = 'Upload your CV';
    setErrors(missing);
    if (Object.keys(missing).length) return;
    if (!stepOneDone(form)) {
      go(1);
      setError('Fill in step 1 first.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { interests, skills, linkedin, github, recruiter_visible } = form;
      await participantsApi.update({ interests, skills, linkedin, github, recruiter_visible, finish: true });
      leave();
    } catch (err) {
      setError(formatError(err, 'Could not finish setup'));
    } finally {
      setBusy(false);
    }
  };

  const uploadPhoto = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    try {
      const { data } = await participantsApi.uploadPhoto(file);
      setProfile(data);
    } catch (err) {
      setError(formatError(err, 'Could not upload the photo'));
    }
  };

  const uploadCv = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.(pdf|docx?)$/i.test(file.name)) return setErrors((e) => ({ ...e, cv: 'Upload a PDF or Word file' }));
    if (file.size > MAX_CV) return setErrors((e) => ({ ...e, cv: 'The CV can be up to 5 MB' }));
    setCvBusy(true);
    setErrors((e) => ({ ...e, cv: '' }));
    try {
      await cvApi.upload(file);
      const { data } = await participantsApi.me();
      setProfile(data);
      refresh();
    } catch (err) {
      setErrors((e) => ({ ...e, cv: formatError(err, 'Could not upload your CV') }));
    } finally {
      setCvBusy(false);
    }
  };

  const done = [stepOneDone(fromProfile(profile)), Boolean(profile.setup_done_at)];
  const field = (k: keyof Form, label: string, icon: string, placeholder: string, max = 120) => (
    <div className="jo-f">
      <label htmlFor={`pp-${k}`}>{label}<em>*</em></label>
      <div className={`jo-in${errors[k] ? ' bad' : ''}`}>
        <PpIcon name={icon} />
        <input id={`pp-${k}`} value={String(form[k] ?? '')} maxLength={max} placeholder={placeholder}
          onChange={(e) => set(k, e.target.value as Form[typeof k])} />
      </div>
      {errors[k] && <p className="jo-err">{errors[k]}</p>}
    </div>
  );
  const select = (k: keyof Form, label: string, icon: string, options: string[], placeholder: string) => (
    <div className="jo-f">
      <label htmlFor={`pp-${k}`}>{label}<em>*</em></label>
      <div className={`jo-in${errors[k] ? ' bad' : ''}`}>
        <PpIcon name={icon} />
        <select id={`pp-${k}`} required value={String(form[k] ?? '')} onChange={(e) => set(k, e.target.value as Form[typeof k])}>
          <option value="">{placeholder}</option>
          {options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
        <PpIcon name="sel" className="jo-sel" />
      </div>
      {errors[k] && <p className="jo-err">{errors[k]}</p>}
    </div>
  );
  const chips = (k: 'interests' | 'skills', choices: string[], max?: number) => (
    <div className="jo-chips">
      {choices.map((a) => (
        <span key={a} className={`jo-chip${form[k].includes(a) ? ' on' : ''}`} aria-pressed={form[k].includes(a)} {...keys(() => toggle(k, a, max))}>
          {form[k].includes(a) && <PpIcon name="check" />}{a}
        </span>
      ))}
    </div>
  );
  const skipLink = !profile.setup_done_at && !backToProfile && (
    <button type="button" className="jo-skip" onClick={skip} disabled={busy}>Skip<span className="jo-sl"> for now</span></button>
  );

  return (
    <SetupShell judge={false}>
      <main className="jo-main">
        <div className="v2-wrap">
          <div className="jo-grid">
            <aside className="jo-side">
              <div className="jo-badge pp-badge"><PpIcon name="sparkle" />Participant</div>
              <h1>Let's get you <span>contest-ready</span></h1>
              <p className="jo-lead">Two quick steps, about two minutes. Organisers and recruiters see this profile when you compete.</p>
              <ol className="jo-steps">
                {STEPS.map(([title, sub], i) => (
                  <li key={title} className={i + 1 === step ? 'now' : done[i] ? 'done' : ''}>
                    <span>{done[i] && i + 1 !== step ? <PpIcon name="check" /> : i + 1}</span>
                    <div><b>{title}</b><small>{sub}</small></div>
                  </li>
                ))}
              </ol>
              <div className="jo-why pp-why">
                <PpIcon name="lock" />
                <p><b>Your CV unlocks problem statements.</b> In team contests, the problem statement opens only when every member has uploaded a CV.</p>
              </div>
            </aside>

            <section className="jo-card">
              <div className="jo-top"><small>Step {step} of 2</small><div className="jo-bar"><i style={{ width: `${step * 50}%` }}></i></div></div>
              {error && <p className="jo-alert" role="alert">{error}</p>}

              {step === 1 && (
                <>
                  <h2>About you</h2>
                  <p className="jo-sub">So teammates, organisers and recruiters know who you are.</p>
                  <div className="jo-photo">
                    <span className="jo-av">{profile.photo_path ? <img src={profile.photo_path} alt="" /> : <PpIcon name="camera" />}</span>
                    <div><b>Profile photo</b><p>Optional. Shown on your team and to recruiters. JPG or PNG, up to 2 MB.</p></div>
                    <input ref={photoInput} type="file" accept=".jpg,.jpeg,.png,.webp" hidden onChange={(e) => uploadPhoto(e.target.files?.[0])} />
                    <button type="button" className="jo-ghost" onClick={() => photoInput.current?.click()}>
                      {profile.photo_path ? 'Change photo' : 'Upload photo'}
                    </button>
                  </div>
                  <div className="jo-form">
                    {field('full_name', 'Full name', 'user', 'As on your college ID')}
                    {field('mobile', 'Mobile / WhatsApp', 'phone', '+91  98xxx xxxxx', 25)}
                    {field('college', 'College / university', 'college', 'Start typing your college')}
                    {select('course', 'Course', 'book', profile.course_choices, 'e.g. B.Tech, BBA, B.Com, MBA')}
                    {select('grad_year', 'Year of graduation (or expected)', 'calendar', YEARS.map(String), 'Select')}
                    {field('city', 'City', 'pin', 'e.g. Pune')}
                    <div className="jo-f">
                      <label>Login email<em>*</em></label>
                      <div className="jo-in lock"><PpIcon name="at" /><span className="jo-v">{profile.email}</span><PpIcon name="lk" className="jo-lk" /></div>
                    </div>
                  </div>
                  <div className="jo-foot">
                    <span className="jo-save">Your details are saved as you go</span>
                    <div className="jo-fr">
                      {skipLink}
                      <button type="button" className="db-btn y" onClick={saveStep1} disabled={busy}>
                        {busy ? 'Saving…' : backToProfile ? 'Save' : 'Save & continue'} <PpIcon name="right" />
                      </button>
                    </div>
                  </div>
                </>
              )}

              {step === 2 && (
                <>
                  <h2>Skills &amp; CV</h2>
                  <p className="jo-sub">We use this to suggest contests and match you with recruiters.</p>
                  <div className="jo-blk">
                    <label>Tracks you're interested in<em>*</em><small className="jo-r">Pick up to 3</small></label>
                    {chips('interests', profile.interest_choices, 3)}
                    {errors.interests && <p className="jo-err">{errors.interests}</p>}
                  </div>
                  <div className="jo-blk">
                    <label>Your skills<em>*</em><small className="jo-r">Pick any</small></label>
                    {chips('skills', profile.skill_choices)}
                    {errors.skills && <p className="jo-err">{errors.skills}</p>}
                  </div>
                  <div className="jo-blk">
                    <label>Your CV<em>*</em></label>
                    <input ref={cvInput} type="file" accept={CV_TYPES} hidden onChange={(e) => { uploadCv(e.target.files?.[0]); e.target.value = ''; }} />
                    <div className={`pp-drop${drag ? ' on' : ''}`} {...keys(() => cvInput.current?.click())}
                      onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
                      onDrop={(e) => { e.preventDefault(); setDrag(false); uploadCv(e.dataTransfer.files?.[0]); }}>
                      <PpIcon name={profile.has_cv ? 'check' : 'upload2'} />
                      {cvBusy ? (
                        <div><b>Uploading…</b><p>Please wait.</p></div>
                      ) : profile.has_cv ? (
                        <div><b>{profile.cv_filename || 'Your CV'} · <u>replace</u></b><p>Uploaded. Drop a new file here to replace it.</p></div>
                      ) : (
                        <div><b>Drop your CV here, or <u>browse</u></b><p>PDF, up to 5 MB. Needed to unlock problem statements.</p></div>
                      )}
                    </div>
                    {errors.cv && <p className="jo-err">{errors.cv}</p>}
                  </div>
                  <div className="jo-form">
                    <div className="jo-f">
                      <label htmlFor="pp-linkedin">LinkedIn<small>Optional</small></label>
                      <div className="jo-in"><PpIcon name="link" />
                        <input id="pp-linkedin" value={form.linkedin} maxLength={200} placeholder="linkedin.com/in/your-name" onChange={(e) => set('linkedin', e.target.value)} />
                      </div>
                    </div>
                    <div className="jo-f">
                      <label htmlFor="pp-github">GitHub<small>Optional</small></label>
                      <div className="jo-in"><PpIcon name="github" />
                        <input id="pp-github" value={form.github} maxLength={200} placeholder="github.com/your-handle" onChange={(e) => set('github', e.target.value)} />
                      </div>
                      <p className="jo-note">Needed for tech tracks, where you submit a repo.</p>
                    </div>
                  </div>
                  <div className="jo-pl pp-tg" {...keys(() => set('recruiter_visible', !form.recruiter_visible))} role="switch" aria-checked={form.recruiter_visible}>
                    <span className={`jo-sw${form.recruiter_visible ? ' on' : ''}`}><i></i></span>
                    <div><b>Let recruiters find me</b><p>Hiring partners can see your profile, CV and contest results.</p></div>
                  </div>
                  <div className="jo-foot">
                    {backToProfile ? <span></span> : <button type="button" className="jo-back" onClick={() => go(1)}><PpIcon name="back" className="jo-flip" />Back</button>}
                    <div className="jo-fr">
                      {skipLink}
                      <button type="button" className="db-btn y" onClick={finish} disabled={busy || cvBusy}>
                        {busy ? 'Saving…' : profile.setup_done_at ? 'Save' : 'Finish setup'} <PpIcon name="right" />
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
