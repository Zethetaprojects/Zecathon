import { ReactNode } from 'react';
import PageLayout from './PageLayout';
import { useEasterEggs } from '../hooks/useEasterEggs';

/** Two-panel login/register layout from the site mockup (visual left, form right). */
export default function AuthShell({ children }: { children: ReactNode }) {
  const { discover } = useEasterEggs();
  return (
    <PageLayout site>
      <div className="au-wrap">
        <div className="v2-wrap">
          <div className="au-grid">
            <div className="au-vis" aria-hidden="true">
              <div className="au-top">
                <i></i>AI-powered contest evaluation
              </div>
              <div
                className="au-core"
                onClick={() => discover('star-click', 'You caught a shooting star! +50 XP', 'cyan')}
              >
                <div className="au-ring"></div>
                <div className="au-ring au-ring2"></div>
                <div className="au-ring au-ring3"></div>
                <img src="/zeckathon-emblem.png" alt="Zeckathon emblem" />
              </div>
              <div className="au-copy">
                <h2>One arena. Every online contest.</h2>
                <p>Hackathons &middot; Ideathons &middot; Datathons &middot; and more</p>
              </div>
            </div>
            {children}
          </div>
        </div>
      </div>
    </PageLayout>
  );
}

/**
 * "Continue with ZeTheta" (OpenID Connect). A full-page navigation to the
 * backend, which redirects to ZeTheta's login and back to `next`.
 */
export function ZethetaButton({
  nextPath, create = false, label = 'Continue with ZeTheta', divider = true,
}: { nextPath: string; create?: boolean; label?: string; divider?: boolean }) {
  const start = () => {
    const params = `${create ? 'prompt=create&' : ''}next=${encodeURIComponent(nextPath)}`;
    window.location.href = `/api/auth/zetheta/start?${params}`;
  };
  return (
    <>
      <button type="button" className="zk-sso" onClick={start}>
        <img src="/zetheta-logo.png" alt="Zetheta logo" />
        {label}
      </button>
      {divider && <div className="zk-or">or</div>}
    </>
  );
}
