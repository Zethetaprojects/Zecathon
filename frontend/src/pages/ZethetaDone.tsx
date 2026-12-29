import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { authApi } from '../api/auth';
import { useAuth } from '../hooks/useAuth';
import { formatError } from '../utils/formatError';
import PageLayout from '../components/PageLayout';
import LoadingScreen from '../components/LoadingScreen';
import { trackSignup } from '../utils/metaPixel';

/** Only same-site paths, never `//host` or a full URL. */
function safeNext(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/dashboard';
  return value;
}

/**
 * Landing page after "Sign in with ZeTheta". The backend hands us a single-use code
 * (never a token in the URL); we swap it for an access token and continue.
 */
export default function ZethetaDone() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { login } = useAuth();
  const [error, setError] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // StrictMode runs effects twice; the code is single-use
    started.current = true;
    const code = params.get('code');
    const next = safeNext(params.get('next'));
    // Drop the code from the address bar and history straight away.
    window.history.replaceState(null, '', '/auth/zetheta/done');
    if (!code) {
      setError('This sign-in link is incomplete. Please sign in again.');
      return;
    }
    (async () => {
      try {
        const { data } = await authApi.zethetaExchange(code);
        localStorage.setItem('token', data.access_token);
        const me = await authApi.me();
        await login(data.access_token, me.data);
        trackSignup(me.data.id, me.data.created_at);
        navigate(next, { replace: true });
      } catch (err) {
        localStorage.removeItem('token');
        setError(formatError(err, 'Sign-in failed. Please try again.'));
      }
    })();
  }, [params, login, navigate]);

  if (!error) return <LoadingScreen message="Signing you in…" />;
  return (
    <PageLayout className="px-4 py-16">
      <div className="max-w-md mx-auto glass-panel p-8 text-center">
        <h1 className="font-pixel text-lg text-white mb-3">Sign-in didn't finish</h1>
        <p className="text-sm text-neon-pink mb-6">{error}</p>
        <Link to="/login" className="neon-btn neon-btn-primary inline-block px-5 py-2">Back to log in</Link>
      </div>
    </PageLayout>
  );
}
