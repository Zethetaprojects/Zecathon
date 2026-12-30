import { ReactNode } from 'react';
import Navbar from './Navbar';
import Footer from './Footer';
import { useAuth } from '../hooks/useAuth';

interface Props {
  children: ReactNode;
  className?: string;
  /**
   * True for pages built from the site mockup markup (home, auth, docs,
   * rubrics, support, legal). Restores browser default typography that the
   * mockup CSS relies on; internal Tailwind pages leave it off.
   */
  site?: boolean;
  /** Signed-in pages in the judges' panel design (styles/portal.css, `.jx-page`). */
  portal?: boolean;
}

/**
 * App shell in the Zeckathon site style: aurora + dot-grid backdrop
 * (pure CSS, stilled for prefers-reduced-motion), sticky glass nav, footer.
 */
export default function PageLayout({ children, className = '', site = false, portal = false }: Props) {
  // Participants and judges get the participants' portal look (yellow); everyone else the staff theme (.jt, lilac).
  const { user } = useAuth();
  const theme = portal ? (user?.role === 'participant' || user?.role === 'judge' ? ' jx-page' : ' jx-page jt') : '';
  return (
    <div className={`v2-root zk-shell min-h-screen flex flex-col${theme}`}>
      <div className="v2-aur1" aria-hidden="true"></div>
      <div className="v2-aur2" aria-hidden="true"></div>
      <div className="v2-dots" aria-hidden="true"></div>
      <Navbar />
      <main className={`zk-main flex-1 ${site ? 'zk-ua' : ''} ${className}`}>{children}</main>
      <Footer portal={portal} />
    </div>
  );
}
