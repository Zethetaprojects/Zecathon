import { useRef, useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { scrollToSection } from '../utils/scrollToSection';
import { useAuth } from '../hooks/useAuth';
import { useMusic } from './MusicProvider';
import { useEasterEggs } from '../hooks/useEasterEggs';
import EasterEggHunt from './EasterEggHunt';

function SoundMixer() {
  const {
    enabled,
    toggle,
    musicVolume,
    effectsVolume,
    setMusicVolume,
    setEffectsVolume,
  } = useMusic();
  const [open, setOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!popoverRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const slider = (
    label: string,
    icon: React.ReactNode,
    value: number,
    onChange: (v: number) => void
  ) => (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs text-slate-300">
        <div className="flex items-center gap-1.5">
          {icon}
          <span className="pixel-caps">{label}</span>
        </div>
        <span className="font-mono text-neon-cyan">{Math.round(value * 100)}%</span>
      </div>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        disabled={!enabled}
        className="w-full neon-slider"
        aria-label={`${label} volume`}
      />
    </div>
  );

  return (
    <div className="relative" data-sound-ignore>
      <button
        onClick={() => setOpen((o) => !o)}
        data-egg-trigger="sound-toggle"
        data-egg-message="Space soundtrack unlocked! +25 XP"
        data-egg-color="cyan"
        title={enabled ? 'Sound mixer' : 'Enable sound'}
        className={`micro-lift micro-pop w-9 h-9 rounded-lg border flex items-center justify-center transition relative ${
          enabled
            ? 'bg-neon-cyan/10 border-neon-cyan/40 text-neon-cyan'
            : 'bg-white/5 border-white/10 text-slate-300 hover:text-white hover:bg-white/10'
        }`}
      >
        {enabled ? (
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z"
            />
          </svg>
        ) : (
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z"
            />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2" />
          </svg>
        )}
        {enabled && (
          <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-neon-pink animate-pulse" />
        )}
      </button>

      {open && (
        <div
          ref={popoverRef}
          className="absolute right-0 top-full mt-2 w-64 p-4 glass-panel rounded-xl border border-white/10 shadow-2xl z-50"
        >
          <div className="flex items-center justify-between mb-4">
            <span className="font-pixel text-xs text-white">SOUND MIXER</span>
            <button
              onClick={() => {
                if (!enabled) toggle();
                setOpen(false);
              }}
              className="text-[10px] text-neon-cyan hover:text-white transition"
            >
              {enabled ? 'Close' : 'Enable all'}
            </button>
          </div>

          <div className="space-y-4">
            {slider(
              'Background',
              <svg className="w-4 h-4 text-neon-purple" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
              </svg>,
              musicVolume,
              setMusicVolume
            )}
            {slider(
              'Effects',
              <svg className="w-4 h-4 text-neon-cyan" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 15l-2 5L9 9l11 4-5 2zm0 0l5 5M7.188 2.239l.777 2.897M5.136 7.965l-2.898-.777M13.95 4.05l-2.122 2.122m-5.657 5.656l-2.12 2.122" />
              </svg>,
              effectsVolume,
              setEffectsVolume
            )}
          </div>

          <button
            onClick={toggle}
            className={`mt-4 w-full text-xs py-2 rounded-lg border transition ${
              enabled
                ? 'bg-white/5 border-white/10 text-slate-300 hover:text-neon-pink hover:border-neon-pink/40'
                : 'bg-neon-cyan/10 border-neon-cyan/40 text-neon-cyan hover:bg-neon-cyan/20'
            }`}
          >
            {enabled ? 'Mute all' : 'Enable sound'}
          </button>
        </div>
      )}
    </div>
  );
}

type NavItem = { key: string; label: string; to: string; section?: boolean };

// Logged-out nav (the site mockup). Section links scroll on the home page and
// jump to /#section from other pages.
const PUBLIC_LINKS: NavItem[] = [
  { key: 'arenas', label: 'Arenas', to: '/#arenas', section: true },
  { key: 'formats', label: 'Formats', to: '/#formats', section: true },
  { key: 'features', label: 'Features', to: '/#features', section: true },
  { key: 'how', label: 'How it Works', to: '/docs' },
  { key: 'rubrics', label: 'Rubrics', to: '/rubrics' },
  { key: 'support', label: 'Support', to: '/support' },
];

const PAGE_LIT: Record<string, string> = { '/docs': 'how', '/rubrics': 'rubrics', '/support': 'support' };

export default function Navbar() {
  const { user, logout, can } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { discover, setMode } = useEasterEggs();
  const logoClicksRef = useRef<number[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [lit, setLit] = useState<string>('');
  const isHome = pathname === '/';

  useEffect(() => {
    setLit(PAGE_LIT[pathname] || '');
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const handleLogoClick = (e: React.MouseEvent) => {
    const now = Date.now();
    logoClicksRef.current = logoClicksRef.current.filter((t) => now - t < 2000);
    logoClicksRef.current.push(now);
    if (logoClicksRef.current.length >= 5) {
      logoClicksRef.current = [];
      discover('logo-fan', 'Logo fanatic! Disco mode unlocked 🎉', 'pink');
      setMode('disco');
    }
    if (isHome) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const publicLinks = PUBLIC_LINKS.map((l) => (isHome && l.key === 'how' ? { ...l, to: '/#how', section: true } : l));

  const userLinks: NavItem[] = user
    ? [
        { key: '/hackathons', label: 'Hackathons', to: '/hackathons' },
        ...(can('view_admin_panel') ? [{ key: '/admin', label: 'Admin', to: '/admin' }] : []),
        ...(can('view_reports') ? [{ key: '/reports', label: 'Reports', to: '/reports' }] : []),
        { key: '/profile', label: 'Profile', to: '/profile' },
      ]
    : [];

  const onItemClick = (e: React.MouseEvent, item: NavItem) => {
    setLit(item.key);
    setMenuOpen(false);
    if (item.section && isHome) {
      e.preventDefault();
      scrollToSection(item.to.split('#')[1]);
    }
  };

  const isOn = (item: NavItem) =>
    user ? pathname === item.to || pathname.startsWith(item.to + '/') : lit === item.key;

  return (
    <header className={`v2-nav${scrolled ? ' scrolled' : ''}`}>
      <div className="v2-wrap v2-navin">
        <Link to="/" onClick={handleLogoClick} className="v2-brand">
          <img src="/zeckathon-emblem.png" alt="Zeckathon logo" />
          <span>
            <b className="v2-bt">ZECKATHON</b>
            <small>by Zetheta</small>
          </span>
        </Link>

        <nav className={`v2-menu${menuOpen ? ' open' : ''}`} aria-label="Main">
          {(user ? userLinks : publicLinks).map((item) => (
            <Link
              key={item.key}
              to={item.to}
              onClick={(e) => onItemClick(e, item)}
              className={`v2-mi${isOn(item) ? ' on' : ''}`}
              aria-current={isOn(item) ? 'page' : undefined}
            >
              {item.label}
            </Link>
          ))}
          {user && (
            <>
              <span className="zk-mobile zk-who">Signed in as {user.username}</span>
              <button type="button" className="zk-mobile zk-out" onClick={() => { setMenuOpen(false); handleLogout(); }}>
                Log out
              </button>
            </>
          )}
        </nav>

        <div className="v2-navr">
          {user ? (
            <>
              <div className="zk-tools">
                <EasterEggHunt />
                <SoundMixer />
              </div>
              <Link to="/profile" className="v2-user" title={`Signed in as ${user.username}`}>
                {user.username}
              </Link>
              <Link className="v2-reg" to="/dashboard">
                Dashboard
              </Link>
              <button type="button" onClick={handleLogout} className="v2-login zk-desk-out">
                Log out
              </button>
            </>
          ) : (
            <>
              <Link className="v2-login" to="/login">
                Log in
              </Link>
              <Link className="v2-reg" to="/register">
                Register
              </Link>
            </>
          )}
          <button
            type="button"
            className={`v2-burger${menuOpen ? ' open' : ''}`}
            onClick={() => setMenuOpen((o) => !o)}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
          >
            <span />
            <span />
            <span />
          </button>
        </div>
      </div>
    </header>
  );
}
