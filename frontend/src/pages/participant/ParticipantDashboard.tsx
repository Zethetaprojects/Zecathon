import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { hackathonsApi } from '../../api/hackathons';
import { MyContest, ParticipantProfile, participantsApi } from '../../api/participants';
import { roundsApi } from '../../api/rounds';
import { tracksApi } from '../../api/tracks';
import PortalMain from '../../components/PortalMain';
import LoadingScreen from '../../components/LoadingScreen';
import { useAuth } from '../../hooks/useAuth';
import { GameProgress, Hackathon, HackathonRound, Track } from '../../types';
import { getHackathonStatus, hackathonPath } from '../../utils/hackathon';
import { range, shortDay } from '../../utils/judgeDates';
import PpIcon from './PpIcon';
import {
  CopyBtn, CountdownBoxes, contestSteps, focusRound, roundState, trackStage, dayShort, gameLook, groupByDay, joined, nextStep, partOfDay, reminderLink, trackLook,
  useCountdown,
} from './common';

/** The contest to feature: the first one not over yet, else the latest. */
export function currentContest(contests: MyContest[]) {
  const live = contests.filter((c) => getHackathonStatus(c.hackathon.start_date ?? undefined, (c.hackathon.submission_deadline || c.hackathon.end_date) ?? undefined).status !== 'ended');
  return [...live].sort((a, b) => (a.hackathon.start_date || '').localeCompare(b.hackathon.start_date || ''))[0] ?? contests[0] ?? null;
}

export const contestTitle = (c: MyContest) => c.track?.name ?? c.hackathon.name;
export const hostLine = (h: { name: string; partner_name: string | null }) => (h.partner_name ? `${h.name} by ${h.partner_name}` : h.name);
export const trackLine = (c: MyContest) =>
  c.track ? `${c.track.label ? `${c.track.label} track` : 'Track'} ${String(c.track.number).padStart(2, '0')}` : '';

interface Todo { key: string; title: string; text: string; icon: string; c?: string; done?: boolean; action?: React.ReactNode }

export default function ParticipantDashboard() {
  const { user } = useAuth();
  const [contests, setContests] = useState<MyContest[] | null>(null);
  const [profile, setProfile] = useState<ParticipantProfile | null>(null);
  const [all, setAll] = useState<Hackathon[]>([]);
  const [rounds, setRounds] = useState<HackathonRound[]>([]);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [progress, setProgress] = useState<Record<number, GameProgress>>({});

  useEffect(() => {
    participantsApi.contests().then((r) => setContests(r.data)).catch(() => setContests([]));
    participantsApi.me().then((r) => setProfile(r.data)).catch(() => {});
    hackathonsApi.list().then((r) => setAll(r.data)).catch(() => {});
  }, []);

  const current = useMemo(() => (contests ? currentContest(contests) : null), [contests]);
  // Not registered anywhere yet: feature the first open contest instead.
  const featured = useMemo(() => all.find((h) => getHackathonStatus(h.start_date, h.end_date).status !== 'ended') ?? null, [all]);
  const focusId = current?.hackathon.id ?? featured?.id;

  useEffect(() => {
    if (!focusId) return;
    roundsApi.publicList(focusId).then((r) => setRounds(r.data)).catch(() => setRounds([]));
    tracksApi.list(focusId).then((r) => setTracks(r.data)).catch(() => setTracks([]));
  }, [focusId]);

  const steps = useMemo(() => {
    const h = current?.hackathon ?? featured;
    const noTrack = Boolean(current && current.hackathon.track_count && !current.track);
    return h ? contestSteps(h, rounds, current?.track?.judging_at, noTrack ? {} : null) : [];
  }, [current, featured, rounds]);
  // Round 0: a team without a track picks one before anything else.
  const noTrack = Boolean(current && current.hackathon.track_count && !current.track);
  const pickState = current ? trackStage({ hasTracks: current.hackathon.track_count > 0, picked: Boolean(current.track) }) : null;
  // Game progress of the team's contest, so a round already played isn't shown as next.
  useEffect(() => {
    if (!current) return;
    rounds.filter((r) => r.kind === 'game' && (r.number === 1 || r.published)).forEach((r) => {
      roundsApi.myGameProgress(current.hackathon.id, r.number).then((res) => setProgress((x) => ({ ...x, [r.number]: res.data }))).catch(() => {});
    });
  }, [current?.hackathon.id, rounds]);
  const states = useMemo(() => {
    if (!current) return [];
    const shown = [...rounds].filter((r) => r.number === 1 || r.published).sort((a, b) => a.number - b.number);
    const firstSub = shown.find((r) => (r.kind ?? 'submission') === 'submission')?.number;
    return shown.map((r) => ({ r, s: roundState(r, {
      startDate: current.hackathon.start_date, deadline: current.hackathon.submission_deadline,
      played: Object.values(progress[r.number]?.members.find((m) => m.you)?.played ?? {}),
      submitted: r.number === firstSub && current.submission_count > 0,
      noTrack: Boolean(current.hackathon.track_count && !current.track),
    }) }));
  }, [current, rounds, progress]);
  const focus = noTrack ? undefined : focusRound(states);
  const focusLive = focus?.s.tone === 'live';
  // The step to mark "Up next": the focus round's (its build step while a submission round is open).
  const submissionLive = focusLive && (focus?.r.kind ?? 'submission') === 'submission';
  const up = noTrack ? steps.find((x) => x.key === 'track') ?? null
    : focus
    ? (submissionLive && steps.find((x) => x.key === `b${focus.r.number}`)) || steps.find((x) => x.round === focus.r.number) || null
    : nextStep(steps);
  const left = useCountdown(focusLive || noTrack ? null : up?.when);
  const ROUND_KIND: Record<string, string> = { game: 'Games', interview: 'AI interview', submission: 'Build & submit' };

  if (contests === null) return <LoadingScreen message="Loading your dashboard…" />;

  const first = (profile?.full_name || user?.display_name || user?.username || '').split(' ')[0];
  const h = current?.hackathon;
  const path = h ? hackathonPath(h) : featured ? hackathonPath(featured) : '/hackathons';
  const name = h ? hostLine(h) : featured ? featured.name : '';
  const sub = current && left
    ? `${name} opens in ${left.days} day${left.days === 1 ? '' : 's'}. Here's what to do next.`
    : current ? `You're in ${contestTitle(current)}. Here's what to do next.`
      : 'Pick a contest, team up and start playing.';

  // "Do these next"
  const todos: Todo[] = [];
  if (current) {
    const team = current.team;
    const max = h?.max_team_members ?? 0;
    team.members.filter((m) => !m.is_me && !m.has_cv).forEach((m) => todos.push({
      key: `cv${m.user_id}`, title: `Remind ${m.name.split(' ')[0]} to add their CV`,
      text: 'Your problem statement stays locked until every member has one', icon: 'file', c: '#ff7ab8',
      action: <a className="db-btn y sm" href={reminderLink(m.name, contestTitle(current))} target="_blank" rel="noreferrer">Send reminder</a>,
    }));
    if (!profile?.has_cv) todos.push({ key: 'mycv', title: 'Upload your CV', text: 'Needed to unlock problem statements', icon: 'file', c: '#ff7ab8',
      action: <Link className="db-btn y sm" to="/profile">Upload</Link> });
    if (!current.track && current.hackathon.track_count) todos.unshift({ key: 'track', title: 'Choose your track (Round 0)', text: 'Do this first: it decides your games, statements and interview', icon: 'sparkle', c: '#ffd21f',
      action: <Link className="db-btn y sm" to={path}>Pick</Link> });
    if (max && team.members.length < max && team.join_code) todos.push({ key: 'invite', title: team.members.length === max - 1 ? 'Invite a third teammate' : 'Invite a teammate',
      text: `Optional · teams can have up to ${max} members`, icon: 'users', c: '#d59bff', action: <CopyBtn text={team.join_code} label="Copy code" /> });
    if (!profile?.github && (current.track?.label || '').toLowerCase() !== 'ideathon') todos.push({ key: 'gh', title: 'Add your GitHub',
      text: 'Tech tracks submit a GitHub repository', icon: 'github', c: '#6fd3f5',
      action: <Link className="jx-b" to="/participant/setup?step=2&from=profile">Add</Link> });
    if (profile && !profile.setup_done_at) todos.push({ key: 'setup', title: 'Finish your profile', text: 'Organisers and recruiters see it when you compete', icon: 'user', c: '#34e3b5',
      action: <Link className="jx-b" to="/participant/setup">Finish</Link> });
    todos.push({ key: 'reg', title: `Register for ${h?.name}`, text: [current.track?.name, team.name].filter(Boolean).join(' · '), icon: 'check', done: true });
    if (profile?.has_cv) todos.push({ key: 'cvdone', title: 'Upload your CV', text: [profile.cv_filename, shortDay(profile.cv_uploaded_at, false)].filter(Boolean).join(' · '), icon: 'check', done: true });
  }
  const doneCount = todos.filter((t) => t.done).length;

  const gameRound = focus?.r.kind === 'game' ? focus.r
    : current ? states.find((x) => x.r.kind === 'game' && x.s.tone !== 'done' && x.s.tone !== 'closed')?.r
      : rounds.find((r) => r.kind === 'game');
  const games = (gameRound?.games ?? []).filter((g) => g.track_id == null || !current?.track || g.track_id === current.track.id);

  const myTrackIds = new Set(contests.map((c) => c.track?.id).filter(Boolean));
  const myHackIds = new Set(contests.map((c) => c.hackathon.id));
  const more: { key: string; to: string; name: string; sub: string; c: string; icon: string }[] = [];
  all.filter((x) => !myHackIds.has(x.id) && getHackathonStatus(x.start_date, x.end_date).status !== 'ended').slice(0, 2).forEach((x, i) =>
    more.push({ key: `h${x.id}`, to: hackathonPath(x), name: x.name, sub: [x.partner_name || 'Online', range(x.start_date, x.end_date)].filter(Boolean).join(' · '), ...trackLook(i + 4) }));
  if (more.length < 2) {
    const wanted = new Set(profile?.interests ?? []);
    const others = tracks.filter((t) => !myTrackIds.has(t.id));
    const ranked = [...others.filter((t) => (t.areas ?? []).some((a) => wanted.has(a))), ...others.filter((t) => !(t.areas ?? []).some((a) => wanted.has(a)))];
    ranked.slice(0, 2 - more.length).forEach((t) => {
      const idx = tracks.indexOf(t);
      more.push({ key: `t${t.id}`, to: path, name: t.name, sub: `${h?.name ?? featured?.name ?? ''} · ${t.label ? `${t.label} track` : 'Track'} ${String(idx + 1).padStart(2, '0')}`, ...trackLook(idx) });
    });
  }

  return (
    <PortalMain className="pp" kicker="Participant dashboard" title={`Hey ${first}`} sub={sub}>
      <div className="pp-top">
        <section className="jx-card pp-hero pp-hero2">
          {current ? (
            <>
              <div className="pp-tags">
                <span className="pp-reg"><PpIcon name="check" />Registered</span>
                {h?.start_date && <span>{range(h.start_date, h.end_date)}</span>}
                <span>Online</span>
                <span>Team {current.team.name.replace(/^team\s+/i, '')}</span>
              </div>
              <p className="pp-ev">{[hostLine(current.hackathon), trackLine(current)].filter(Boolean).join(' · ')}</p>
              <h2>{contestTitle(current)}</h2>
            </>
          ) : featured ? (
            <>
              <div className="pp-tags"><span>{range(featured.start_date, featured.end_date) || 'Dates soon'}</span><span>{featured.partner_name || 'Online'}</span></div>
              <p className="pp-ev">Open for registration</p>
              <h2>{featured.name}</h2>
            </>
          ) : (
            <>
              <p className="pp-ev">No open contests right now</p>
              <h2>Stay tuned</h2>
            </>
          )}
          {(h?.prize_pool || featured?.prize_pool) && (
            <p className="pp-prize"><b>{h?.prize_pool || featured?.prize_pool}</b> in stipends{(h?.track_count || 0) > 1 ? ` across ${h?.track_count} tracks` : ''} · win to get hired</p>
          )}
          {noTrack && (
            <div className="pp-hr2 pd-now">
              <small>Now</small>
              <b>Round 0 · Choose your track</b>
              <span>Your team picks one of {current?.hackathon.track_count} tracks before Round 1</span>
            </div>
          )}
          {focus && focusLive && (
            <div className="pp-hr2 pd-now">
              <small>Now</small>
              <b>Round {focus.r.number} · {ROUND_KIND[focus.r.kind ?? 'submission']}</b>
              <span>{focus.r.kind === 'game' ? 'Every member plays every game' : focus.r.kind === 'interview' ? 'Every member records their own interview' : 'Your team leader submits before the deadline'}</span>
            </div>
          )}
          {up?.when && left && (
            <div className="pp-hr2">
              <small>{up.round ? `Round ${up.round} opens in` : `${up.title} in`}</small>
              <CountdownBoxes iso={up.when} small label={`${up.title} in ${left.days} days`} />
              <span>{dayShort(up.when)}, {partOfDay(up.when).toLowerCase()}</span>
            </div>
          )}
          <div className="jx-acts" style={!up?.when || !left ? { marginTop: 18 } : undefined}>
            {current ? (
              <>
                {noTrack ? <Link className="db-btn y" to={`${path}#tracks`}>Choose your track <PpIcon name="right" /></Link> : <Link className="db-btn y" to={focusLive ? `${path}#round-${focus!.r.number}` : path}>{focusLive ? `Go to Round ${focus!.r.number}` : 'Open contest'} <PpIcon name="right" /></Link>}
                <Link className="db-btn g" to={focusLive || noTrack ? path : `${path}#scoring`}>{focusLive || noTrack ? 'Open contest' : "How you're scored"}</Link>
              </>
            ) : (
              <>
                <Link className="db-btn y" to={featured ? path : '/hackathons'}>{featured ? 'Join this contest' : 'Browse hackathons'} <PpIcon name="right" /></Link>
                <Link className="db-btn g" to="/hackathons">All hackathons</Link>
              </>
            )}
          </div>
        </section>

        <section className="jx-card pp-do">
          <div className="jx-sh"><h3>Do these next</h3>{todos.length > 0 && <span>{doneCount} of {todos.length} done</span>}</div>
          {todos.length > 0 ? (
            <>
              <div className="pp-pr pp-dop"><i style={{ width: `${Math.round((doneCount / todos.length) * 100)}%` }}></i></div>
              <ul className="jx-todo pp-todo pp-scroll">
                {todos.map((t) => (
                  <li key={t.key} className={t.done ? 'pp-done' : ''}>
                    <span className="pp-ti" style={t.c ? ({ '--c': t.c } as React.CSSProperties) : undefined}><PpIcon name={t.icon} /></span>
                    <div><b>{t.title}</b><small>{t.text}</small></div>
                    {t.done ? <span className="pp-dn">Done</span> : t.action}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <ul className="jx-todo pp-todo">
              <li><span className="pp-ti" style={{ '--c': '#ffd21f' } as React.CSSProperties}><PpIcon name="sparkle" /></span>
                <div><b>Join a contest</b><small>Create a team or join one with a team code</small></div>
                <Link className="db-btn y sm" to={featured ? path : '/hackathons'}>Join</Link></li>
              {profile && !profile.setup_done_at && (
                <li><span className="pp-ti" style={{ '--c': '#34e3b5' } as React.CSSProperties}><PpIcon name="user" /></span>
                  <div><b>Finish your profile</b><small>Organisers and recruiters see it when you compete</small></div>
                  <Link className="jx-b" to="/participant/setup">Finish</Link></li>
              )}
              {profile && !profile.has_cv && (
                <li><span className="pp-ti" style={{ '--c': '#ff7ab8' } as React.CSSProperties}><PpIcon name="file" /></span>
                  <div><b>Upload your CV</b><small>Needed to unlock problem statements</small></div>
                  <Link className="jx-b" to="/profile">Upload</Link></li>
              )}
            </ul>
          )}
        </section>
      </div>

      {steps.length > 0 && (
        <section className="jx-card">
          <div className="jx-sh pp-jh"><h3>How {h?.name ?? featured?.name} works</h3><Link className="jx-a" to={path}>Full details</Link></div>
          <div className="pp-jr2" style={{ '--cols': groupByDay(steps).map((g) => `${g.steps.length}fr`).join(' ') } as React.CSSProperties}>
            {groupByDay(steps).map((g) => (
              <div key={g.label + g.steps[0].key} className="pp-jg" style={{ '--n': g.steps.length } as React.CSSProperties}>
                <div className="pp-jd"><b>{g.label}</b></div>
                <div className="pp-jc">
                  {g.steps.map((s) => (
                    <div key={s.key} className={`pp-js${s === up ? ' now' : ''}`} style={{ '--c': s.c } as React.CSSProperties}>
                      <span><PpIcon name={s.icon} /></span><b>{s.title}</b>{s === up && <em className="pp-next">Up next</em>}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {(games.length > 0 || current) && (
        <div className="jx-2">
          {games.length > 0 && (
            <section className="jx-card">
              <div className="jx-sh"><h3>Round {gameRound?.number} games</h3><span>{dayShort(gameRound?.window_start || gameRound?.opens_at || h?.start_date)}</span></div>
              <div className="pp-gs">
                {games.map((g) => (
                  <Link key={g.slug} className="pp-g" to={`${path}#round-${gameRound?.number}`} style={{ '--c': gameLook(g.slug).c } as React.CSSProperties}>
                    {gameLook(g.slug).img && <img src={gameLook(g.slug).img} alt="" />}
                    <div><b>{g.name}</b><small>{g.skills || gameLook(g.slug).text}</small></div>
                  </Link>
                ))}
              </div>
            </section>
          )}
          {current && <TeamCard contest={current} />}
          {games.length === 0 && states.length > 0 && (
            <section className="jx-card">
              <div className="jx-sh"><h3>Your progress</h3><span>{states.filter((x) => x.s.tone === 'done').length} of {states.filter((x) => x.s.tone !== 'off').length} rounds done</span></div>
              <ol className="pc-prog">
                {pickState && (
                  <li className={`t-${pickState.tone}`} style={{ '--c': '#34e3b5' } as React.CSSProperties}>
                    <span className="pc-dot">{pickState.tone === 'done' ? <PpIcon name="check" /> : 0}</span>
                    <div><b>Round 0 · Choose your track</b></div>
                    <span className={`pc-chip t-${pickState.tone}`}>{pickState.label}</span>
                    <Link className="jx-a" to={`${path}#tracks`}>{noTrack ? 'Pick' : 'Open'}</Link>
                  </li>
                )}
                {states.map(({ r, s: st }) => (
                  <li key={r.number} className={`t-${st.tone}`} style={{ '--c': r.kind === 'game' ? '#ffd21f' : r.kind === 'interview' ? '#ff7ab8' : '#d59bff' } as React.CSSProperties}>
                    <span className="pc-dot">{st.tone === 'done' ? <PpIcon name="check" /> : r.number}</span>
                    <div><b>Round {r.number} · {ROUND_KIND[r.kind ?? 'submission']}</b></div>
                    <span className={`pc-chip t-${st.tone}`}>{st.label}</span>
                    <Link className="jx-a" to={`${path}#round-${r.number}`}>Open</Link>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}

      {more.length > 0 && (
        <section className="jx-card pp-more">
          <div className="jx-sh"><h3>More contests for you</h3><Link className="jx-a" to="/hackathons">All hackathons</Link></div>
          <div className="pp-mcs">
            {more.map((m) => (
              <Link key={m.key} className="pp-mc" to={m.to} style={{ '--c': m.c } as React.CSSProperties}>
                <span><PpIcon name={m.icon} /></span><div><b>{m.name}</b><small>{m.sub}</small></div><em>View</em>
              </Link>
            ))}
          </div>
        </section>
      )}
      <p className="jx-help">Stuck? Write to <a href="mailto:contactus@zetheta.com">contactus@zetheta.com</a></p>
    </PortalMain>
  );
}

const MEMBER_COLOURS = ['#ffd21f', '#34e3b5', '#d59bff', '#6fd3f5', '#ff9a3d', '#ff7ab8'];

/** The team: who's in it, who still needs a CV, open spots and the team code. */
export function TeamCard({ contest, compact }: { contest: MyContest; compact?: boolean }) {
  const { team, hackathon } = contest;
  const max = hackathon.max_team_members ?? team.members.length;
  const open = Math.max(0, max - team.members.length);
  return (
    <section className="jx-card">
      <div className="jx-sh">
        <h3>{compact ? 'Your team' : `Team ${team.name.replace(/^team\s+/i, '')}`}</h3>
        <span>{compact ? `${team.members.length} of ${max}` : `${team.members.length} of ${max} spots filled`}</span>
      </div>
      <ul className={`jx-list ${compact ? 'pp-tm' : 'pp-team'}`}>
        {team.members.map((m, i) => (
          <li key={m.user_id}>
            <i style={{ '--c': MEMBER_COLOURS[i % MEMBER_COLOURS.length] } as React.CSSProperties}>{m.initials}</i>
            <div><b>{m.name}</b><small>{[m.is_me ? 'You' : joined(m.joined_at), m.role === 'leader' ? 'Team lead' : ''].filter(Boolean).join(' · ')}</small></div>
            {compact
              ? <PpIcon name={m.has_cv ? 'ok' : 'wait'} className={m.has_cv ? 'pp-ok' : 'pp-wt'} />
              : <span className={`jx-st ${m.has_cv ? 'ok' : 'wait'}`}><i></i>{m.has_cv ? 'CV added' : 'No CV yet'}</span>}
          </li>
        ))}
        {Array.from({ length: open }).map((_, i) => (
          <li key={`open${i}`} className="pp-open"><i>+</i><div><b>Open spot</b><small>Share your team code to invite</small></div><span></span></li>
        ))}
      </ul>
      {team.join_code && (
        <div className="pp-code"><span>Team code</span><b>{team.join_code}</b><CopyBtn text={team.join_code} /></div>
      )}
    </section>
  );
}
