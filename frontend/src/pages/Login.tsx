import React, { useState } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { authApi } from '../api/auth';
import { useAuth } from '../hooks/useAuth';
import { formatError } from '../utils/formatError';
import AuthShell, { ZethetaButton } from '../components/AuthShell';
import PasswordInput from '../components/PasswordInput';

export default function Login() {
  const params = new URLSearchParams(useLocation().search);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  // The ZeTheta sign-in flow redirects back here with ?error=<message> on failure.
  const [error, setError] = useState(params.get('error') || '');
  const [busy, setBusy] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();
  // After signing in, return to the page that sent the visitor here (same-site paths only).
  const nextParam = params.get('next');
  const nextPath = nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/dashboard';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const { data: tokenData } = await authApi.login({ username, password });
      localStorage.setItem('token', tokenData.access_token);
      const { data: user } = await authApi.me();
      await login(tokenData.access_token, user);
      navigate(nextPath);
    } catch (err: any) {
      setError(formatError(err, 'Login failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell>
      <form className="au-form" onSubmit={handleSubmit}>
        <h1 className="au-h">Login</h1>
        <p className="au-s">Enter the ZECKATHON arena</p>

        <ZethetaButton nextPath={nextPath} />

        {error && (
          <div className="pg-alert" role="alert">
            {error}
          </div>
        )}

        <div className="au-f">
          <p className="au-s">Judges and organisers: log in with your Zeckathon username and password.</p>
          <label className="pg-label" htmlFor="login-username">
            Username
          </label>
          <div className="pg-field">
            <svg className="pg-ic" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
            </svg>
            <input
              id="login-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              autoComplete="username"
              placeholder="flowuser"
            />
          </div>
        </div>
        <div className="au-f">
          <div className="au-lrow">
            <label className="pg-label" htmlFor="login-password">
              Password
            </label>
            {/* No reset flow yet: send people to Support. */}
            <Link className="au-fg" to="/support">
              Forgot password?
            </Link>
          </div>
          <div className="pg-field">
            <svg className="pg-ic" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="4" y="10" width="16" height="11" rx="2" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3" />
            </svg>
            <PasswordInput
              id="login-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              placeholder="&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;"
            />
          </div>
        </div>
        <button className="pg-btn" type="submit" disabled={busy}>
          {busy ? 'Authenticating...' : 'Log in'}{' '}
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
        <p className="pg-alt">
          New here?
          <Link to={`/register${nextParam ? `?next=${encodeURIComponent(nextParam)}` : ''}`}>Create your account with ZeTheta</Link>
        </p>
      </form>
    </AuthShell>
  );
}
