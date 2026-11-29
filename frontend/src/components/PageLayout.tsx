import { ReactNode } from 'react';
import Navbar from './Navbar';
import Footer from './Footer';
import EasterEgg from './EasterEgg';
import EggMascot from './EggMascot';

interface Props {
  children: ReactNode;
  className?: string;
  /**
   * True for pages built from the site mockup markup (home, auth, docs,
   * rubrics, support, legal). Restores browser default typography that the
   * mockup CSS relies on; internal Tailwind pages leave it off.
   */
  site?: boolean;
}

/**
 * App shell in the Zeckathon site style: aurora + dot-grid backdrop
 * (pure CSS, stilled for prefers-reduced-motion), sticky glass nav, footer.
 */
export default function PageLayout({ children, className = '', site = false }: Props) {
  return (
    <div className="v2-root zk-shell min-h-screen flex flex-col">
      <div className="v2-aur1" aria-hidden="true"></div>
      <div className="v2-aur2" aria-hidden="true"></div>
      <div className="v2-dots" aria-hidden="true"></div>
      <Navbar />
      <EasterEgg />
      <EggMascot />
      <main className={`zk-main flex-1 ${site ? 'zk-ua' : ''} ${className}`}>{children}</main>
      <Footer />
    </div>
  );
}
