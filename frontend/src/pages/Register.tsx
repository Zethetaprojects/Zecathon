import { Link, useLocation } from 'react-router-dom';
import AuthShell, { ZethetaButton } from '../components/AuthShell';

/**
 * Sign-up is done with ZeTheta, so each person has one account for Zeckathon, ZeTheta
 * and its assessment games. The first ZeTheta sign-in creates the Zeckathon account.
 */
export default function Register() {
  const params = new URLSearchParams(useLocation().search);
  const nextParam = params.get('next');
  const nextPath = nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/dashboard';
  const error = params.get('error');

  return (
    <AuthShell>
      <div className="au-form">
        <h1 className="au-h">Create your account</h1>
        <p className="au-s">
          Zeckathon uses your ZeTheta account: one login for contests, ZeTheta and its assessment games.
        </p>

        {error && (
          <div className="pg-alert" role="alert">
            {error}
          </div>
        )}

        <ZethetaButton nextPath={nextPath} create label="Sign up with ZeTheta" divider={false} />

        <p className="au-s" style={{ marginTop: '1rem' }}>
          Already have a ZeTheta account? The same button signs you in. Your Zeckathon account is created the
          first time you sign in.
        </p>
        <p className="pg-alt">
          Have an account?
          <Link to={`/login${nextParam ? `?next=${encodeURIComponent(nextParam)}` : ''}`}>Log in</Link>
        </p>
      </div>
    </AuthShell>
  );
}
