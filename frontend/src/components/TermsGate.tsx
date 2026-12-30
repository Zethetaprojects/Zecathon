import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { authApi } from '../api/auth';
import { useAuth } from '../hooks/useAuth';
import { formatError } from '../utils/formatError';

const LEGAL_PATHS = ['/terms', '/privacy', '/consent', '/refund-policy', '/payment-terms'];

/**
 * Participants must fill in the current Data Consent Form (/consent) before using the site,
 * once per version of the form. Other signed-in users (judges, staff, employers) accept the
 * Terms and Privacy Policy once with a single tick.
 */
export default function TermsGate() {
  const { user, refresh, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Let people read the documents they're agreeing to.
  if (!user || LEGAL_PATHS.includes(location.pathname)) return null;
  if (user.consent_needed) {
    const next = encodeURIComponent(location.pathname + location.search);
    const updated = !!user.consent_version || !!user.accepted_terms_at;
    return (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 px-4" role="dialog" aria-modal="true" aria-labelledby="terms-gate-title">
        <div className="glass-panel max-w-md w-full p-6 sm:p-8">
          <h2 id="terms-gate-title" className="font-pixel text-base text-white mb-3">{updated ? 'Our terms have changed' : 'Before you continue'}</h2>
          <p className="text-sm text-slate-300 mb-5 leading-relaxed">
            {updated ? 'We have published new Zeckathon Terms, Privacy Policy, Refund Policy, Payment Terms and a Data Consent Form. ' : ''}
            Please read the consent form and tick the items to keep using your account. It takes about two minutes.
          </p>
          <div className="flex flex-wrap gap-3 justify-end">
            <button type="button" className="neon-btn px-4 py-2" onClick={logout}>Log out</button>
            <button type="button" className="neon-btn neon-btn-primary px-4 py-2" onClick={() => navigate(`/consent?next=${next}#declaration`)}>
              Read and agree
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (user.accepted_terms_at) return null;

  const accept = async () => {
    setBusy(true);
    setError('');
    try {
      await authApi.acceptTerms();
      await refresh();
    } catch (err) {
      setError(formatError(err, 'Could not save. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 px-4" role="dialog" aria-modal="true" aria-labelledby="terms-gate-title">
      <div className="glass-panel max-w-md w-full p-6 sm:p-8">
        <h2 id="terms-gate-title" className="font-pixel text-base text-white mb-3">Before you continue</h2>
        <p className="text-sm text-slate-300 mb-5 leading-relaxed">
          Please read and accept the Zeckathon Terms and Privacy Policy to keep using your account.
        </p>
        <label className="flex items-start gap-3 text-sm text-slate-300 mb-5 cursor-pointer">
          <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          <span>
            I agree to the <Link to="/terms" target="_blank" className="text-neon-yellow underline">Terms</Link>,{' '}
            <Link to="/privacy" target="_blank" className="text-neon-yellow underline">Privacy Policy</Link>,{' '}
            <Link to="/refund-policy" target="_blank" className="text-neon-yellow underline">Refund Policy</Link> and{' '}
            <Link to="/payment-terms" target="_blank" className="text-neon-yellow underline">Payment Terms</Link>, and confirm I am 18 or older.
          </span>
        </label>
        {error && <p className="text-sm text-neon-pink mb-4">{error}</p>}
        <div className="flex flex-wrap gap-3 justify-end">
          <button type="button" className="neon-btn px-4 py-2" onClick={logout}>Log out</button>
          <button type="button" className="neon-btn neon-btn-primary px-4 py-2" disabled={!checked || busy} onClick={accept}>
            {busy ? 'Saving…' : 'Accept and continue'}
          </button>
        </div>
      </div>
    </div>
  );
}
