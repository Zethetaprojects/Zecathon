import React, { useState } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { authApi } from '../api/auth';
import { useAuth } from '../hooks/useAuth';
import { formatError } from '../utils/formatError';
import AuthShell, { ZethetaButton } from '../components/AuthShell';
import type { UserRole } from '../types';

// Mirrors the backend password policy (app/schemas.py check_password_strength).
const PASSWORD_SYMBOLS = `!@#$%^&*()_+-=[]{}|;':",./<>?`;
const PASSWORD_RULES: { label: string; test: (pw: string) => boolean }[] = [
  { label: 'At least 8 characters', test: (pw) => pw.length >= 8 },
  { label: 'At least one letter', test: (pw) => /[A-Za-z]/.test(pw) },
  { label: 'At least one number', test: (pw) => /[0-9]/.test(pw) },
  { label: 'At least one symbol (e.g. ! @ # $ %)', test: (pw) => [...pw].some((c) => PASSWORD_SYMBOLS.includes(c)) },
];

const REGISTER_ROLES: { value: UserRole; label: string; icon: React.ReactNode }[] = [
  {
    value: 'participant',
    label: 'Student (Participant)',
    icon: (
      <svg className="pg-ic" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="9" cy="8" r="3" />
        <circle cx="17" cy="9" r="2.5" />
        <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15 14.5c3 0 6 2 6 5.5" />
      </svg>
    ),
  },
  {
    value: 'organizer',
    label: 'Organizer',
    icon: (
      <svg className="pg-ic" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 21h18M5 21V8l7-5 7 5v13" />
        <path d="M9 21v-6h6v6" />
      </svg>
    ),
  },
];

export default function Register() {
  const [form, setForm] = useState({
    username: '',
    email: '',
    password: '',
    role: 'participant' as UserRole,
  });
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Show field errors once the user has tried to submit (not while they type the first characters).
  const [attempted, setAttempted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const passwordOk = PASSWORD_RULES.every((r) => r.test(form.password));
  const fieldErrors = {
    username: form.username.trim().length < 3 ? 'Username needs at least 3 characters.' : '',
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()) ? '' : 'Enter a valid email address, e.g. you@example.com.',
    password: passwordOk ? '' : 'Password does not meet all the rules below.',
    terms: acceptTerms ? '' : 'Please accept the Terms of Service and Privacy Policy to continue.',
  };
  const formValid = !fieldErrors.username && !fieldErrors.email && !fieldErrors.password && !fieldErrors.terms;
  const { login } = useAuth();
  const navigate = useNavigate();
  // After signing in, return to the page that sent the visitor here (same-site paths only).
  const nextParam = new URLSearchParams(useLocation().search).get('next');
  const nextPath = nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/dashboard';

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setAttempted(true);
    // Validate here so a single click explains what is wrong, without a server round trip.
    if (!formValid) return;
    setBusy(true);
    try {
      await authApi.register({
        ...form,
        username: form.username.trim(),
        email: form.email.trim(),
        accept_terms: true,
      });
      const { data: tokenData } = await authApi.login({ username: form.username.trim(), password: form.password });
      localStorage.setItem('token', tokenData.access_token);
      const { data: user } = await authApi.me();
      await login(tokenData.access_token, user);
      navigate(nextPath);
    } catch (err: any) {
      setError(formatError(err, 'Registration failed'));
    } finally {
      setBusy(false);
    }
  };

  const fieldClass = (bad: string) => `pg-field${attempted && bad ? ' err' : ''}`;

  return (
    <AuthShell>
      <form className="au-form" onSubmit={handleSubmit} noValidate>
        <h1 className="au-h">Create account</h1>
        <p className="au-s">Join ZECKATHON and start building</p>

        <ZethetaButton nextPath={nextPath} create />

        {error && (
          <div role="alert" className="pg-alert">
            {error.replace(/Value error, /g, '')}
          </div>
        )}
        {attempted && !formValid && !error && (
          <div role="alert" className="pg-alert">
            Please fix the highlighted fields.
          </div>
        )}

        <div className="au-f">
          <label className="pg-label" htmlFor="reg-username">
            Username
          </label>
          <div className={fieldClass(fieldErrors.username)}>
            <svg className="pg-ic" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
            </svg>
            <input
              id="reg-username"
              name="username"
              type="text"
              value={form.username}
              onChange={handleChange}
              required
              autoComplete="username"
              aria-invalid={attempted && !!fieldErrors.username}
              placeholder="flowuser"
            />
          </div>
          {attempted && fieldErrors.username && <p className="pg-err">{fieldErrors.username}</p>}
        </div>

        <div className="au-f">
          <label className="pg-label" htmlFor="reg-email">
            Email
          </label>
          <div className={fieldClass(fieldErrors.email)}>
            <svg className="pg-ic" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1" />
            </svg>
            <input
              id="reg-email"
              name="email"
              type="email"
              value={form.email}
              onChange={handleChange}
              required
              autoComplete="email"
              aria-invalid={attempted && !!fieldErrors.email}
              placeholder="you@example.com"
            />
          </div>
          {attempted && fieldErrors.email && <p className="pg-err">{fieldErrors.email}</p>}
        </div>

        <div className="au-f">
          <label className="pg-label" htmlFor="reg-password">
            Password
          </label>
          <div className={fieldClass(fieldErrors.password)}>
            <svg className="pg-ic" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="4" y="10" width="16" height="11" rx="2" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3" />
            </svg>
            <input
              id="reg-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              value={form.password}
              onChange={handleChange}
              required
              autoComplete="new-password"
              aria-invalid={attempted && !!fieldErrors.password}
              aria-describedby="password-rules"
              placeholder="&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;"
            />
            <button className="pg-show" type="button" onClick={() => setShowPassword((v) => !v)}>
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
          <ul id="password-rules" className="au-rules" aria-live="polite">
            {PASSWORD_RULES.map((rule) => {
              const met = rule.test(form.password);
              const missed = attempted && !met;
              return (
                <li key={rule.label} className={met ? 'ok' : missed ? 'miss' : ''}>
                  <svg className="pg-ic" viewBox="0 0 24 24" aria-hidden="true">
                    {met ? <path d="M5 12l5 5 9-10" /> : <circle cx="12" cy="12" r="3" />}
                  </svg>
                  {rule.label} <em>{met ? '(done)' : '(not yet)'}</em>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="au-f">
          <span className="pg-label" id="reg-role-label">
            I am joining as
          </span>
          <div className="au-role" role="radiogroup" aria-labelledby="reg-role-label">
            {REGISTER_ROLES.map((r) => (
              <button
                key={r.value}
                type="button"
                role="radio"
                aria-checked={form.role === r.value}
                className={`au-opt${form.role === r.value ? ' on' : ''}`}
                onClick={() => setForm({ ...form, role: r.value })}
              >
                {r.icon}
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <label className={`au-agree${attempted && fieldErrors.terms ? ' err' : ''}`}>
          <input
            type="checkbox"
            checked={acceptTerms}
            onChange={(e) => setAcceptTerms(e.target.checked)}
            aria-invalid={attempted && !!fieldErrors.terms}
          />
          <span>
            I agree to the{' '}
            <Link to="/terms" target="_blank">
              Terms of Service
            </Link>{' '}
            and{' '}
            <Link to="/privacy" target="_blank">
              Privacy Policy
            </Link>
            , including the processing and transfer of my data to run contests. If I am under 18, my parent or guardian
            consents.
          </span>
        </label>
        {attempted && fieldErrors.terms && (
          <p className="pg-err" style={{ marginTop: -14, marginBottom: 18 }}>
            {fieldErrors.terms}
          </p>
        )}

        <button className="pg-btn" type="submit" disabled={busy}>
          {busy ? 'Creating...' : 'Register'}{' '}
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
        <p className="pg-alt">
          Already have an account?
          <Link to={`/login${nextParam ? `?next=${encodeURIComponent(nextParam)}` : ''}`}>Log in</Link>
        </p>
      </form>
    </AuthShell>
  );
}
