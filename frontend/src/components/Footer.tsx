import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

// Footer from the site mockup. Signed-in users get platform links in place of
// "Get started". `portal` = the signed-in pages' design: no "a platform by" panel.
export default function Footer({ portal = false }: { portal?: boolean }) {
  const { user, can } = useAuth();
  const toTop = (e: React.MouseEvent) => {
    if (window.location.pathname === '/') {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <footer className="v2-foot zk-ua">
      <div className="v2-wrap">
        {!portal && <div className="v2-finfo">
          <div className="v2-igh">
            <span>A platform by</span>
            <img src="/zetheta-logo.png" alt="Zetheta logo" />
            <b>Zetheta</b>
          </div>
          <div className="v2-ig">
            <div className="v2-igr">
              <div className="v2-flow">
                <div className="v2-node">
                  <div className="v2-ico">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6l-6 6 6 6M16 6l6 6-6 6" /></svg>
                  </div>
                  <span>Run hackathons, ideathons and more</span>
                </div>
                <div className="v2-arr" aria-hidden="true"></div>
                <div className="v2-node">
                  <div className="v2-ico">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M6 10l6-6 6 6M4 20h16" /></svg>
                  </div>
                  <span>Upload problem statements</span>
                </div>
                <div className="v2-arr" aria-hidden="true"></div>
                <div className="v2-node">
                  <div className="v2-ico">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h6l2 2h10v10H3z" /><path d="M8 14h8" /></svg>
                  </div>
                  <span>Collect submissions</span>
                </div>
                <div className="v2-arr" aria-hidden="true"></div>
                <div className="v2-node">
                  <div className="v2-ico">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.4 5.6L20 11l-5.6 2.4L12 19l-2.4-5.6L4 11l5.6-2.4z" /></svg>
                  </div>
                  <span>Let AI score every project</span>
                </div>
              </div>
              <div className="v2-rub">
                <em>with</em>
                <span className="v2-chk"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>Fair</span>
                <span className="v2-chk"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>Transparent</span>
                <span className="v2-chk"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>Contest-focused rubrics</span>
              </div>
            </div>
          </div>
        </div>}

        <div className="v2-fcols">
          <div className="v2-fbrand">
            <Link to="/" onClick={toTop} className="v2-brand">
              <img src="/zeckathon-emblem.png" alt="Zeckathon logo" />
              <span>
                <b className="v2-bt">ZECKATHON</b>
                <small>by Zetheta Algorithms</small>
              </span>
            </Link>
            <p>
              Zetheta's arena for hackathons, ideathons and every online contest in between. Built for organisers,
              judges, and participants.{!portal && <> A platform by <a href="https://www.zetheta.com" target="_blank" rel="noopener">Zetheta Algorithms</a>.</>}
            </p>
          </div>
          {user ? (
            <div>
              <h4>Platform</h4>
              <Link to="/dashboard">Dashboard</Link>
              <Link to="/hackathons">Hackathons</Link>
              {(can('view_reports') || user.role === 'judge') && <Link to="/reports">Reports</Link>}
              {can('create_hackathon') && <Link to="/hackathons/new">Host a contest</Link>}
              <Link to="/profile">Profile</Link>
            </div>
          ) : (
            <div>
              <h4>Get started</h4>
              <Link to="/register">Create account</Link>
              <Link to="/login">Log in</Link>
              <Link to="/#games">Play a game</Link>
            </div>
          )}
          <div>
            <h4>Resources</h4>
            <Link to="/docs">How it Works</Link>
            <Link to="/rubrics">Evaluator Rubrics</Link>
            <Link to="/support">Support</Link>
          </div>
          <div>
            <h4>Connect</h4>
            {!portal && (
              <a href="https://www.zetheta.com" target="_blank" rel="noopener">
                Zetheta.com
              </a>
            )}
            <a href="https://github.com/Zethetaprojects" target="_blank" rel="noreferrer">
              GitHub
            </a>
            <a href="https://x.com/ZethetaOfficial" target="_blank" rel="noreferrer">
              X / Twitter
            </a>
            <a href="https://www.linkedin.com/company/zetheta/" target="_blank" rel="noreferrer">
              LinkedIn
            </a>
            <a href="https://www.instagram.com/zetheta.official/" target="_blank" rel="noreferrer">
              Instagram
            </a>
          </div>
        </div>

        <div className="v2-fbot">
          <span>
            Need help? Reach out at <a href="mailto:contactus@zetheta.com">contactus@zetheta.com</a>
          </span>
          <span>
            &copy; 2026 Zetheta Algorithms Private Limited. All rights reserved.
          </span>
          <span>
            <Link to="/terms">Terms</Link> &nbsp;&middot;&nbsp; <Link to="/privacy">Privacy</Link> &nbsp;&middot;&nbsp;{' '}
            <Link to="/consent">Data Consent</Link> &nbsp;&middot;&nbsp; <Link to="/refund-policy">Refunds</Link> &nbsp;&middot;&nbsp;{' '}
            <Link to="/payment-terms">Payment Terms</Link>
          </span>
        </div>
      </div>
    </footer>
  );
}
