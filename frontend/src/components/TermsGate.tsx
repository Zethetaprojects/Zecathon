import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { authApi } from '../api/auth';
import { useAuth } from '../hooks/useAuth';
import { formatError } from '../utils/formatError';

/**
 * Asks signed-in users to accept the Terms and Privacy Policy once: people who signed
 * up with ZeTheta, accounts created by staff, and accounts from before the Terms existed.
 */
export default function TermsGate() {
  const { user, refresh, logout } = useAuth();
  const location = useLocation();
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Let people read the documents they're agreeing to.
  if (!user || user.accepted_terms_at || ['/terms', '/privacy'].includes(location.pathname)) return null;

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
          Please read and accept the Zeckathon Terms of Service and Privacy Policy to keep using your account.
        </p>
        <label className="flex items-start gap-3 text-sm text-slate-300 mb-5 cursor-pointer">
          <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          <span>
            I agree to the <Link to="/terms" target="_blank" className="text-neon-cyan underline">Terms of Service</Link> and{' '}
            <Link to="/privacy" target="_blank" className="text-neon-cyan underline">Privacy Policy</Link>, including the
            processing and transfer of my data to run contests. If I am under 18, my parent or guardian consents.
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
