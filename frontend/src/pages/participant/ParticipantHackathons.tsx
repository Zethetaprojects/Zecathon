import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { hackathonsApi } from '../../api/hackathons';
import { MyContest, participantsApi } from '../../api/participants';
import { roundsApi } from '../../api/rounds';
import { tracksApi } from '../../api/tracks';
import PortalMain from '../../components/PortalMain';
import LoadingScreen from '../../components/LoadingScreen';
import { Hackathon, HackathonRound, Track } from '../../types';
import { getHackathonStatus, hackathonPath } from '../../utils/hackathon';
import { monthYear, range } from '../../utils/judgeDates';
import PpIcon from './PpIcon';
import { trackLook } from './common';

/** Contests run before this platform (shown in "Past contests"), as in the participants' portal design. */
const ARCHIVE = [
  { name: 'Pixel Paranoia', format: 'Hackathon', host: 'DJ Sanghvi College' },
  { name: 'Hacked 4.0', format: 'Hackathon', host: 'BMU' },
  { name: 'Start-up Thon', format: 'Start-up pitch', host: 'MIT WPU' },
  { name: 'Game-A-Thon', format: 'Game-A-Thon', host: "St. John's College" },
  { name: 'Aurora', format: 'Hackathon', host: 'Sardar Patel Institute of Technology' },
  { name: 'Vittarth 2.0', format: 'Invest-Thon', host: 'IIT Bombay, Delhi, Kharagpur, Roorkee, Guwahati' },
  { name: 'Vittarth 1.0', format: 'Fin-IdeaThon', host: 'IIT Kharagpur, Roorkee, Guwahati' },
];

type Tab = 'all' | 'open' | 'up' | 'mine' | 'past';
type Fmt = 'a' | 't' | 'i';
type SortKey = 'name' | 'fmt' | 'host' | 'when' | 'you';
interface PastRow { key: string; name: string; format: string; host: string; when: string | null; mine: boolean; to?: string }

const SORTS: { key: SortKey; label: string; a: string; d: string }[] = [
  { key: 'name', label: 'Contest', a: 'Contest A–Z', d: 'Contest Z–A' },
  { key: 'fmt', label: 'Format', a: 'Format A–Z', d: 'Format Z–A' },
  { key: 'host', label: 'Hosted with', a: 'College A–Z', d: 'College Z–A' },
  { key: 'when', label: 'When', a: 'Oldest first', d: 'Newest first' },
  { key: 'you', label: 'You', a: 'Participated first', d: 'Participated last' },
];

const blurMenu = () => (document.activeElement as HTMLElement | null)?.blur();

function Dropdown({ label, value, options, onChange, className = '' }: {
  label: string; value: string; options: { v: string; label: string }[]; onChange: (v: string) => void; className?: string;
}) {
  return (
    <div className={`pp-dd ${className}`}>
      <button type="button" className="pp-ddb">
        <small>{label}</small><span className="v on">{options.find((o) => o.v === value)?.label}</span><PpIcon name="chevron" />
      </button>
      <div className="pp-menu">
        {options.map((o) => (
          <label key={o.v} className={o.v === value ? 'on' : ''} onClick={() => { onChange(o.v); blurMenu(); }}>{o.label}</label>
        ))}
      </div>
    </div>
  );
}

export default function ParticipantHackathons() {
  const [all, setAll] = useState<Hackathon[] | null>(null);
  const [mine, setMine] = useState<MyContest[]>([]);
  const [tracks, setTracks] = useState<Record<number, Track[]>>({});
  const [rounds, setRounds] = useState<Record<number, HackathonRound[]>>({});
  const [tab, setTab] = useState<Tab>('all');
  const [fmt, setFmt] = useState<Fmt>('a');
  const [q, setQ] = useState('');
  const [pf, setPf] = useState('all');
  const [py, setPy] = useState('all');
  const [pc, setPc] = useState('all');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'a' | 'd' }>({ key: 'when', dir: 'd' });
  const [onlyMine, setOnlyMine] = useState(false);

  useEffect(() => {
    hackathonsApi.list().then((r) => setAll(r.data)).catch(() => setAll([]));
    participantsApi.contests().then((r) => setMine(r.data)).catch(() => {});
  }, []);

  const open = useMemo(() => (all ?? []).filter((h) => h.start_date && getHackathonStatus(h.start_date, h.end_date).status !== 'ended'), [all]);
  const soon = useMemo(() => (all ?? []).filter((h) => !h.start_date), [all]);
  const ended = useMemo(() => (all ?? []).filter((h) => h.start_date && getHackathonStatus(h.start_date, h.end_date).status === 'ended'), [all]);

  useEffect(() => {
    open.forEach((h) => {
      tracksApi.list(h.id).then((r) => setTracks((t) => ({ ...t, [h.id]: r.data }))).catch(() => {});
      roundsApi.publicList(h.id).then((r) => setRounds((x) => ({ ...x, [h.id]: r.data }))).catch(() => {});
    });
  }, [open]);

  if (all === null) return <LoadingScreen message="Loading hackathons…" />;

  const myByHack = new Map(mine.map((c) => [c.hackathon.id, c]));
  const match = (s: string) => !q.trim() || s.toLowerCase().includes(q.trim().toLowerCase());
  const kind = (label?: string | null) => ((label || '').toLowerCase().includes('idea') ? 'ideathon' : 'tech');
  const fmtOk = (k: string) => fmt === 'a' || (fmt === 't' ? k === 'tech' : k === 'ideathon');

  // Cards in the open contests: one per track (or one for a contest without tracks).
  const openCards = open.map((h) => {
    const ts = tracks[h.id] ?? [];
    const game = (rounds[h.id] ?? []).find((r) => r.kind === 'game');
    const my = myByHack.get(h.id);
    const cards = ts.length
      ? ts.map((t, i) => ({
          key: `t${t.id}`, name: t.name, k: kind(t.label), mine: my?.track?.id === t.id, ...trackLook(i),
          sub: [t.label, `Track ${String(i + 1).padStart(2, '0')}`, game?.games?.find((g) => g.track_id === t.id)?.name].filter(Boolean).join(' · '),
        }))
      : [{ key: `h${h.id}`, name: h.name, k: 'tech', mine: Boolean(my), ...trackLook(1), sub: [h.partner_name || 'Online', range(h.start_date, h.end_date)].join(' · ') }];
    return { h, my, cards: cards.filter((c) => match(c.name) || match(h.name)) };
  }).filter((x) => x.cards.length);
  const soonCards = soon.filter((h) => match(h.name));

  const pastRows: PastRow[] = [
    ...ended.map((h) => ({ key: `h${h.id}`, name: h.name, format: 'Hackathon', host: h.partner_name || 'Online', when: h.end_date || h.start_date || null,
      mine: myByHack.has(h.id), to: `/public/leaderboard/${h.id}` })),
    ...ARCHIVE.map((a) => ({ key: a.name, ...a, when: null, mine: false })),
  ];
  const formats = [...new Set(pastRows.map((r) => r.format))];
  const hosts = [...new Set(pastRows.map((r) => r.host))];
  const year = (r: PastRow) => (r.when ? new Date(r.when).getFullYear() : 0);
  const thisYear = Math.max(...pastRows.map(year), new Date().getFullYear() - 1);
  const shownPast = pastRows
    .filter((r) => match(r.name) && (pf === 'all' || r.format === pf) && (pc === 'all' || r.host === pc)
      && (py === 'all' || (py === 'y' ? year(r) === thisYear : year(r) !== thisYear)) && (!onlyMine || r.mine))
    .sort((a, b) => {
      const v = (r: PastRow) => (sort.key === 'name' ? r.name : sort.key === 'fmt' ? r.format : sort.key === 'host' ? r.host
        : sort.key === 'when' ? r.when || '' : r.mine ? '0' : '1');
      const c = v(a).localeCompare(v(b));
      return sort.dir === 'a' ? c : -c;
    });

  const myCount = mine.length;
  const openCount = openCards.reduce((n, x) => n + x.cards.filter((c) => fmtOk(c.k)).length, 0);
  const counts: Record<Tab, number> = { all: openCount + soonCards.length + pastRows.length, open: openCount, up: soonCards.length, mine: myCount, past: pastRows.length };
  const TABS: [Tab, string, string][] = [['all', 'All', 't-all'], ['open', 'Open now', 't-open'], ['up', 'Upcoming', 't-up'], ['mine', 'My contests', 't-mine'], ['past', 'Past', 't-past']];
  const setSortKey = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'a' ? 'd' : 'a' } : { key, dir: key === 'when' ? 'd' : 'a' }));

  return (
    <PortalMain className="pp" kicker="Hackathons" title="Play your way in" sub="Pick a track, register with your team, and compete for stipends and job offers.">
      <div className="jx-wrap">
        {TABS.map(([t]) => (
          <input key={t} type="radio" name="pp-t" id={`pp-${t}`} className="jh-x" checked={tab === t} onChange={() => setTab(t)} />
        ))}
        {(['a', 't', 'i'] as Fmt[]).map((f) => (
          <input key={f} type="radio" name="pp-f" id={`pp-f${f}`} className="jh-x" checked={fmt === f} onChange={() => setFmt(f)} />
        ))}
        <div className="jx-bar">
          <div className="jx-seg">
            {TABS.map(([t, label, cls]) => <label key={t} htmlFor={`pp-${t}`} className={cls}>{label} <em>{counts[t]}</em></label>)}
          </div>
          <label className="jx-search">
            <PpIcon name="search" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search contests" aria-label="Search contests" />
          </label>
          <div className="pp-fl">
            <label htmlFor="pp-fa" className="f-a">All formats</label>
            <label htmlFor="pp-ft" className="f-t">Tech</label>
            <label htmlFor="pp-fi" className="f-i">Ideathon</label>
          </div>
        </div>

        {openCards.map(({ h, cards }) => (
          <section key={h.id} className="jx-card pp-sec s-open">
            <div className="pp-evh">
              <div>
                <span className="pp-live"><i></i>{getHackathonStatus(h.start_date, h.end_date).status === 'open' ? 'Live now' : 'Registrations open'}</span>
                <h2>{h.partner_name ? `${h.name} by ${h.partner_name}` : h.name}</h2>
                <p className="jx-m">
                  {[range(h.start_date, h.end_date), 'Online', h.max_team_members ? `Teams of up to ${h.max_team_members}` : '',
                    (tracks[h.id]?.length ?? 0) > 1 ? `${tracks[h.id].length} tracks${h.prizes?.length ? `, ${h.prizes.length * tracks[h.id].length} winning teams` : ''}` : '']
                    .filter(Boolean).join(' · ')}
                </p>
              </div>
              {h.prize_pool && <div className="pp-pz"><small>Stipends worth</small><b>{h.prize_pool}</b><span>Win to get hired</span></div>}
            </div>
            <div className="pp-tcs">
              {cards.map((c) => (
                <article key={c.key} className={`pp-tc${c.mine ? ' mine' : ''} k-${c.k}`} style={{ '--c': c.c } as React.CSSProperties}>
                  <span className="pp-ic"><PpIcon name={c.icon} /></span>
                  <div className="pp-tx">
                    <b>{c.name}</b>
                    <small>{c.mine ? <><em className="pp-rg"><PpIcon name="check" />Registered</em> · {c.sub.split(' · ').slice(1, 2).join('')}</> : c.sub}</small>
                  </div>
                  {c.mine
                    ? <Link className="db-btn y sm" to={hackathonPath(h)}>Open <PpIcon name="right" /></Link>
                    : <Link className="jx-b" to={hackathonPath(h)}>View</Link>}
                </article>
              ))}
            </div>
          </section>
        ))}

        {soonCards.length > 0 && (
          <section className="jx-card pp-sec s-up">
            <div className="jx-gh"><div><h3>Upcoming</h3><small>Announced. Registrations open soon</small></div></div>
            <div className="pp-tcs">
              {soonCards.map((h, i) => (
                <article key={h.id} className="pp-tc pp-soon k-tech" style={{ '--c': trackLook(i + 5).c } as React.CSSProperties}>
                  <span className="pp-ic"><PpIcon name={trackLook(i + 5).icon} /></span>
                  <div className="pp-tx"><b>{h.name}</b><small>{h.partner_name || 'Online'} · Dates soon</small></div>
                  <Link className="jx-b" to={hackathonPath(h)}>View</Link>
                </article>
              ))}
            </div>
          </section>
        )}

        {!openCards.length && !soonCards.length && (tab === 'open' || tab === 'up') && (
          <section className="jx-card"><p className="jx-empty">{q ? 'No contests match your search.' : 'No contests are open right now. New ones appear here as soon as they open.'}</p></section>
        )}

        <section className="jx-card pp-sec s-past">
          <input type="checkbox" id="pm-only" className="jh-x" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
          <div className="jx-gh pp-pgh">
            <div><h3>Past contests</h3><small>Results and winners</small></div>
            <div className="pp-flt">
              <Dropdown className="dd-pf" label="Format" value={pf} onChange={setPf} options={[{ v: 'all', label: 'All formats' }, ...formats.map((f) => ({ v: f, label: f }))]} />
              <Dropdown className="dd-py" label="Year" value={py} onChange={setPy} options={[{ v: 'all', label: 'All years' }, { v: 'y', label: String(thisYear) }, { v: 'old', label: 'Earlier' }]} />
              <Dropdown className="dd-pc" label="College" value={pc} onChange={setPc} options={[{ v: 'all', label: 'All colleges' }, ...hosts.map((c) => ({ v: c, label: c }))]} />
              <Dropdown className="pp-sortm" label="Sort" value={`${sort.key}-${sort.dir}`}
                onChange={(v) => { const [key, dir] = v.split('-'); setSort({ key: key as SortKey, dir: dir as 'a' | 'd' }); }}
                options={SORTS.flatMap((s) => [{ v: `${s.key}-a`, label: s.a }, { v: `${s.key}-d`, label: s.d }])} />
              <label htmlFor="pm-only" className="jx-tg pp-tgl"><span className="jx-sw"><i></i></span>Participated only</label>
            </div>
          </div>
          <ul className="pp-ptab">
            <li className="pp-pth">
              {SORTS.map((s) => (
                <span key={s.key} className="pp-so">
                  <label className={`so-${s.key}-a${sort.key === s.key ? ' on' : ''}`} onClick={() => setSortKey(s.key)}>
                    {s.label}
                    {sort.key !== s.key ? <PpIcon name="sort" className="i-n" /> : <PpIcon name={sort.dir === 'a' ? 'sortup' : 'sortdown'} className="i-on" />}
                  </label>
                </span>
              ))}
              <span></span>
            </li>
            {shownPast.map((r) => (
              <li key={r.key} className={`pp-pr2${r.mine ? ' mine' : ''}`}>
                <b>{r.name}</b>
                <span className="pp-fm">{r.format}</span>
                <span className="pp-hs">{r.host}</span>
                <span className="pp-wh">{r.when ? monthYear(r.when) : <span className="jx-dim">—</span>}</span>
                {r.mine ? <span className="jx-st ok"><i></i>Participated</span> : <span className="jx-dim">—</span>}
                {r.to ? <Link className="jx-a" to={r.to}>Winners</Link> : <span></span>}
              </li>
            ))}
            {!shownPast.length && <li><span className="jx-empty">No past contests match these filters.</span></li>}
          </ul>
        </section>
      </div>
      <p className="jx-help">Running a contest at your college? Write to <a href="mailto:contactus@zetheta.com">contactus@zetheta.com</a></p>
    </PortalMain>
  );
}
