import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { authApi } from '../api/auth';
import { useAuth } from '../hooks/useAuth';
import { formatError } from '../utils/formatError';
import AuthShell from '../components/AuthShell';
import PasswordInput from '../components/PasswordInput';

const SYMBOLS = `!@#$%^&*()_+-=[]{}|;':",./<>?`;
const RULES: { label: string; test: (pw: string) => boolean }[] = [
  { label: 'At least 8 characters', test: (pw) => pw.length >= 8 },
  { label: 'A letter', test: (pw) => /[A-Za-z]/.test(pw) },
  { label: 'A number', test: (pw) => /[0-9]/.test(pw) },
  { label: 'A symbol (e.g. ! @ # $ %)', test: (pw) => [...pw].some((c) => SYMBOLS.includes(c)) },
];

/** Change your own password. Required first when an admin gave you a temporary one. */
export default function ChangePassword() {
  const { user, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const nextParam = new URLSearchParams(useLocation().search).get('next');
  const nextPath = nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') && nextParam !== '/change-password'
    ? nextParam : '/dashboard';
  const forced = Boolean(user?.must_change_password);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const rulesOk = RULES.every((r) => r.test(next));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!rulesOk) return setError('The new password does not meet all the rules below.');
    if (next !== confirm) return setError('The two new passwords are not the same.');
    setBusy(true);
    try {
      await authApi.changePassword(current, next);
      await refresh();
      navigate(forced ? nextPath : '/profile?password=changed', { replace: true });
    } catch (err) {
      setError(formatError(err, 'Could not change your password'));
    } finally {
      setBusy(false);
    }
  };

  const field = (id: string, label: string, value: string, set: (v: string) => void, auto: string) => (
    <div className="au-f">
      <label className="pg-label" htmlFor={id}>{label}</label>
      <div className="pg-field">
        <PasswordInput id={id} value={value} onChange={(e) => set(e.target.value)} required autoComplete={auto} />
      </div>
    </div>
  );

  return (
    <AuthShell>
      <form className="au-form" onSubmit={submit}>
        <h1 className="au-h">{forced ? 'Choose your password' : 'Change password'}</h1>
        <p className="au-s">
          {forced
            ? 'You signed in with a temporary password from an admin. Choose your own to continue.'
            : 'Choose a new password for your Zeckathon login.'}
        </p>
        {error && <div className="pg-alert" role="alert">{error}</div>}
        {field('pw-current', forced ? 'Temporary password' : 'Current password', current, setCurrent, 'current-password')}
        {field('pw-new', 'New password', next, setNext, 'new-password')}
        <ul className="au-s" style={{ margin: '0 0 0.75rem', paddingLeft: '1rem', listStyle: 'disc' }}>
          {RULES.map((r) => (
            <li key={r.label} style={{ opacity: r.test(next) ? 0.5 : 1 }}>{r.test(next) ? '✓ ' : ''}{r.label}</li>
          ))}
        </ul>
        {field('pw-confirm', 'New password again', confirm, setConfirm, 'new-password')}
        <button className="pg-btn" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
        {forced && (
          <p className="pg-alt">
            Not you?
            <button type="button" className="au-fg" onClick={() => { logout(); navigate('/login'); }}>Log out</button>
          </p>
        )}
      </form>
    </AuthShell>
  );
}
