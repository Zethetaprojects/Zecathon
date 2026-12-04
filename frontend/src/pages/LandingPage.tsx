import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { hackathonsApi } from '../api/hackathons';
import { Hackathon, User } from '../types';
import { getHackathonStatus, formatHackathonDateRange, getCountdownTarget, hackathonPath } from '../utils/hackathon';
import Countdown from '../components/Countdown';
import PageLayout from '../components/PageLayout';
import { sx } from '../utils/sx';
import { scrollToSection } from '../utils/scrollToSection';

// Past events shown in the "Archive" rail (hard-coded, from the site mockup).
type PastEvent = { name: string; format?: string; by: string; color: string };
const PAST_EVENTS: PastEvent[] = [
  { name: 'Vittarth 1.0', format: 'Fin-IdeaThon', by: 'IIT Kharagpur', color: '#973ac6' },
  { name: 'Vittarth 1.0', format: 'Fin-IdeaThon', by: 'IIT Roorkee', color: '#34e3b5' },
  { name: 'Vittarth 1.0', format: 'Fin-IdeaThon', by: 'IIT Guwahati', color: '#ffd21f' },
  { name: 'Vittarth 2.0', format: 'Invest-Thon', by: 'IIT Bombay', color: '#1fb6e8' },
  { name: 'Vittarth 2.0', format: 'Invest-Thon', by: 'IIT Delhi', color: '#973ac6' },
  { name: 'Vittarth 2.0', format: 'Invest-Thon', by: 'IIT Kharagpur', color: '#34e3b5' },
  { name: 'Vittarth 2.0', format: 'Invest-Thon', by: 'IIT Roorkee', color: '#ffd21f' },
  { name: 'Vittarth 2.0', format: 'Invest-Thon', by: 'IIT Guwahati', color: '#1fb6e8' },
  { name: 'Aurora', by: 'Sardar Patel Institute of Technology', color: '#973ac6' },
  { name: 'Game-A-Thon', by: "St. John's College", color: '#34e3b5' },
  { name: 'Hackathon', by: 'IIT Patna', color: '#ffd21f' },
  { name: 'Hacked 4.0', by: 'BMU', color: '#1fb6e8' },
  { name: 'Hackathon', by: 'MIT Pune', color: '#973ac6' },
  { name: 'Start-up Thon', by: 'MIT WPU', color: '#34e3b5' },
  { name: 'Hackathon', by: 'NMIMS', color: '#ffd21f' },
  { name: 'Pixel Paranoia', by: 'DJ Sanghvi College', color: '#1fb6e8' },
];

const WINS = [
  { title: 'Ranked #5', detail: 'LinkedIn Top Startups India 2026', by: 'LinkedIn', c: '#6fd3f5' },
  { title: 'Best HR Tech Startup of the Year 2026', detail: '13th HR Tech Summit & Awards', by: 'UBS Forums', c: '#ffd21f' },
  { title: 'FinTech Award', detail: 'Best-in-Class Multi-AI Agent Orchestration Platform', by: 'BSI Intelligence', c: '#34e3b5' },
];
const NOMINATIONS = [
  { title: 'AI Awards 2027', by: 'The Economic Times' },
  { title: 'AI Quotient Awards 2026', by: 'The Times of India' },
];
const BACKING = ['Incubated by JITO-JIIF (small equity stake)', 'DPIIT recognised', '80-IAC tax exemption granted'];

function TrophyIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" />
      <path d="M7 6H4v1a4 4 0 0 0 3.5 4M17 6h3v1a4 4 0 0 1-3.5 4" />
    </svg>
  );
}

function RecognitionSection() {
  return (
    <section className="v2-sec" id="recognition">
      <div className="v2-wrap">
        <div className="v2-head">
          <div className="v2-eyebrow">Recognition</div>
          <h2 className="v2-h2">Award-winning <span className="thon">Zetheta</span></h2>
          <p className="v2-sub">The team behind Zeckathon, recognised for building AI that assesses real work.</p>
        </div>
        <div className="aw-wins">
          {WINS.map((w) => (
            <article key={w.title} className="aw-win" style={sx(`--c:${w.c}`)}>
              <span className="aw-tag"><TrophyIcon />Winner</span>
              <h3>{w.title}</h3>
              <p>{w.detail}</p>
              <small>{w.by}</small>
            </article>
          ))}
        </div>
        <div className="aw-noms">
          {NOMINATIONS.map((n) => (
            <div key={n.title} className="aw-nom">
              <span className="aw-tag aw-tag-n">Nominated</span>
              <b>{n.title}</b>
              <small>{n.by}</small>
            </div>
          ))}
        </div>
        <ul className="aw-back">
          {BACKING.map((b) => (
            <li key={b}><i aria-hidden="true" />{b}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function ArrowIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z" />
    </svg>
  );
}

function PastCard({ ev, hidden }: { ev: PastEvent; hidden: boolean }) {
  return (
    <article className="v2-card v2-pcard" style={sx(`--c:${ev.color}`)} aria-hidden={hidden || undefined}>
      <span className="v2-ctag">Completed</span>
      <b>{ev.name}</b>
      {ev.format && <span className="v2-pfmt">{ev.format}</span>}
      <small>by {ev.by}</small>
    </article>
  );
}

/** Live contest card for the "Open contests" rail (data from GET /api/hackathons/public). */
function OpenCard({ h, user, hidden }: { h: Hackathon; user: User | null; hidden: boolean }) {
  const status = getHackathonStatus(h.start_date, h.end_date);
  const { target, label } = getCountdownTarget(h.start_date, h.end_date);
  const upcoming = status.status === 'upcoming';
  return (
    <article
      className={`v2-card v2-pcard v2-ocard${upcoming ? ' zk-upcoming' : ''}`}
      style={sx(upcoming ? '--c:#d59bff' : '--c:#34e3b5')}
      aria-hidden={hidden || undefined}
    >
      <span
        className="v2-ctag v2-otag"
        data-egg-trigger="status-badge"
        data-egg-message="Status checked! +25 XP"
        data-egg-color="cyan"
      >
        <i></i>
        {status.status === 'open' ? 'Registrations open' : status.label}
      </span>
      <b>{h.name}</b>
      <small>by {h.partner_name || 'Zetheta'}</small>
      <span className="v2-odate">{formatHackathonDateRange(h.start_date, h.end_date)}</span>
      {status.status !== 'ended' && (
        <span
          className="v2-ocount"
          data-egg-trigger="countdown-click"
          data-egg-message="Time is ticking... +25 XP"
          data-egg-color="yellow"
        >
          <Countdown targetDate={target} label={label} />
        </span>
      )}
      <Link className="v2-link" to={hackathonPath(h)} tabIndex={hidden ? -1 : undefined}>
        {user ? 'View arena' : 'View details'} &rarr;
      </Link>
    </article>
  );
}

function GhostCard() {
  return (
    <div className="v2-card v2-ghost" aria-hidden="true">
      <i></i>
      <i></i>
      <i></i>
    </div>
  );
}

export default function LandingPage() {
  const { user, can } = useAuth();
  const location = useLocation();
  const [contests, setContests] = useState<Hackathon[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState(0);

  useEffect(() => {
    hackathonsApi
      .publicList()
      .then((res) => setContests(res.data))
      .catch(() => setContests([]))
      .finally(() => setLoading(false));
  }, []);

  // Arriving from another page via /#section: scroll there once the page has laid out.
  useEffect(() => {
    const id = location.hash.replace(/^#/, '');
    if (!id) return;
    const t = window.setTimeout(() => scrollToSection(id), 60);
    return () => window.clearTimeout(t);
  }, [location.hash, loading]);

  const jumpToFormat = (e: React.MouseEvent, index: number) => {
    e.preventDefault();
    setTab(index);
    scrollToSection('formats');
  };

  // Open-contests rail. While loading, skeleton cards hold the space.
  let openRail: React.ReactNode;
  if (loading) {
    openRail = (
      <div className="v2-track" style={sx('--sp:24s')}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <GhostCard key={i} />
        ))}
      </div>
    );
  } else if (contests.length === 0) {
    openRail = (
      <div className="v2-track" style={{ animation: 'none' }}>
        <div
          className="v2-card v2-ecard"
          data-egg-trigger="empty-state"
          data-egg-message="Still hopeful! +25 XP"
          data-egg-color="pink"
        >
          <span>No open contests right now. Check back soon.</span>
          {!user && (
            <Link className="v2-link" to="/register">
              Get notified &rarr;
            </Link>
          )}
        </div>
      </div>
    );
  } else {
    // Only real contests: no placeholder cards. One contest stands still; two or more
    // are repeated (hidden from assistive tech) for the seamless marquee.
    const set = (hidden: boolean) =>
      contests.map((h) => <OpenCard key={`${hidden ? 'b' : 'a'}-${h.id}`} h={h} user={user} hidden={hidden} />);
    openRail =
      contests.length < 2 ? (
        <div className="v2-track" style={{ animation: 'none' }}>
          {set(false)}
        </div>
      ) : (
        <div className="v2-track" style={sx(`--sp:${Math.max(24, contests.length * 8)}s`)}>
          {set(false)}
          {set(true)}
        </div>
      );
  }

  return (
    <PageLayout site>
<div className="la-hero" id="top"><div className="v2-wrap la-in">
<div className="la-copy"><h1 className="la-h" data-egg-trigger="hero-title" data-egg-message="Title clicked! +25 XP" data-egg-color="purple">One arena.<span className="thon la-hb">Every online contest.</span></h1><div className="la-cyc">Host your next <span className="cy"><span className="cy-l"><span style={sx('color:#ffd21f;text-shadow:0 0 22px #ffd21f66')}>Hackathon</span><span style={sx('color:#34e3b5;text-shadow:0 0 22px #34e3b566')}>Ideathon</span><span style={sx('color:#6fd3f5;text-shadow:0 0 22px #6fd3f566')}>Datathon</span><span style={sx('color:#ff7ab8;text-shadow:0 0 22px #ff7ab866')}>Promptathon</span><span style={sx('color:#d59bff;text-shadow:0 0 22px #d59bff66')}>Designathon</span><span style={sx('color:#ffd21f;text-shadow:0 0 22px #ffd21f66')}>Caseathon</span><span style={sx('color:#ff9a3d;text-shadow:0 0 22px #ff9a3d66')}>Pitchathon</span><span style={sx('color:#34e3b5;text-shadow:0 0 22px #34e3b566')}>Climathon</span><span style={sx('color:#ffd21f;text-shadow:0 0 22px #ffd21f66')}>Hackathon</span></span></span></div><div className="v2-btns">{user ? (<><Link className="v2-bp" to="/dashboard">Dashboard <ArrowIcon /></Link><Link className="v2-bs" to="/hackathons">{can('create_hackathon') ? 'Hackathons' : 'Explore contests'}</Link></>) : (<><Link className="v2-bp" to="/register">Join the Arena <ArrowIcon /></Link><Link className="v2-bs" to="/login">Log in</Link></>)}</div><div className="la-fmt"><a className="la-f" style={sx('--c:#6fd3f5')} href="#formats" onClick={(e) => jumpToFormat(e, 0)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>Tech &amp; Data</a><a className="la-f" style={sx('--c:#ff7ab8')} href="#formats" onClick={(e) => jumpToFormat(e, 1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>Design &amp; Creative</a><a className="la-f" style={sx('--c:#ffd21f')} href="#formats" onClick={(e) => jumpToFormat(e, 2)}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" /></svg>Business &amp; Impact</a><a className="la-f" style={sx('--c:#34e3b5')} href="#formats" onClick={(e) => jumpToFormat(e, 3)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2M9 15l-3-3c1-4 4-8 10-9 0 6-4 9-8 10z" /><circle cx="14.5" cy="8.5" r="1.5" /></svg>Start-ups</a></div></div>
<div className="la-stage" aria-hidden="true">
<div className="la-panel vb-panel" data-egg-trigger="hero-logo" data-egg-message="The leaderboard sees you. +25 XP" data-egg-color="purple"><div className="la-scan"></div><div className="la-ph"><b>LIVE LEADERBOARDS</b><span className="la-live"><i></i>LIVE</span></div><div className="vb-board"><div className="vb-col" style={sx('--t:94%;--sc:96;--c1:#ffd21f;--c2:#ff9a3d;--d:0.00s')}><span className="vb-sc"></span><div className="vb-track"><div className="vb-fill"></div></div><b className="vb-lb">1ST</b></div><div className="vb-col" style={sx('--t:84%;--sc:88;--c1:#34e3b5;--c2:#1fb6e8;--d:0.18s')}><span className="vb-sc"></span><div className="vb-track"><div className="vb-fill"></div></div><b className="vb-lb">2ND</b></div><div className="vb-col" style={sx('--t:73%;--sc:79;--c1:#d59bff;--c2:#973ac6;--d:0.36s')}><span className="vb-sc"></span><div className="vb-track"><div className="vb-fill"></div></div><b className="vb-lb">3RD</b></div><div className="vb-col" style={sx('--t:62%;--sc:71;--c1:#6fd3f5;--c2:#1f8fe8;--d:0.54s')}><span className="vb-sc"></span><div className="vb-track"><div className="vb-fill"></div></div><b className="vb-lb">4TH</b></div><div className="vb-col" style={sx('--t:50%;--sc:64;--c1:#a3a7d0;--c2:#6b6f9a;--d:0.72s')}><span className="vb-sc"></span><div className="vb-track"><div className="vb-fill"></div></div><b className="vb-lb">5TH</b></div></div></div>
<div className="la-chip la-c1"><i style={sx('background:#c9cdee')}></i>GITHUB</div>
<div className="la-chip la-c2"><i style={sx('background:#e5484d')}></i>PDF</div>
<div className="la-chip la-c3"><i style={sx('background:#ff9a3d')}></i>PPTX</div>
</div>
</div></div><RecognitionSection /><section className="v2-sec" id="arenas"><div className="v2-wrap"><div className="v2-split"><div className="v2-half"><div className="v2-hhead"><div><div className="v2-eyebrow">Upcoming arenas</div><h2 className="v2-h3">Open contests</h2></div><span className="v2-hint"><i></i>Auto</span></div><div className="v2-railwrap"><div className="v2-rail">{openRail}</div></div></div><div className="v2-half"><div className="v2-hhead"><div><div className="v2-eyebrow">Archive</div><h2 className="v2-h3">Past events</h2></div><span className="v2-hint"><i></i>Auto</span></div><div className="v2-railwrap"><div className="v2-rail"><div className="v2-track" style={sx('--sp:96s')}>{[...PAST_EVENTS, ...PAST_EVENTS].map((ev, i) => <PastCard key={i} ev={ev} hidden={i >= PAST_EVENTS.length} />)}</div></div></div></div></div></div></section><section className="v2-sec" id="formats"><div className="v2-wrap"><div className="v2-head"><div className="v2-eyebrow">Contest formats</div><h2 className="v2-h2">Every <span className="thon">online contest</span>, one arena</h2><p className="v2-sub">From code sprints to climate challenges, Zeckathon hosts contests of every kind, with Zetheta as organiser, sponsor or knowledge partner.</p></div><div className="fm"><div className="fm-tabs" role="tablist"><button className={`fm-t${tab === 0 ? ' on' : ''}`} type="button" role="tab" aria-selected={tab === 0} onClick={() => setTab(0)} style={sx('--c:#6fd3f5')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg><span>Tech &amp; Data</span><em>6</em></button><button className={`fm-t${tab === 1 ? ' on' : ''}`} type="button" role="tab" aria-selected={tab === 1} onClick={() => setTab(1)} style={sx('--c:#ff7ab8')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg><span>Design &amp; Creative</span><em>4</em></button><button className={`fm-t${tab === 2 ? ' on' : ''}`} type="button" role="tab" aria-selected={tab === 2} onClick={() => setTab(2)} style={sx('--c:#ffd21f')}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" /></svg><span>Business &amp; Impact</span><em>7</em></button><button className={`fm-t${tab === 3 ? ' on' : ''}`} type="button" role="tab" aria-selected={tab === 3} onClick={() => setTab(3)} style={sx('--c:#34e3b5')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2M9 15l-3-3c1-4 4-8 10-9 0 6-4 9-8 10z" /><circle cx="14.5" cy="8.5" r="1.5" /></svg><span>Start-ups</span><em>3</em></button></div><div className="fm-panels"><div className={`fm-p${tab === 0 ? ' on' : ''}`} role="tabpanel"><div className="fm-ph"><b style={sx('color:#6fd3f5')}>Tech &amp; Data</b><span>6 formats</span></div><div className="fm-grid"><article className="fm-card" style={sx('--c:#6fd3f5')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6l-6 6 6 6M16 6l6 6-6 6" /></svg></span><h3>Hackathon</h3><p>Teams design, code and ship working software solutions to real problem statements against the clock.</p></article><article className="fm-card" style={sx('--c:#6fd3f5')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg></span><h3>Datathon</h3><p>Participants analyze massive, complex datasets to uncover insights, build predictive models, or solve business problems using data science and machine learning.</p></article><article className="fm-card" style={sx('--c:#6fd3f5')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="7" width="8" height="13" rx="4" /><path d="M12 7V4M9 4l1.5 2M15 4l-1.5 2M3 11h5M16 11h5M3 17h5M16 17h5" /></svg></span><h3>Bugathon (Bug Bash)</h3><p>Developers and testers race to find, document, and fix as many software bugs or security vulnerabilities as possible before a product launch.</p></article><article className="fm-card" style={sx('--c:#6fd3f5')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6l5 5-5 5M12 18h8" /></svg></span><h3>Promptathon</h3><p>Participants compete to engineer the best AI prompts to generate specific text, images, code, or workflows.</p></article><article className="fm-card" style={sx('--c:#6fd3f5')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-4.5-9.5-9A5 5 0 0 1 12 6a5 5 0 0 1 9.5 6C19 16.5 12 21 12 21z" /><path d="M8 12h2l1-2 2 4 1-2h2" /></svg></span><h3>HealthTech-a-Thon</h3><p>Teams build technology for healthcare, from diagnostics and patient care to health data and access.</p></article><article className="fm-card" style={sx('--c:#6fd3f5')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="7" width="20" height="11" rx="5" /><path d="M7 11v3M5.5 12.5h3M16 12h.01M18 14h.01" /></svg></span><h3>Game Jam</h3><p>Creators build a playable video game from scratch over a single weekend.</p></article></div></div><div className={`fm-p${tab === 1 ? ' on' : ''}`} role="tabpanel"><div className="fm-ph"><b style={sx('color:#ff7ab8')}>Design &amp; Creative</b><span>4 formats</span></div><div className="fm-grid"><article className="fm-card" style={sx('--c:#ff7ab8')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l10 5-10 5L2 7z" /><path d="M2 12l10 5 10-5M2 17l10 5 10-5" /></svg></span><h3>Designathon</h3><p>UX/UI designers, graphic artists, and product thinkers collaborate to solve user experience problems and create wireframes, prototypes, or brand identities.</p></article><article className="fm-card" style={sx('--c:#ff7ab8')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h10l6 6v10H4z" /><path d="M14 4v6h6M8 14h8M8 18h5" /></svg></span><h3>Editathon</h3><p>Editors gather to improve, fact-check, and expand articles on a specific topic, as in open-source communities like Wikipedia.</p></article><article className="fm-card" style={sx('--c:#ff7ab8')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" /><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" /></svg></span><h3>Writeathon / NaNoWriMo</h3><p>Writers commit to producing a high volume of words, such as drafting a novel, screenplay, or series of articles, within a set period.</p></article><article className="fm-card" style={sx('--c:#ff7ab8')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2" /><path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5" /></svg></span><h3>Film-a-thon (48-Hour Film Project)</h3><p>Filmmakers write, shoot, edit, and score a short movie in just two days based on a surprise prompt.</p></article></div></div><div className={`fm-p${tab === 2 ? ' on' : ''}`} role="tabpanel"><div className="fm-ph"><b style={sx('color:#ffd21f')}>Business, Strategy &amp; Social Impact</b><span>7 formats</span></div><div className="fm-grid"><article className="fm-card" style={sx('--c:#ffd21f')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" /></svg></span><h3>Caseathon</h3><p>Business students or professionals tackle real-world corporate dilemmas, pitching strategic and financial solutions to company executives.</p></article><article className="fm-card" style={sx('--c:#ffd21f')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M15 8.5c-.6-.9-1.8-1.5-3-1.5-1.9 0-3 1-3 2.3 0 3 6 1.7 6 4.7 0 1.3-1.2 2.5-3 2.5-1.4 0-2.6-.6-3.2-1.6M12 5.5v13" /></svg></span><h3>Fin-IdeaThon</h3><p>An ideathon for finance: participants pitch ideas on fintech, markets, personal finance and financial inclusion.</p></article><article className="fm-card" style={sx('--c:#ffd21f')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18" /></svg></span><h3>Bank-a-Thon</h3><p>Banking challenges on credit, payments, risk and customer experience, solved with data, technology and domain insight.</p></article><article className="fm-card" style={sx('--c:#ffd21f')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15 14.5c3 0 6 2 6 5.5" /></svg></span><h3>HR-Thon</h3><p>HR students and professionals solve people challenges, from hiring and engagement to policy and workforce analytics.</p></article><article className="fm-card" style={sx('--c:#ffd21f')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1zM15 9a3 3 0 0 1 0 6M18 6a7 7 0 0 1 0 12" /></svg></span><h3>Marketing Strategy IdeaThon</h3><p>Participants craft go-to-market and brand strategies for a real product or brief, pitched to marketing leaders.</p></article><article className="fm-card" style={sx('--c:#ffd21f')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21h18M5 21V9l5-3v15M10 21V4l9 4v13M14 10h2M14 14h2M14 18h2" /></svg></span><h3>Civicathon / Govathon</h3><p>Citizens, developers, and policymakers team up to solve local municipal issues, such as public transit, waste management, or disaster response.</p></article><article className="fm-card" style={sx('--c:#ffd21f')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 20A7 7 0 0 1 4 13c0-6 7-10 16-10 0 9-4 16-9 17z" /><path d="M4 21c4-6 8-9 12-11" /></svg></span><h3>Greenathon / Climathon</h3><p>Focused strictly on sustainability, clean energy, and climate change solutions.</p></article></div></div><div className={`fm-p${tab === 3 ? ' on' : ''}`} role="tabpanel"><div className="fm-ph"><b style={sx('color:#34e3b5')}>Start-ups</b><span>3 formats</span></div><div className="fm-grid"><article className="fm-card" style={sx('--c:#34e3b5')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z" /></svg></span><h3>Ideathon</h3><p>Participants develop, validate and pitch ideas for a problem statement. No code required, just sharp thinking and a strong pitch.</p></article><article className="fm-card" style={sx('--c:#34e3b5')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8" /></svg></span><h3>Pitchathon</h3><p>Founders and innovators refine and deliver rapid-fire startup pitches to investors, mentors, and judges for funding or incubation spots.</p></article><article className="fm-card" style={sx('--c:#34e3b5')}><span className="fm-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8M15 7h6v6" /></svg></span><h3>Invest-Thon</h3><p>Participants evaluate start-ups or markets and build investment cases, judged on research, risk thinking and conviction.</p></article></div></div></div></div></div></section><section className="v2-sec" id="partner"><div className="v2-wrap"><div className="v2-head"><div className="v2-eyebrow">Zetheta's role</div><h2 className="v2-h2">Organiser, sponsor or knowledge partner</h2><p className="v2-sub">Whatever the format, Zetheta can step in the way your contest needs, and puts it in front of a huge student and early-career audience.</p></div><div className="rl-grid"><article className="rl-card" style={sx('--c:#d59bff')}><div className="rl-top"><span className="rl-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21h18M5 21V8l7-5 7 5v13" /><path d="M9 21v-6h6v6" /></svg></span><span className="rl-n">01</span></div><h3>Organiser</h3><p>Zetheta designs and runs the contest end to end on Zeckathon: problem statements, registrations, marketing, judging and results.</p></article><article className="rl-card" style={sx('--c:#ffd21f')}><div className="rl-top"><span className="rl-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="8" width="18" height="13" rx="2" /><path d="M12 8v13M3 12h18M12 8S10 3 7.5 3a2.5 2.5 0 0 0 0 5M12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" /></svg></span><span className="rl-n">02</span></div><h3>Sponsor</h3><p>Zetheta backs the contest with [prizes, funding or opportunities] and helps bring the right participants in.</p></article><article className="rl-card" style={sx('--c:#34e3b5')}><div className="rl-top"><span className="rl-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3a3 3 0 0 0-3 3 3 3 0 0 0-3 3c0 1.2.7 2.2 1.7 2.7A3 3 0 0 0 6 17a3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3zM15 3a3 3 0 0 1 3 3 3 3 0 0 1 3 3c0 1.2-.7 2.2-1.7 2.7A3 3 0 0 1 18 17a3 3 0 0 1-3 3 3 3 0 0 1-3-3" /></svg></span><span className="rl-n">03</span></div><h3>Knowledge Partner</h3><p>Zetheta brings domain expertise, mentors, judges and AI-powered evaluation to a contest you run.</p></article></div><div className="rc"><div className="rc-h"><span className="rc-dot"></span>Every contest is marketed to</div><div className="rc-grid"><div data-egg-trigger="stat-click" data-egg-message="Numbers are fun. +25 XP" data-egg-color="yellow" className="rc-s" style={sx('--c:#ffd21f')}><b>25,000+</b><span>Colleges</span><small>Students across 25,000+ colleges</small></div><div data-egg-trigger="stat-click" data-egg-message="Numbers are fun. +25 XP" data-egg-color="yellow" className="rc-s" style={sx('--c:#6fd3f5')}><b>600,000+</b><span>LinkedIn followers</span><small>Zetheta's LinkedIn community</small></div><div data-egg-trigger="stat-click" data-egg-message="Numbers are fun. +25 XP" data-egg-color="yellow" className="rc-s" style={sx('--c:#34e3b5')}><b>1M+</b><span>Early-career talent</span><small>Linked with Zetheta</small></div></div></div><div className="rl-cta"><Link className="v2-bp" to="/support">Partner with Zetheta →</Link></div></div></section><section className="v2-sec dt-sec" id="tool"><div className="v2-wrap"><div className="v2-head"><div className="v2-eyebrow">Deep tech</div><h2 className="v2-h2">Our deep tech tool</h2><p className="v2-sub">ZeTheta WorkLens is an AI-driven engine with human loop that analyses solution submissions to problem statements and generates a structured candidate report.</p></div><div className="dt-show"><div className="dt-left"><span className="dt-badge"><i></i>AI engine · Human in the loop</span><h3 className="dt-name">ZeTheta WorkLens</h3><p className="dt-tag">From raw submission to a structured candidate report, scored on the actual work.</p><ul className="dt-caps"><li><span className="dt-ci" style={sx('--c:#d59bff')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.4 5.6L20 11l-5.6 2.4L12 19l-2.4-5.6L4 11l5.6-2.4z" /></svg></span><div><b>Reads every submission</b><small>Analyses code, commits, documents and decks against the problem statement and the contest rubric.</small></div></li><li><span className="dt-ci" style={sx('--c:#34e3b5')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2h9l5 5v15H6z" /><path d="M14 2v6h6M9 13h8M9 17h8" /></svg></span><div><b>Structured candidate report</b><small>Generates a report for every participant with rubric scores, strengths, gaps and suggested judge questions.</small></div></li><li><span className="dt-ci" style={sx('--c:#ffd21f')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z" /><path d="M9 12l2 2 4-4" /></svg></span><div><b>Human in the loop</b><small>AI does the heavy lifting; judges review, question and override, so people make the final call.</small></div></li></ul><Link className="dt-cta" to="/rubrics">See how WorkLens scores →</Link></div><div className="dt-right" aria-hidden="true"><div className="dt-con"><div className="dt-bar0"><span></span><span></span><span></span><em>worklens · evaluate</em></div><div className="dt-cmd"><span className="dt-p">&gt;</span> evaluate <b>github.com/team-07/submission</b><i className="dt-caret"></i></div><div className="dt-rows"><div className="dt-row" style={sx('--w:92%;--c:#ffd21f;--d:0.50s')}><span className="dt-lab">Code quality</span><div className="dt-bar"><i></i></div><span className="dt-ok"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg></span></div><div className="dt-row" style={sx('--w:78%;--c:#34e3b5;--d:1.05s')}><span className="dt-lab">Commits</span><div className="dt-bar"><i></i></div><span className="dt-ok"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg></span></div><div className="dt-row" style={sx('--w:85%;--c:#6fd3f5;--d:1.60s')}><span className="dt-lab">README</span><div className="dt-bar"><i></i></div><span className="dt-ok"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg></span></div><div className="dt-row" style={sx('--w:88%;--c:#d59bff;--d:2.15s')}><span className="dt-lab">Architecture</span><div className="dt-bar"><i></i></div><span className="dt-ok"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg></span></div><div className="dt-row" style={sx('--w:74%;--c:#ff9a3d;--d:2.70s')}><span className="dt-lab">Presentation</span><div className="dt-bar"><i></i></div><span className="dt-ok"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg></span></div></div><div className="dt-log"><p style={sx('--d:.4s')}><i>›</i> Cloning repository and reading commit history…</p><p style={sx('--d:2.2s')}><i>›</i> Matching rubric: Tech projects (1000 points)</p><p style={sx('--d:3.6s')}><i>›</i> Applying tie-break and anti-clustering…</p><p style={sx('--d:4.8s')} className="dt-done"><i>✓</i> Candidate report generated</p></div><div className="dt-foot"><div className="dt-ring"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="50" className="dt-rbg" /><circle cx="60" cy="60" r="50" className="dt-rfg" /></svg><span className="dt-score"></span></div><div className="dt-verdict"><small>Verdict</small><b>Excellent</b><span className="dt-chips"><em>812 / 1000</em><em>Tech track</em><em>Report ready</em></span></div></div><div className="dt-scan"></div></div></div></div><div className="dt-stats"><div className="dt-stat" data-egg-trigger="stat-click" data-egg-message="Numbers are fun. +25 XP" data-egg-color="yellow"><b>10K+</b><small>Submissions evaluated</small></div><div className="dt-stat" data-egg-trigger="stat-click" data-egg-message="Numbers are fun. +25 XP" data-egg-color="yellow"><b>10+</b><small>Rubric parameters</small></div><div className="dt-stat" data-egg-trigger="stat-click" data-egg-message="Numbers are fun. +25 XP" data-egg-color="yellow"><b>60s</b><small>Average evaluation time</small></div><div className="dt-stat" data-egg-trigger="stat-click" data-egg-message="Numbers are fun. +25 XP" data-egg-color="yellow"><b>12+</b><small>Events</small></div></div></div></section><section className="v2-sec" id="games"><div className="v2-wrap"><div className="v2-head"><div className="v2-eyebrow">Initial-round assessments</div><h2 className="v2-h2">Play your way in</h2><p className="v2-sub">Eight short assessment games that test how participants think, used to screen the initial round before the main contest.</p></div><div className="gm-grid"><Link to="/play/bug-hunt-60" className="gm-card" style={sx('--c:#ffd21f')} aria-label={'Play Bug Hunt 60'}><div className="gm-vis"><svg className="gm-art" viewBox="0 0 220 120" aria-hidden="true"><rect x="18" y="20" width="128" height="80" rx="10" className="gs" /><circle cx="32" cy="32" r="3" className="gf" /><circle cx="42" cy="32" r="3" className="gf" /><path d="M30 50h70M30 62h52M30 74h80M30 86h40" className="gl" /><path d="M30 74q5-5 10 0t10 0 10 0 10 0 10 0 10 0 10 0" className="gr" /><circle cx="118" cy="70" r="16" className="ga" /><path d="M130 82l12 12" className="ga" /><circle cx="182" cy="44" r="22" className="gb" /><path d="M182 22a22 22 0 1 1-21 15" className="ga" /><text x="182" y="50" className="gt">60s</text></svg><span className="gm-n">01</span></div><h3>Bug Hunt 60</h3><p>Debugging and attention to detail</p><span className="gm-play"><PlayIcon />Play</span></Link><Link to="/play/spot-the-phish" className="gm-card" style={sx('--c:#ff7ab8')} aria-label={'Play Spot the Phish'}><div className="gm-vis"><svg className="gm-art" viewBox="0 0 220 120" aria-hidden="true"><rect x="16" y="22" width="132" height="76" rx="10" className="gs" /><circle cx="34" cy="40" r="8" className="gb" /><text x="34" y="44" className="gt gt-s">₹</text><path d="M50 38h70M50 50h50" className="gl" /><rect x="30" y="64" width="96" height="18" rx="9" className="gx" /><text x="78" y="77" className="gt gt-m">kyc-upd8.link</text><path d="M184 26l28 48h-56z" className="ga" /><path d="M184 44v14M184 64v2" className="ga" /><text x="184" y="96" className="gt gt-s">FRAUD?</text></svg><span className="gm-n">02</span></div><h3>Spot the Phish</h3><p>Fraud and risk detection</p><span className="gm-play"><PlayIcon />Play</span></Link><Link to="/play/two-truths-and-ai" className="gm-card" style={sx('--c:#34e3b5')} aria-label={'Play Two Truths and AI'}><div className="gm-vis"><svg className="gm-art" viewBox="0 0 220 120" aria-hidden="true"><rect x="14" y="34" width="54" height="52" rx="10" className="gs" /><path d="M30 60l8 8 14-16" className="ga" /><rect x="80" y="34" width="54" height="52" rx="10" className="gs" /><path d="M96 60l8 8 14-16" className="ga" /><rect x="146" y="34" width="60" height="52" rx="10" className="gb" /><rect x="160" y="48" width="32" height="24" rx="6" className="gw" /><circle cx="170" cy="60" r="3" className="gf" /><circle cx="182" cy="60" r="3" className="gf" /><path d="M176 40v8" className="gw" /></svg><span className="gm-n">03</span></div><h3>Two Truths and AI</h3><p>Domain expertise, quick thinking</p><span className="gm-play"><PlayIcon />Play</span></Link><Link to="/play/prompt-war-games" className="gm-card" style={sx('--c:#6fd3f5')} aria-label={'Play Prompt War Games'}><div className="gm-vis"><svg className="gm-art" viewBox="0 0 220 120" aria-hidden="true"><path d="M14 24h78a8 8 0 0 1 8 8v36a8 8 0 0 1-8 8H40l-16 14v-14h-2a8 8 0 0 1-8-8V32a8 8 0 0 1 8-8z" className="gs" /><path d="M30 42h50M30 56h34" className="gl" /><text x="112" y="64" className="gt gt-v">VS</text><path d="M130 34h70a8 8 0 0 1 8 8v36a8 8 0 0 1-8 8h-4v14l-16-14h-50a8 8 0 0 1-8-8V42a8 8 0 0 1 8-8z" className="gb" /><path d="M166 46l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" className="ga gaf" /></svg><span className="gm-n">04</span></div><h3>Prompt War Games</h3><p>Prompting, AI-assisted analysis</p><span className="gm-play"><PlayIcon />Play</span></Link><Link to="/play/virtual-risk-analyzer" className="gm-card" style={sx('--c:#ff9a3d')} aria-label={'Play Virtual Risk Analyzer'}><div className="gm-vis"><svg className="gm-art" viewBox="0 0 220 120" aria-hidden="true"><path d="M24 92a56 56 0 0 1 112 0" className="gk" /><path d="M24 92a56 56 0 0 1 30-49" className="gg" /><path d="M54 43a56 56 0 0 1 52 0" className="gy" /><path d="M106 43a56 56 0 0 1 30 49" className="go" /><path d="M80 92l24-30" className="gw" /><circle cx="80" cy="92" r="5" className="gf" /><rect x="158" y="46" width="46" height="46" rx="10" transform="rotate(10 181 69)" className="gs" /><circle cx="172" cy="60" r="3.5" className="gf" /><circle cx="182" cy="70" r="3.5" className="gf" /><circle cx="192" cy="80" r="3.5" className="gf" /></svg><span className="gm-n">05</span></div><h3>Virtual Risk Analyzer</h3><p>Probability, risk judgement</p><span className="gm-play"><PlayIcon />Play</span></Link><Link to="/play/zone-in" className="gm-card" style={sx('--c:#d59bff')} aria-label={'Play Zone In'}><div className="gm-vis"><svg className="gm-art" viewBox="0 0 220 120" aria-hidden="true"><rect x="18" y="24" width="96" height="20" rx="5" className="gb" /><text x="30" y="38" className="gt gt-s">1</text><path d="M44 34h56" className="gl" /><rect x="18" y="50" width="96" height="20" rx="5" className="gs" /><text x="30" y="64" className="gt gt-s">2</text><path d="M44 60h44" className="gl" /><rect x="18" y="76" width="96" height="20" rx="5" className="gs" /><text x="30" y="90" className="gt gt-s">3</text><path d="M44 86h50" className="gl" /><circle cx="168" cy="62" r="34" className="gs" /><circle cx="168" cy="62" r="22" className="gb" /><circle cx="168" cy="62" r="9" className="ga gaf" /><path d="M168 62l34-34M196 28h8v8" className="gw" /></svg><span className="gm-n">06</span></div><h3>Zone In</h3><p>Workplace judgement, prioritisation</p><span className="gm-play"><PlayIcon />Play</span></Link><Link to="/play/escape-theta" className="gm-card" style={sx('--c:#6fd3f5')} aria-label={'Play Escape Theta'}><div className="gm-vis"><svg className="gm-art" viewBox="0 0 220 120" aria-hidden="true"><path d="M40 54V40a22 22 0 0 1 44 0v14" className="gw" /><rect x="26" y="54" width="72" height="50" rx="10" className="gb" /><circle cx="62" cy="78" r="11" className="ga" /><path d="M53 78h18" className="ga" /><rect x="114" y="52" width="28" height="34" rx="6" className="gs" /><text x="128" y="75" className="gt">3</text><rect x="148" y="52" width="28" height="34" rx="6" className="gs" /><text x="162" y="75" className="gt">7</text><rect x="182" y="52" width="28" height="34" rx="6" className="gx" /><text x="196" y="75" className="gt gt-a">?</text><path d="M114 98h96" className="gd" /></svg><span className="gm-n">07</span></div><h3>Escape Theta</h3><p>Logical analysis, problem solving</p><span className="gm-play"><PlayIcon />Play</span></Link><Link to="/play/portfolio-tetris" className="gm-card" style={sx('--c:#34e3b5')} aria-label={'Play Portfolio Tetris'}><div className="gm-vis"><svg className="gm-art" viewBox="0 0 220 120" aria-hidden="true"><rect x="14" y="36" width="44" height="22" rx="3" className="gy2" /><text x="36" y="51" className="gt gt-m">GOLD</text><rect x="60" y="36" width="40" height="22" rx="3" className="go2" /><text x="80" y="51" className="gt gt-m">CASH</text><rect x="102" y="36" width="30" height="22" rx="3" className="gp2" /><text x="117" y="51" className="gt gt-m">EQ</text><rect x="14" y="62" width="64" height="22" rx="3" className="gg2" /><text x="46" y="77" className="gt gt-m">EQUITY</text><rect x="80" y="62" width="52" height="22" rx="3" className="gp2" /><text x="106" y="77" className="gt gt-m">DEBT</text><rect x="108" y="10" width="12" height="12" rx="2" className="gs" /><rect x="122" y="10" width="12" height="12" rx="2" className="gs" /><path d="M14 90h118" className="gd" /><path d="M156 96a28 28 0 0 1 56 0" className="gk" /><path d="M156 96a28 28 0 0 1 20-27" className="gg" /><path d="M176 69a28 28 0 0 1 28 6" className="gy" /><path d="M184 96l14-16" className="gw" /><text x="184" y="114" className="gt gt-m">RISK</text></svg><span className="gm-n">08</span></div><h3>Portfolio Tetris</h3><p>Investment judgement, decision making</p><span className="gm-play"><PlayIcon />Play</span></Link></div></div></section>

<section className="v2-sec" id="features"><div className="v2-wrap">
<div className="v2-head v2-headcol"><div className="v2-eyebrow">Platform features</div><h2 className="v2-h2">Everything you need to run a contest</h2><p className="v2-sub">From problem statement upload to final leaderboard, ZECKATHON handles the heavy lifting so organisers can focus on the experience.</p></div>
<div className="v2-fgridx"><article className="v2-feat"><span className="v2-fnum">01</span><h3>AI-Powered Scoring</h3><p>Tech repositories and non-tech documents are evaluated with calibrated, contest-specific rubrics.</p></article><article className="v2-feat"><span className="v2-fnum">02</span><h3>Tech Submissions</h3><p>Connect public GitHub repos. We analyse code, commits, README, architecture, and presentation.</p></article><article className="v2-feat"><span className="v2-fnum">03</span><h3>Non-Tech Submissions</h3><p>Evaluate PDFs, DOCX, PPTX, and XLSX files. Optional supporting PPTs are merged into the analysis.</p></article><article className="v2-feat"><span className="v2-fnum">04</span><h3>Live Leaderboards</h3><p>Rankings update automatically after evaluation. Anti-clustering keeps scores discrete and fair.</p></article><article className="v2-feat"><span className="v2-fnum">05</span><h3>RBAC &amp; Roles</h3><p>Admins, organisers, judges, and participants each get the right level of access and action.</p></article><article className="v2-feat"><span className="v2-fnum">06</span><h3>Discrete Scoring</h3><p>Tie-break logic ensures no two teams accidentally share the same score, so every rank is earned.</p></article></div>
</div></section>

<section className="v2-sec" id="how"><div className="v2-wrap">
<div className="v2-head v2-headcol"><div className="v2-eyebrow">How it works</div><h2 className="v2-h2">From setup to podium in four steps</h2></div>
<ol className="v2-steps"><li className="v2-step"><span className="v2-snum">01</span><h3>Create</h3><p>Organisers set up a contest and upload problem statements for each track.</p></li><li className="v2-step"><span className="v2-snum">02</span><h3>Assemble</h3><p>Participants create or join teams and pick the problem statement they want to solve.</p></li><li className="v2-step"><span className="v2-snum">03</span><h3>Submit</h3><p>Teams submit GitHub links for tech tracks or documents for non-tech tracks. PPTs are optional.</p></li><li className="v2-step"><span className="v2-snum">04</span><h3>Evaluate</h3><p>Judges trigger AI evaluation. Scores, verdicts, and leaderboards are ready in seconds.</p></li></ol>
</div></section>

<section className="v2-sec"><div className="v2-wrap">
<div className="v2-cta"><h2 className="v2-h2">Ready to run your next <span className="thon">online contest</span>?</h2><p>Set up a contest in minutes, invite participants, and let the AI evaluator handle the heavy lifting.</p>
<div className="v2-ctab">{user ? (<>{can('create_hackathon') ? <Link className="v2-b1" to="/hackathons/new">Host a contest</Link> : <Link className="v2-b1" to="/hackathons">Explore contests</Link>}<Link className="v2-b2" to="/dashboard">Dashboard</Link></>) : (<><Link className="v2-b1" to="/register">Create your account</Link><Link className="v2-b2" to="/login">Log in</Link></>)}</div></div>
</div></section>
    </PageLayout>
  );
}
