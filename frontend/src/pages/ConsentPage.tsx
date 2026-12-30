import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import LegalPage, { sectionId } from '../components/LegalDoc';
import { authApi } from '../api/auth';
import { useAuth } from '../hooks/useAuth';
import { formatError } from '../utils/formatError';
import { CONSENT_ITEMS, CONSENT_SUMMARY, CONSENT_VERSION } from '../content/consentItems';

const REQUIRED = CONSENT_ITEMS.filter((i) => i.required);

/** A safe in-site path to return to after agreeing. */
function nextPath(raw: string | null) {
  return raw && raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/consent') ? raw : '/dashboard';
}

/**
 * The Data Consent Form: the full text, then the declaration. Participants must tick every
 * required item once per version (TermsGate sends them here); the optional marketing and
 * cookies answers can be changed here at any time.
 */
export default function ConsentPage() {
  const { user, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const current = !!user && user.consent_version === CONSENT_VERSION;
  const asked = !!user && user.role === 'participant';

  // Someone who already agreed sees their answers.
  useEffect(() => {
    if (!user || !current) return;
    const t: Record<string, boolean> = {};
    REQUIRED.forEach((i) => { t[i.key] = true; });
    t.marketing = !!user.consent_marketing;
    t.cookies = !!user.consent_cookies;
    setTicked(t);
  }, [user, current]);

  // The gate links to #declaration; scroll there once the page has rendered.
  useEffect(() => {
    if (window.location.hash === '#declaration') document.getElementById('declaration')?.scrollIntoView();
  }, []);

  const left = useMemo(() => REQUIRED.filter((i) => !ticked[i.key]).length, [ticked]);

  const submit = async () => {
    setBusy(true); setError(''); setSaved(false);
    try {
      await authApi.giveConsent(CONSENT_VERSION, CONSENT_ITEMS.filter((i) => ticked[i.key]).map((i) => i.key));
      await refresh();
      if (current) setSaved(true);
      else navigate(nextPath(params.get('next')), { replace: true });
    } catch (err) {
      setError(formatError(err, 'Could not save. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const before = (
    <div className="cf-short">
      <b className="cf-k">In short</b>
      <div className="cf-short-grid">
        {CONSENT_SUMMARY.map(([h, t]) => <div key={h}><b>{h}</b><span>{t}</span></div>)}
      </div>
      <p className="cf-note">This is a summary, not the agreement. The full text is below and it is what you are consenting to.</p>
    </div>
  );

  const after = (
    <section className="lg-sec cf-decl" id="declaration">
      <h2>Consent declaration</h2>
      {user && !asked && (
        <p>This form is for contest participants. As a {user.role}, your use of Zeckathon is covered by the <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy Policy</Link>.</p>
      )}
      {!user && <p>Please <Link to={`/login?next=${encodeURIComponent('/consent')}`}>log in</Link> to give your consent. Items marked (*) are mandatory.</p>}
      {(!user || asked) && (
        <>
          {user && (
            <p>{current
              ? 'You have agreed to this form. You can change the optional items below at any time.'
              : 'Please read each item. Items marked (*) are mandatory. Optional items start unticked and you may leave them.'}</p>
          )}
          {user && !current && (
            <button type="button" className="cf-all" onClick={() => setTicked(Object.fromEntries(CONSENT_ITEMS.map((i) => [i.key, true])))}>
              <b>Accept all</b><span>Ticks every box below, including the optional ones.</span>
            </button>
          )}
          <div className="cf-list">
            {CONSENT_ITEMS.map((i) => {
              const locked = !user || (current && i.required);
              return (
                <label key={i.key} className={`cf-item${ticked[i.key] ? ' on' : ''}${locked ? ' locked' : ''}`}>
                  <input
                    type="checkbox"
                    checked={!!ticked[i.key]}
                    disabled={locked}
                    onChange={(e) => setTicked((t) => ({ ...t, [i.key]: e.target.checked }))}
                  />
                  <span className="cf-tag">{i.required ? 'Required (*)' : 'Optional'}</span>
                  <span className="cf-text">
                    {i.text}
                    {i.section && <> <a href={`#${sectionId('consent', i.section)}`} className="cf-see">See section {i.section}</a></>}
                  </span>
                </label>
              );
            })}
          </div>
          {user && (
            <div className="cf-foot">
              <span className="cf-left">{current ? (saved ? 'Saved.' : '') : left ? `${left} of ${REQUIRED.length} still to tick` : 'All required items ticked'}</span>
              {error && <span className="cf-err">{error}</span>}
              <div className="cf-btns">
                {!current && <button type="button" className="neon-btn px-4 py-2" onClick={logout}>Log out</button>}
                <button type="button" className="neon-btn neon-btn-primary px-4 py-2" disabled={busy || (!current && left > 0)} onClick={submit}>
                  {busy ? 'Saving…' : current ? 'Save my choices' : 'Agree & Continue'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );

  return (
    <LegalPage
      doc="consent"
      title="Consent for personal data"
      sub="Collection, processing and sharing for Zeckathon contests. Zeckathon is run by Zetheta Algorithms Private Limited, CIN U62012MH2023PTC410415."
      before={before}
      after={after}
    />
  );
}
