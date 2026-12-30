import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate } from 'react-router-dom';
import { authApi } from '../../api/auth';
import { gamesApi } from '../../api/games';
import { MyContest, participantsApi } from '../../api/participants';
import { roundsApi } from '../../api/rounds';
import { tracksApi } from '../../api/tracks';
import PortalMain from '../../components/PortalMain';
import { InterviewRoundCards } from '../../components/InterviewRounds';
import { useAuth } from '../../hooks/useAuth';
import { useConfirm } from '../../hooks/useConfirm';
import { GameProgress, Hackathon, HackathonRound, MyTrack, ProblemStatement, Submission, Team } from '../../types';
import { uploadUrl } from '../../utils/download';
import { formatError } from '../../utils/formatError';
import { hackathonPath, isPast } from '../../utils/hackathon';
import { calendarLink, range, time } from '../../utils/judgeDates';
import { DEFAULT_NON_TECH_RUBRIC, DEFAULT_TECH_RUBRIC } from '../../utils/rubric';
import { teamInRound } from '../../utils/tracks';
import PpIcon from './PpIcon';
import EmployerSharingCard from './EmployerSharingCard';
import CollegeCard from './CollegeCard';
import { TeamCard, trackLine } from './ParticipantDashboard';
import { CountdownBoxes, contestSteps, dayShort, focusRound, gameLook, nextStep, partOfDay, roundState, trackLook, trackStage } from './common';

type Tab = 'overview' | 'rounds' | 'statements' | 'prizes' | 'rules' | 'faq';

const ROUND_LOOK: Record<string, { c: string; icon: string; kind: string }> = {
  game: { c: '#ffd21f', icon: 'game', kind: 'Games' },
  interview: { c: '#ff7ab8', icon: 'robot', kind: 'AI interview' },
  submission: { c: '#d59bff', icon: 'code', kind: 'Build & submit' },
};

/** Which tab (and round) a link's #hash points at. Games send players back to #round-<n>. */
function fromHash(hash: string): { tab: Tab; round?: number } | null {
  const h = hash.replace(/^#/, '');
  const round = /^round-(\d+)$/.exec(h);
  if (round) return { tab: 'rounds', round: Number(round[1]) };
  if (h === 'statement' || h === 'statements') return { tab: 'statements' };
  if (h === 'tracks' || h === 'overview') return { tab: 'overview' };
  if (h === 'scoring' || h === 'rules') return { tab: 'rules' };
  if (h === 'rounds' || h === 'prizes' || h === 'faq') return { tab: h };
  return null;
}

/** Text cut to a few lines with "Read more". */
function More({ text, lines = 4 }: { text: string; lines?: number }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 260 || text.split('\n').length > lines;
  return (
    <>
      <p className={`pc-txt${long && !open ? ' cut' : ''}`} style={{ '--l': lines } as React.CSSProperties}>{text}</p>
      {long && <button type="button" className="jx-a pc-more" onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Read more'}</button>}
    </>
  );
}

/** The contest page for a signed-in participant: a banner, tabs and a sticky status panel. Organisers and visitors get the full page. */
export default function ParticipantContest({ hackathon, rounds, myTeam, submissions, onChanged }: {
  hackathon: Hackathon;
  rounds: HackathonRound[];
  myTeam?: Team;
  submissions: Submission[];
  onChanged: () => void;
}) {
  const { user } = useAuth();
  const confirm = useConfirm();
  const [contest, setContest] = useState<MyContest | null>(null);
  const [mine, setMine] = useState<MyTrack | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [changing, setChanging] = useState(false);
  // Per game round: who in the team has played, and the viewer's own scores (teammates' after results are published).
  const [progress, setProgress] = useState<Record<number, GameProgress>>({});
  const start = fromHash(window.location.hash);
  const [tab, setTab] = useState<Tab>(start?.tab ?? 'overview');
  const [openRound, setOpenRound] = useState<number | null>(start?.round ?? null);

  useEffect(() => {
    participantsApi.contests().then((r) => setContest(r.data.find((c) => c.hackathon.id === hackathon.id) ?? null)).catch(() => {});
    if (myTeam && hackathon.tracks?.length) tracksApi.mine(hackathon.id).then((r) => setMine(r.data)).catch(() => {});
  }, [hackathon.id, myTeam?.id, myTeam?.track_id]);

  // In-page links (#round-2, #statement, #tracks …) switch tabs instead of scrolling a long page.
  useEffect(() => {
    const onHash = () => {
      const to = fromHash(window.location.hash);
      if (!to) return;
      setTab(to.tab);
      if (to.round != null) setOpenRound(to.round);
      const id = to.round != null ? `round-${to.round}` : window.location.hash.slice(1);
      window.setTimeout(() => (document.getElementById(id) ?? document.getElementById('pc-tabs'))?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
    };
    window.addEventListener('hashchange', onHash);
    if (start) window.setTimeout(onHash, 300);
    return () => window.removeEventListener('hashchange', onHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const go = (to: Tab, round?: number) => {
    setTab(to);
    if (round != null) setOpenRound(round);
    window.history.replaceState(null, '', `#${round != null ? `round-${round}` : to}`);
    const bar = document.getElementById('pc-tabs');
    if (bar && bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: 'start' });
    if (round != null) window.setTimeout(() => document.getElementById(`round-${round}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
  };

  const tracks = useMemo(() => [...(hackathon.tracks ?? [])].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id), [hackathon.tracks]);
  const track = tracks.find((t) => t.id === myTeam?.track_id) ?? null;
  const trackIndex = track ? tracks.indexOf(track) : -1;
  // Round 0: a team in a contest with tracks picks one before anything that depends on it.
  const noTrack = Boolean(myTeam && tracks.length && !track);
  const pickState = myTeam ? trackStage({ hasTracks: tracks.length > 0, picked: Boolean(track), canChange: mine ? mine.can_change : null, deadline: mine?.track_deadline }) : null;
  const pickNow = noTrack && pickState?.tone === 'live';
  // Only the team leader picks (or changes) the track; members see who does.
  const canPick = Boolean(mine?.can_change && mine.is_leader !== false);
  const leaderNote = `Only your team leader${mine?.leader_name ? `, ${mine.leader_name},` : ''} can pick the track.`;
  // Round 0 popup: opens by itself for a team that still has to pick (always from the
  // "choose your track" email link, otherwise once per browser session).
  const [pickOpen, setPickOpen] = useState(false);
  const [pickSel, setPickSel] = useState<number | null>(null);
  useEffect(() => {
    if (!pickNow) { setPickOpen(false); return; }
    const key = `zk-track-popup-${hackathon.id}`;
    if (window.location.hash === '#tracks' || !sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, '1');
      setPickOpen(true);
    }
  }, [pickNow, hackathon.id]);
  useEffect(() => {
    if (!pickOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPickOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pickOpen]);
  const openPicker = (e?: React.MouseEvent) => {
    if (!pickNow) return;
    e?.preventDefault();
    setPickSel(null);
    setPickOpen(true);
  };
  const steps = useMemo(() => contestSteps(hackathon, rounds, track?.judging_at, noTrack ? { deadline: mine?.track_deadline } : null),
    [hackathon, rounds, track?.judging_at, noTrack, mine?.track_deadline]);
  const up = nextStep(steps);
  const ideathon = (track?.label || '').toLowerCase().includes('idea');
  const path = hackathonPath(hackathon);
  const host = hackathon.partner_name ? `${hackathon.name} by ${hackathon.partner_name}` : hackathon.name;
  const sortedRounds = useMemo(() => [...rounds].sort((a, b) => a.number - b.number), [rounds]);
  const shownRounds = sortedRounds.filter((r) => r.number === 1 || r.published);
  const gameRounds = shownRounds.filter((r) => r.kind === 'game');
  const gameRoundKey = gameRounds.map((r) => r.number).join(',');
  useEffect(() => {
    if (!myTeam) return;
    gameRounds.forEach((r) => {
      roundsApi.myGameProgress(hackathon.id, r.number).then((res) => setProgress((x) => ({ ...x, [r.number]: res.data }))).catch(() => {});
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hackathon.id, myTeam?.id, myTeam?.track_id, gameRoundKey]);
  const statements = hackathon.problem_statements ?? [];
  const members = contest?.team.members ?? [];
  const withCv = members.filter((m) => m.has_cv);
  const missingCv = members.filter((m) => !m.has_cv);
  const deadline = hackathon.submission_deadline;
  // Only the team leader submits for the team.
  const iLead = !myTeam?.members?.length || myTeam.members.some((m) => m.user_id === user?.id && m.role === 'leader');
  const firstSubmissionRound = shownRounds.find((r) => (r.kind ?? 'submission') === 'submission')?.number ?? 1;
  const roundDeadline = (r: HackathonRound) => (r.number === 1 ? deadline : r.submission_deadline || deadline) || null;
  const statementsOf = (r: HackathonRound) => statements.filter((ps) => (ps.round_number ?? firstSubmissionRound) === r.number);

  /** Where the viewer's team stands in a round. */
  const stateOf = (r: HackathonRound) => roundState(r, {
    startDate: hackathon.start_date, deadline,
    played: Object.values(progress[r.number]?.members.find((m) => m.you)?.played ?? {}),
    submitted: submissions.some((s) => (s.round_number ?? firstSubmissionRound) === r.number),
    inRound: myTeam ? teamInRound(r, myTeam) : null,
    noTrack,
  });
  // The round to open first: the first one that is live, else the next upcoming one.
  const states = shownRounds.map((r) => ({ r, s: stateOf(r) }));
  const current = noTrack ? 0 : focusRound(states)?.r.number ?? null;
  const expanded = openRound ?? current;

  const play = async (round: HackathonRound, slug: string) => {
    setBusy(`${round.number}:${slug}`);
    setError('');
    try {
      window.location.href = (await gamesApi.launch(hackathon.id, round.number, slug)).data.url;
    } catch (err) {
      setError(formatError(err, 'Could not open the game'));
      setBusy('');
    }
  };
  const connect = async () => {
    setBusy('zt');
    try {
      window.location.href = (await authApi.zethetaLinkStart()).data.url;
    } catch (err) {
      setError(formatError(err, 'Could not start connecting ZeTheta'));
      setBusy('');
    }
  };
  const pickTrack = async (id: number, name: string, confirmed = false) => {
    if (!myTeam) return;
    const ok = confirmed || await confirm({
      title: `Pick ${name}?`,
      message: "Your whole team plays this track's game and works on its problem statements. You can change it until someone in your team plays the track game or you submit, or until the picking deadline.",
      confirmLabel: 'Pick this track',
    });
    if (!ok) return;
    setBusy('track');
    setError('');
    try {
      await tracksApi.setTeamTrack(myTeam.id, id);
      setPickOpen(false);
      onChanged();
    } catch (err) {
      setError(formatError(err, 'Could not pick the track'));
    } finally {
      setBusy('');
    }
  };

  // What's next for the team: the round that is open now, else the next one to open.
  const roundOpens = (r: HackathonRound) => r.window_start || r.opens_at || (r.number === 1 ? hackathon.start_date : null) || null;
  const roundCloses = (r: HackathonRound) => (r.kind === 'game' ? r.window_end || null : r.kind === 'interview' ? null : roundDeadline(r));
  const liveRound = states.find((x) => x.s.tone === 'live')?.r;
  const nextRound = states.find((x) => x.s.tone === 'up')?.r;
  const focus = liveRound ?? nextRound;
  const focusKind = focus ? ROUND_LOOK[focus.kind ?? 'submission'].kind : '';
  const focusOpens = focus ? roundOpens(focus) : null;
  const focusCloses = focus ? roundCloses(focus) : null;
  const next = noTrack
    ? {
        title: 'Round 0 · Choose your track',
        when: pickNow
          ? mine?.track_deadline ? `Open now · closes ${dayShort(mine.track_deadline)}, ${time(mine.track_deadline)}` : 'Open now · do this before Round 1'
          : `${mine?.locked_reason ?? 'Track picking is closed'}. Ask the organisers to place your team.`,
        countdown: pickNow ? mine?.track_deadline ?? null : null,
      }
    : focus
    ? {
        title: `Round ${focus.number} · ${focusKind}`,
        when: liveRound
          ? focusCloses ? `Open now · closes ${dayShort(focusCloses)}, ${time(focusCloses)}` : 'Open now'
          : focusOpens && !isPast(focusOpens) ? `Opens ${dayShort(focusOpens)}, ${time(focusOpens)}` : 'Opens after the earlier round',
        countdown: liveRound ? focusCloses : focusOpens && !isPast(focusOpens) ? focusOpens : null,
      }
    : up ? { title: `${up.round ? `Round ${up.round} · ` : ''}${up.title}`, when: up.whenLabel, countdown: up.when } : null;

  // The one main action for where the team is now.
  const primary = !myTeam ? <Link className="db-btn y" to={`/hackathons/${hackathon.id}/teams`}>Join or create a team <PpIcon name="right" /></Link>
    : noTrack ? (pickNow ? <a className="db-btn y" href="#tracks" onClick={openPicker}>{canPick || !mine ? 'Choose your track' : 'Your leader picks the track'} <PpIcon name="right" /></a>
      : <Link className="db-btn y" to="/support">Ask the organisers <PpIcon name="right" /></Link>)
      : liveRound ? (
        liveRound.kind === 'game' ? <a className="db-btn y" href={`#round-${liveRound.number}`}>Play Round {liveRound.number} games <PpIcon name="right" /></a>
          : liveRound.kind === 'interview' ? <a className="db-btn y" href={`#round-${liveRound.number}`}>Go to Round {liveRound.number} interview <PpIcon name="right" /></a>
            : <a className="db-btn y" href="#statement">Open problem statements <PpIcon name="right" /></a>)
        : nextRound && focusOpens && !isPast(focusOpens) ? <span className="db-btn y pp-dis"><PpIcon name="lock" />Round {nextRound.number} opens {dayShort(focusOpens)}</span>
          : <Link className="db-btn y" to={`/hackathons/${hackathon.id}/teams`}>Your team <PpIcon name="right" /></Link>;
  const calendarAt = next?.countdown || up?.when || hackathon.start_date;
  const rubric = hackathon.rubric?.[ideathon ? 'non_tech' : 'tech'] ?? (ideathon ? DEFAULT_NON_TECH_RUBRIC : DEFAULT_TECH_RUBRIC);
  const prizes = hackathon.prizes ?? [];
  const banner = hackathon.banner_path ? uploadUrl(hackathon.banner_path) : null;
  const logo = hackathon.partner_logo_path ? uploadUrl(hackathon.partner_logo_path) : null;
  const initialsOf = (s: string) => s.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const status = isPast(hackathon.end_date) ? 'Ended' : hackathon.start_date && !isPast(hackathon.start_date) ? 'Upcoming' : 'Live';

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'rounds', label: 'Rounds', count: shownRounds.length || undefined },
    { id: 'statements', label: 'Problem statements', count: statements.length || undefined },
    ...(prizes.length ? [{ id: 'prizes' as Tab, label: 'Prizes' }] : []),
    { id: 'rules', label: 'Rules & scoring' },
    { id: 'faq', label: 'FAQs' },
  ];

  /* ---------- pieces ---------- */

  const gameBody = (full: HackathonRound) => {
    const taking = myTeam ? teamInRound(full, myTeam) : null;
    const live = full.game_status === 'live';
    const games = (full.games ?? []).filter((g) => g.track_id == null || !track || g.track_id === track.id);
    const needsZt = games.some((g) => !g.launch) && !user?.zetheta_linked && taking && full.game_status !== 'closed';
    const opens = full.window_start || full.opens_at || (full.number === 1 ? hackathon.start_date : null);
    const prog = progress[full.number];
    const me = prog?.members.find((m) => m.you);
    const pct = (v: number | null | undefined) => (v == null ? '' : `${Math.round(v * 10) / 10}%`);
    return (
      <>
        {needsZt && (
          <p className="jx-msg ok">Connect your ZeTheta account to play the games marked "ZeTheta sign-in". Games you play before connecting don't count for your team.{' '}
            <button type="button" className="jx-a" onClick={connect} disabled={busy === 'zt'}>{busy === 'zt' ? 'Opening…' : 'Connect ZeTheta'}</button></p>
        )}
        <div className="pp-gcs">
          {games.map((g) => {
            const look = gameLook(g.slug);
            const canPlay = taking && live && g.available && (g.launch || user?.zetheta_linked);
            const trackName = g.track_id != null ? tracks.find((t) => t.id === g.track_id)?.name : 'All tracks';
            const body = (
              <>
                {look.img && <img src={look.img} alt="" />}
                <div>
                  <small>{trackName}</small>
                  <b>{g.name}</b>
                  <p>{!g.available ? 'Coming soon' : busy === `${full.number}:${g.slug}` ? 'Opening…' : canPlay ? `Play now${g.launch ? '' : ' · ZeTheta sign-in'}` : g.skills || look.text}</p>
                  {me?.played[g.slug] && <p className="pp-played"><PpIcon name="check" /> Played{me.percent?.[g.slug] != null ? ` · your best ${pct(me.percent[g.slug])}` : ''}{canPlay ? ' · play again to improve' : ''}</p>}
                </div>
              </>
            );
            return canPlay ? (
              g.launch
                ? <button key={g.slug} type="button" className="pp-gc px-plain" style={{ '--c': look.c, textAlign: 'left' } as React.CSSProperties} onClick={() => play(full, g.slug)} disabled={Boolean(busy)}>{body}</button>
                : <Link key={g.slug} className="pp-gc" to={`/play/${g.slug}`} style={{ '--c': look.c } as React.CSSProperties}>{body}</Link>
            ) : <div key={g.slug} className="pp-gc" style={{ '--c': look.c } as React.CSSProperties}>{body}</div>;
          })}
        </div>
        {me && prog && (
          <p className="jx-msg ok pp-score">
            {Object.values(me.played).some(Boolean)
              ? <>Your score in this round: <b>{pct(me.score) || '-'}</b>{' '}({Object.values(me.played).filter(Boolean).length} of {Object.keys(me.played).length} games played).</>
              : 'You have not played any game in this round yet.'}
            {prog.members.length > 1 && <> Team: {prog.members.filter((m) => Object.values(m.played).some(Boolean)).length} of {prog.members.length} members have played.</>}
            {prog.results_published ? <> Team score: <b>{pct(prog.team_score) || '-'}</b>.</> : ' Only you see your score until the organisers publish the results.'}
          </p>
        )}
        <p className="jx-fine">
          {taking === false ? 'Your team is not taking part in this round.'
            : full.game_status === 'closed' ? 'This round has closed. Attempts made after the deadline do not count.'
              : !myTeam ? 'Join a team to play for this contest.'
                : live ? 'Every member of your team should play. Your best attempt at each game counts; team results appear once the organisers publish them.'
                  : opens ? `The games open ${dayShort(opens)}, ${time(opens)}.` : 'The games open when the organisers start this round.'}
          {tracks.length > 0 && myTeam && !track ? ' Pick your track to unlock your track game.' : ''}
          {full.results_published && <> <Link className="jx-a" to={`/hackathons/${hackathon.id}/leaderboard`}>Leaderboard</Link></>}
        </p>
      </>
    );
  };

  const submissionBody = (r: HackathonRound) => {
    const own = statementsOf(r);
    const due = roundDeadline(r);
    const sub = submissions.find((s) => own.some((ps) => ps.id === s.problem_statement_id));
    return (
      <>
        <p className="pp-p">
          {own.length
            ? `Pick one of ${own.length === 1 ? 'the problem statement' : `the ${own.length} problem statements`}, build it with your team and ${iLead ? 'submit' : 'your team leader submits'} before ${due ? `${dayShort(due)}, ${time(due)}` : 'the deadline'}.`
            : 'The problem statements unlock when this round opens.'}
        </p>
        {sub && <p className="jx-msg ok">Your team has submitted for <b>{own.find((ps) => ps.id === sub.problem_statement_id)?.title}</b>.{!isPast(due) && iLead ? ' You can update it until the deadline.' : ''}</p>}
        <div className="jx-acts">
          <button type="button" className="db-btn y sm" onClick={() => go('statements')}>{own.length ? 'View problem statements' : 'See what unlocks'} <PpIcon name="right" /></button>
          <button type="button" className="db-btn g sm" onClick={() => go('rules')}>What to submit</button>
        </div>
      </>
    );
  };

  const statementCard = (ps: ProblemStatement, i: number) => {
    const sub = submissions.find((s) => s.problem_statement_id === ps.id);
    const roundQuery = ps.round_number && ps.round_number > 1 ? `?round=${ps.round_number}` : '';
    const due = ps.round_number && ps.round_number > 1 ? rounds.find((r) => r.number === ps.round_number)?.submission_deadline || deadline : deadline;
    const tag = [track && ps.track_id === track.id ? track.name : null, ps.round_number ? `Round ${ps.round_number}` : null].filter(Boolean).join(' · ');
    return (
      <article key={ps.id} className={`jx-card pc-ps${sub ? ' done' : ''}`}>
        <div className="pc-psh">
          <span className="pc-psn">{String(i + 1).padStart(2, '0')}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            {tag && <small className="pc-tag">{tag}</small>}
            <h3>{ps.title}</h3>
          </div>
          {sub && <span className="jx-st ok"><i></i>Submitted</span>}
        </div>
        {ps.description ? <More text={ps.description} /> : <p className="pc-txt">See the attached brief.</p>}
        <div className="jx-acts">
          {myTeam && !isPast(due) && iLead && (
            <Link className={sub ? 'db-btn g sm' : 'db-btn y sm'} to={`/hackathons/${hackathon.id}/submit/${myTeam.id}/${ps.id}${roundQuery}`}>{sub ? 'Update submission' : 'Submit for this statement'}</Link>
          )}
          {myTeam && !isPast(due) && !iLead && !sub && <span className="jx-st" title="Only your team leader can submit for the team">Your team leader submits</span>}
          {ps.file_path && <a className="db-btn g sm" href={uploadUrl(ps.file_path)} target="_blank" rel="noreferrer"><PpIcon name="download" />Download brief</a>}
          {isPast(due) && !sub && <span className="jx-st">Submissions closed</span>}
        </div>
      </article>
    );
  };

  const faqs: [string, string][] = [
    ['How do I join a team?', `Open the team page and create a team, or join one with the team code a friend shares.${hackathon.max_team_members ? ` Teams have up to ${hackathon.max_team_members} members.` : ''}`],
    ['Who submits for the team?', 'Only the team leader submits. They can update the submission as often as they like until the deadline; nothing is accepted after it.'],
    ['What do we submit?', ideathon ? 'A presentation (PDF or PPTX) explaining your idea.' : 'A link to your GitHub repository and a presentation (PDF or PPTX). Check the problem statement for anything extra.'],
    ['How do the game rounds work?', "Every member plays every game in the round. Your best attempt at each game counts. Only you see your own score until the organisers publish the results."],
    ['Why do some games ask for a ZeTheta sign-in?', 'Those games run on ZeTheta. Connect your ZeTheta account once (the round shows a button) so your results count for your team.'],
    ['When do the problem statements unlock?', 'When their round opens, once every member of your team has uploaded a CV to their profile.'],
    ['How are we judged?', `ZeTheta WorkLens reads every submission and scores it against the rubric on the Rules & scoring tab. Judges then review the reports${hackathon.judging_at || track?.judging_at ? ' and the top teams present live' : ''}.`],
    ['What happens after the contest?', "Your team's project and its WorkLens score are added to each member's ZeTheta profile as a two-day sprint, next to their other work."],
  ];

  // Round 0: the track cards (overview card and the Round 0 stage share them).
  const trackPicker = (
    <>
      <p className="pp-p">{track ? `Your team is in ${track.name}.${canPick ? ' You can still change it.' : mine?.can_change ? ` ${leaderNote}` : ''}`
        : mine?.can_change && !canPick ? `Your team hasn't picked a track yet. ${leaderNote} Share this page with them.`
        : mine?.can_change === false ? `${mine.locked_reason ?? 'Track picking is closed'}. Ask the organisers to put your team in a track.`
          : "Your team competes in one track. It decides your track game, your problem statements and your AI interview, so pick it before Round 1. Your team leader picks; they can switch until someone plays the track game or your team submits."}</p>
      <div className="pp-tcs">
        {tracks.map((t, i) => (
          <article key={t.id} className={`pp-tc${t.id === track?.id ? ' mine' : ''}`} style={{ '--c': trackLook(i).c } as React.CSSProperties}>
            <span className="pp-ic"><PpIcon name={trackLook(i).icon} /></span>
            <div className="pp-tx"><b>{t.name}</b><small>{[t.label, `Track ${String(i + 1).padStart(2, '0')}`].filter(Boolean).join(' · ')}</small></div>
            {t.id === track?.id ? <span className="pp-dn">Yours</span>
              : canPick ? <button type="button" className="jx-b" disabled={busy === 'track'} onClick={() => pickTrack(t.id, t.name)}>{track ? 'Switch' : 'Pick'}</button> : <span></span>}
          </article>
        ))}
      </div>
    </>
  );

  // What a track's format means, for tracks the organisers haven't described.
  const formatOf = (label?: string | null) => {
    const l = (label || '').toLowerCase();
    if (l.includes('idea')) return { name: 'Ideathon', what: 'Develop, validate and pitch an idea for a real problem statement. No code needed: you submit your idea as a deck or document.' };
    return { name: 'Hackathon', what: 'Build a working software solution to a real problem statement and submit your code repository.' };
  };
  const tracksSection = tracks.length > 0 && (
    <section className="jx-card" id="all-tracks">
      <div className="jx-sh"><h3>Tracks</h3><span>{tracks.length} tracks · each team competes in one</span></div>
      <p className="pp-p">Your team's track decides your track game, the problem statements you work on and your AI interview. {myTeam ? (track ? `Your team is in ${track.name}.` : 'Your team leader picks it in Round 0.') : 'Make or join a team first, then your team leader picks the track.'}</p>
      <div className="pc-trk">
        {tracks.map((t, i) => {
          const f = formatOf(t.label);
          return (
            <article key={t.id} className={`pc-trk-c${t.id === track?.id ? ' mine' : ''}`} style={{ '--c': trackLook(i).c } as React.CSSProperties}>
              <header>
                <span className="pp-ic"><PpIcon name={trackLook(i).icon} /></span>
                <div><b>{t.name}</b><small>Track {String(i + 1).padStart(2, '0')} · {f.name}</small></div>
                {t.id === track?.id && <span className="pp-dn">Your track</span>}
              </header>
              <p>{t.description || f.what}</p>
              {(t.areas?.length ?? 0) > 0 && <ul className="pc-trk-a">{t.areas!.map((a) => <li key={a}>{a}</li>)}</ul>}
              {t.judging_at && <small className="pc-trk-j"><PpIcon name="calendar" />Finalists present {dayShort(t.judging_at)}, {time(t.judging_at)}</small>}
            </article>
          );
        })}
      </div>
    </section>
  );

  /* ---------- tabs ---------- */

  const overview = (
    <>
      {myTeam && <CollegeCard />}
      {myTeam && tracks.length > 0 && (!track || (changing && mine?.can_change)) && (
        <section className={`jx-card${noTrack ? ' pc-pick' : ''}`} id="tracks">
          <div className="jx-sh"><h3>{track ? 'Your track' : 'Round 0 · Choose your track'}</h3><span>{mine?.track_deadline ? `Until ${dayShort(mine.track_deadline)}, ${time(mine.track_deadline)}` : 'One per team'}</span></div>
          {trackPicker}
        </section>
      )}

      {shownRounds.length > 0 && (
        <section className="jx-card">
          <div className="jx-sh"><h3>Your progress</h3><span>{states.filter((x) => x.s.tone === 'done').length} of {states.filter((x) => x.s.tone !== 'off').length} rounds done</span></div>
          <ol className="pc-prog">
            {pickState && (
              <li className={`t-${pickState.tone}`} style={{ '--c': '#34e3b5' } as React.CSSProperties} onClick={() => go('rounds', 0)}>
                <span className="pc-dot">{pickState.tone === 'done' ? <PpIcon name="check" /> : 0}</span>
                <div><b>Round 0 · Choose your track</b><small>{track ? track.name : 'One track per team'}</small></div>
                <span className={`pc-chip t-${pickState.tone}`}>{pickState.label}</span>
                <button type="button" className="jx-a" onClick={(e) => { e.stopPropagation(); if (pickNow) openPicker(); else go('rounds', 0); }}>{pickNow ? 'Pick' : 'Open'}</button>
              </li>
            )}
            {states.map(({ r, s }) => {
              const look = ROUND_LOOK[r.kind ?? 'submission'];
              return (
                <li key={r.number} className={`t-${s.tone}`} style={{ '--c': look.c } as React.CSSProperties} onClick={() => go('rounds', r.number)}>
                  <span className="pc-dot">{s.tone === 'done' ? <PpIcon name="check" /> : r.number}</span>
                  <div><b>Round {r.number} · {look.kind}</b>{r.name && !/^round \d+$/i.test(r.name) && <small>{r.name}</small>}</div>
                  <span className={`pc-chip t-${s.tone}`}>{s.label}</span>
                  <button type="button" className="jx-a" onClick={(e) => { e.stopPropagation(); go('rounds', r.number); }}>Open</button>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {tracksSection}

      {hackathon.description && (
        <section className="jx-card">
          <div className="jx-sh"><h3>About the contest</h3></div>
          <More text={hackathon.description} lines={6} />
        </section>
      )}

      {myTeam && <EmployerSharingCard />}

      {steps.length > 0 && (
        <section className="jx-card">
          <div className="jx-sh"><h3>Important dates</h3><span>{range(hackathon.start_date, deadline || hackathon.end_date)}</span></div>
          <ol className="pp-tl">
            {steps.map((s) => (
              <li key={s.key} className={s === up ? 'now' : ''} style={{ '--c': s.c } as React.CSSProperties}>
                <span><PpIcon name={s.icon} /></span>
                <div><small>{s.whenLabel}</small><b>{s.round != null ? `Round ${s.round} · ` : ''}{s.title}</b><p>{s.text}</p></div>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );

  const roundsTab = (
    <ol className="pc-stages">
      {pickState && (
        <li id="round-0" className={`pc-stage t0${expanded === 0 ? ' open' : ''}${current === 0 ? ' now' : ''}`} style={{ '--c': '#34e3b5' } as React.CSSProperties}>
          <button type="button" className="pc-sh px-plain" aria-expanded={expanded === 0} onClick={() => setOpenRound(expanded === 0 ? -1 : 0)}>
            <span className="pc-num"><small>Round</small><b>0</b></span>
            <span className="pc-st">
              <small><PpIcon name="sparkle" />Track</small>
              <b>{track ? `Your track: ${track.name}` : 'Choose your track'}</b>
              <em>{mine?.track_deadline ? `Closes ${dayShort(mine.track_deadline)}, ${time(mine.track_deadline)}` : 'Before Round 1'}</em>
            </span>
            <span className={`pc-chip t-${pickState.tone}`}>{pickState.label}</span>
            <span className="pc-car"><PpIcon name="chevron" /></span>
          </button>
          {expanded === 0 && <div className="pc-sb">{trackPicker}</div>}
        </li>
      )}
      {shownRounds.length === 0 && <li className="jx-card"><p className="pp-p">The organisers haven't published the rounds yet.</p></li>}
      {states.map(({ r, s }) => {
        const look = ROUND_LOOK[r.kind ?? 'submission'];
        const opens = r.window_start || r.opens_at || (r.number === 1 ? hackathon.start_date : null);
        const ends = r.kind === 'game' ? r.window_end : r.kind === 'interview' ? null : roundDeadline(r);
        const open = expanded === r.number;
        return (
          <li key={r.number} id={`round-${r.number}`} className={`pc-stage${open ? ' open' : ''}${r.number === current ? ' now' : ''}`} style={{ '--c': look.c } as React.CSSProperties}>
            <button type="button" className="pc-sh px-plain" aria-expanded={open} onClick={() => setOpenRound(open ? -1 : r.number)}>
              <span className="pc-num"><small>Round</small><b>{r.number}</b></span>
              <span className="pc-st">
                <small><PpIcon name={look.icon} />{look.kind}</small>
                <b>{r.name && !/^round \d+$/i.test(r.name) ? r.name : look.kind}</b>
                <em>{[opens ? `Opens ${dayShort(opens)}, ${time(opens)}` : null, ends ? `Closes ${dayShort(ends)}, ${time(ends)}` : null].filter(Boolean).join(' · ') || 'Dates to be announced'}</em>
              </span>
              <span className={`pc-chip t-${s.tone}`}>{s.label}</span>
              <span className="pc-car"><PpIcon name="chevron" /></span>
            </button>
            {open && (
              <div className="pc-sb">
                {r.instructions && r.kind !== 'interview' && <More text={r.instructions} lines={3} />}
                {r.kind === 'game' ? gameBody(r)
                  : r.kind === 'interview' ? <div className="pp-int"><InterviewRoundCards hackathonId={hackathon.id} rounds={[r]} inRound={(x) => (myTeam ? teamInRound(x, myTeam) : null)} /></div>
                    : submissionBody(r)}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );

  const statementsTab = statements.length > 0 ? (
    <>
      <p className="pc-lead">
        {statements.length > 1 ? `${statements.length} problem statements${track ? ` for ${track.name}` : ''}. ` : ''}
        {hackathon.one_statement_per_team ? 'Pick one for your team; your first submission fixes the choice.' : 'Pick the one your team wants to build.'}
        {!iLead && myTeam ? ' Your team leader submits for the team.' : ''}
      </p>
      {statements.map(statementCard)}
    </>
  ) : (
    <section className="jx-card pp-lockc" id="statement">
      <span className="pp-ti" style={{ '--c': '#d59bff' } as React.CSSProperties}><PpIcon name="lock" /></span>
      <div>
        <h3>Problem statements are locked</h3>
        <p>{(() => {
          const ps = steps.find((s) => s.title === 'Problem statement');
          return `They unlock ${ps?.when ? `on ${dayShort(ps.when)}` : 'when their round opens'}${ps?.whenLabel.startsWith('After') ? ` ${ps.whenLabel.toLowerCase()}` : ''}, once every member of your team has uploaded a CV.`;
        })()}</p>
        {members.length > 0 && (
          <>
            <div className="pp-pr"><i style={{ width: `${Math.round((withCv.length / members.length) * 100)}%` }}></i></div>
            <small>{withCv.length} of {members.length} CVs uploaded{missingCv.length ? ` · ${missingCv.map((m) => (m.is_me ? 'you' : m.name.split(' ')[0])).join(', ')} still need${missingCv.length === 1 && !missingCv[0].is_me ? 's' : ''} to add ${missingCv.length === 1 ? (missingCv[0].is_me ? 'yours' : 'theirs') : 'theirs'}` : ''}</small>
          </>
        )}
      </div>
    </section>
  );

  const prizesTab = (
    <section className="jx-card">
      <div className="jx-sh"><h3>Prizes per team</h3>{hackathon.prize_pool && <span>Total {hackathon.prize_pool}</span>}</div>
      <div className="pc-pod">
        {prizes.map((p, i) => (
          <div key={i} className={`p${Math.min(i + 1, 4)}`}>
            <small>{['1st place', '2nd place', '3rd place'][i] ?? `${i + 1}th place`}</small>
            <b>{p}</b>
          </div>
        ))}
      </div>
      <p className="jx-fine">Stipends, plus interviews with hiring partners.</p>
    </section>
  );

  const rulesTab = (
    <>
      <section className="jx-card">
        <div className="jx-sh"><h3>What to submit</h3><span>{deadline ? `${isPast(deadline) ? 'Closed' : 'Deadline'} ${dayShort(deadline)}, ${partOfDay(deadline).toLowerCase()}` : 'No deadline set'}</span></div>
        <div className="pp-subs">
          {!ideathon && (
            <div className="pp-sb"><PpIcon name="github" /><div><b>GitHub repository</b>
              <small>{submissions.some((s) => s.type === 'tech') ? 'Submitted' : 'A public link to your repo'}</small></div></div>
          )}
          <div className="pp-sb"><PpIcon name="file" /><div><b>Presentation</b>
            <small>{submissions.some((s) => s.ppt_url || s.type === 'non_tech') ? 'Submitted' : 'PDF or PPTX'}</small></div></div>
        </div>
        <p className="jx-fine">Only the team leader submits. No submissions are accepted after the deadline.</p>
      </section>
      {hackathon.submission_guidelines && (
        <section className="jx-card">
          <div className="jx-sh"><h3>Rules</h3></div>
          <More text={hackathon.submission_guidelines} lines={8} />
        </section>
      )}
      <section className="jx-card" id="scoring">
        <div className="jx-sh"><h3>How you're scored</h3><span>ZeTheta WorkLens + judges</span></div>
        <p className="pp-p">WorkLens reads every submission and writes a structured report for the judges.{track?.judging_at || hackathon.judging_at ? ` The top teams in each track then pitch live on ${dayShort(track?.judging_at || hackathon.judging_at)}.` : ''}</p>
        <ul className="pp-rub">
          {Object.entries(rubric).map(([k, v]) => <li key={k}><b>{k}</b><span>{v} points</span></li>)}
        </ul>
        <p className="jx-fine"><Link className="jx-a" to="/rubrics">Full rubric details</Link></p>
      </section>
    </>
  );

  const faqTab = (
    <section className="jx-card">
      <div className="jx-sh"><h3>Frequently asked questions</h3></div>
      <div className="pc-faq">
        {faqs.map(([q, a]) => (
          <details key={q}><summary>{q}<PpIcon name="chevron" /></summary><p>{a}</p></details>
        ))}
      </div>
      <p className="jx-fine">Still stuck? <Link className="jx-a" to="/support">Ask support</Link> or write to <a className="jx-a" href="mailto:contactus@zetheta.com">contactus@zetheta.com</a>.</p>
    </section>
  );

  const statusCard = (where: string) => (
    <section className={`jx-card pc-status ${where}`}>
      {myTeam
        ? <p className="pc-reg"><PpIcon name="check" />Registered</p>
        : <p className="pc-reg no">Not registered yet</p>}
      {myTeam && <p className="pc-team">Team <b>{myTeam.name.replace(/^team\s+/i, '')}</b>{contest?.track ? ` · ${trackLine(contest)}` : ''}</p>}
      {next && (
        <div className="pc-next">
          <small>{liveRound || noTrack ? 'Now' : 'Up next'}</small>
          <b>{next.title}</b>
          <span>{next.when}</span>
          {next.countdown && <CountdownBoxes iso={next.countdown} small label={`${next.title}: ${next.when}`} />}
        </div>
      )}
      <div className="pc-cta">{primary}</div>
      {calendarAt && <a className="jx-a pc-cal" href={calendarLink(`${next?.title ? `${next.title} · ` : ''}${track?.name ?? hackathon.name} · Zeckathon`, calendarAt, `${window.location.origin}${path}`)} target="_blank" rel="noreferrer"><PpIcon name="calendar" />Add to calendar</a>}
      {deadline && <p className="jx-fine">Submissions {isPast(deadline) ? 'closed' : 'close'} {dayShort(deadline)}, {time(deadline)}</p>}
    </section>
  );

  // The "choose your track" email link (#tracks) for someone not registered yet: picking a
  // track is part of registering, so take them to the registration form.
  if (!myTeam && window.location.hash === '#tracks' && hackathon.tracks?.length) {
    return <Navigate to={`/hackathons/${hackathon.id}/teams#register`} replace />;
  }

  return (
    <PortalMain className="pp" kicker="" title="">
      <p className="pp-crumb"><Link to="/hackathons">Hackathons</Link> / {host}</p>
      {error && <p className="jx-msg bad" role="alert">{error}</p>}

      <header className="pc-hero">
        <div className="pc-cover" style={banner ? { backgroundImage: `url("${banner}")` } : undefined} />
        <div className="pc-head">
          <span className="pc-logo">{logo ? <img src={logo} alt="" /> : initialsOf(hackathon.partner_name || hackathon.name)}</span>
          <div className="pc-ttl">
            <div className="pp-tags">
              <span className={`pc-live s-${status.toLowerCase()}`}><i></i>{status}</span>
              {track && <span>{track.label ? `${track.label} track` : 'Track'} {String(trackIndex + 1).padStart(2, '0')}</span>}
              {track && canPick && !changing && <a className="jx-a" href="#tracks" onClick={() => setChanging(true)} style={{ fontSize: 12.5, alignSelf: 'center' }}>Change track</a>}
            </div>
            <h1 className="pp-h1">{track?.name ?? hackathon.name}</h1>
            <p className="pc-by">{track ? host : hackathon.partner_name ? `by ${hackathon.partner_name}` : 'on Zeckathon'}</p>
            {hackathon.headline && <p className="pc-headline"><PpIcon name="sparkle" /><span>{hackathon.headline}</span></p>}
            {noTrack && <p className="pc-by"><a className="jx-a" href="#tracks" onClick={openPicker}>{pickNow ? `No track yet · choose one of the ${tracks.length} tracks to begin` : 'No track yet · ask the organisers to place your team'}</a></p>}
          </div>
        </div>
        <ul className="pc-facts">
          <li><PpIcon name="calendar" /><div><small>Dates</small><b>{range(hackathon.start_date, hackathon.end_date) || 'To be announced'}</b></div></li>
          <li><PpIcon name="globe" /><div><small>Mode</small><b>Online</b></div></li>
          <li><PpIcon name="users" /><div><small>Team size</small><b>{hackathon.max_team_members ? `Up to ${hackathon.max_team_members}` : 'Any'}</b></div></li>
          {tracks.length > 0 && <li><PpIcon name="sparkle" /><div><small>Tracks</small><b>{track ? track.name : `${tracks.length} to choose from`}</b></div></li>}
          <li><PpIcon name="bars" /><div><small>Rounds</small><b>{shownRounds.length || '-'}</b></div></li>
          {prizes[0] && <li><PpIcon name="sparkle" /><div><small>Top prize</small><b>{prizes[0]}</b></div></li>}
        </ul>
      </header>

      {(!myTeam || noTrack) && (
        <section className={`pc-cta${!myTeam ? ' team' : ' track'}`} aria-label={!myTeam ? 'Get started' : 'Choose your track'}>
          <div className="pc-cta-main">
            <small className="pc-cta-k">{!myTeam ? 'Step 1 of 3 · Start here' : `Step 2 of 3 · Round 0${mine?.track_deadline ? ` · closes ${dayShort(mine.track_deadline)}, ${time(mine.track_deadline)}` : ''}`}</small>
            <h2>{!myTeam ? (tracks.length ? 'Team up, pick your track, compete' : 'Team up to compete') : `Pick your track, ${myTeam.name}`}</h2>
            <p>{!myTeam
              ? `You can't play or submit without a team. Create one and invite friends with your team code, or join a friend's team${hackathon.max_team_members ? ` (up to ${hackathon.max_team_members} people)` : ''}.${tracks.length ? ` Then your team picks one of ${tracks.length} tracks.` : ''}`
              : pickNow ? (canPick ? 'Your track decides your track game, your problem statements and your AI interview. Pick it before Round 1.' : leaderNote)
                : `${mine?.locked_reason ?? 'Track picking is closed'}. Ask the organisers to place your team.`}</p>
            {tracks.length > 0 && (
              <ol className="pc-cta-steps">
                <li className={myTeam ? 'done' : 'on'}><i>{myTeam ? <PpIcon name="check" /> : 1}</i>Make or join a team</li>
                <li className={myTeam ? 'on' : ''}><i>2</i>Pick a track</li>
                <li><i>3</i>Play the games and build</li>
              </ol>
            )}
            <div className="pc-cta-acts">
              {!myTeam ? (
                <>
                  <Link className="db-btn y" to={`/hackathons/${hackathon.id}/teams#register`}>Create a team <PpIcon name="right" /></Link>
                  <Link className="db-btn g" to={`/hackathons/${hackathon.id}/teams#register`}>Join with a team code</Link>
                </>
              ) : pickNow ? (
                <a className="db-btn y" href="#tracks" onClick={openPicker}>{canPick || !mine ? 'Choose your track' : 'See the tracks'} <PpIcon name="right" /></a>
              ) : <Link className="db-btn y" to="/support">Ask the organisers <PpIcon name="right" /></Link>}
            </div>
          </div>
          {tracks.length > 0 && (
            <div className="pc-cta-tracks">
              <small>{tracks.length} tracks · your team competes in one</small>

              <ul>
                {tracks.map((t, i) => (
                  <li key={t.id} style={{ '--c': trackLook(i).c } as React.CSSProperties}>
                    <span className="pp-ic"><PpIcon name={trackLook(i).icon} /></span>
                    <div><b>{t.name}</b><small>{[formatOf(t.label).name, ...(t.areas ?? []).slice(0, 1)].join(' · ')}</small></div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <nav className="pc-tabs" id="pc-tabs" aria-label="Contest sections">
        {tabs.map((t) => (
          <button key={t.id} type="button" className={`px-plain${tab === t.id ? ' on' : ''}`} aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)}>
            {t.label}{t.count ? <em>{t.count}</em> : null}
          </button>
        ))}
      </nav>

      <div className="pp-cg pc-grid">
        <div>
          {statusCard('pc-mob')}
          {tab === 'overview' && overview}
          {tab === 'rounds' && roundsTab}
          {tab === 'statements' && statementsTab}
          {tab === 'prizes' && prizesTab}
          {tab === 'rules' && rulesTab}
          {tab === 'faq' && faqTab}
        </div>

        <aside>
          {statusCard('pc-side')}
          {contest ? <TeamCard contest={contest} compact /> : (
            <section className="jx-card">
              <div className="jx-sh"><h3>Your team</h3></div>
              <p className="pp-p">{myTeam ? `You're in ${myTeam.name}.` : 'Create a team or join one with a team code from a friend.'}</p>
              <div className="jx-acts"><Link className="db-btn y sm" to={`/hackathons/${hackathon.id}/teams`}>{myTeam ? 'Team page' : 'Join or create a team'}</Link></div>
            </section>
          )}
          {myTeam && <p className="jx-fine" style={{ margin: '-6px 0 16px' }}><Link className="jx-a" to={`/hackathons/${hackathon.id}/teams`}>Manage your team</Link></p>}
          <section className="jx-card pc-help">
            <b>Need help?</b>
            <span><button type="button" className="jx-a" onClick={() => go('faq')}>FAQs</button> · <Link className="jx-a" to="/support">Support</Link> · <a className="jx-a" href="mailto:contactus@zetheta.com">Email us</a></span>
          </section>
        </aside>
      </div>
      {pickOpen && pickNow && createPortal(
        <div className="pc-modal pp" role="dialog" aria-modal="true" aria-labelledby="pc-pick-title" onClick={() => setPickOpen(false)}>
          <div className="pc-modal-box" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="pc-modal-x" aria-label="Close" onClick={() => setPickOpen(false)}>×</button>
            <small className="pc-modal-k">Round 0{mine?.track_deadline ? ` · until ${dayShort(mine.track_deadline)}, ${time(mine.track_deadline)}` : ' · before Round 1'}</small>
            <h2 id="pc-pick-title">{canPick ? "Choose your team's track" : 'Your team needs a track'}</h2>
            <p className="pp-p">Team <b>{myTeam?.name}</b> competes in one track. It decides your track game, your problem statements and your AI interview.{canPick ? ' You can switch until someone plays the track game or your team submits.' : <> <b>{leaderNote}</b> Share this link with them.</>}</p>
            <div className="pp-tcs pc-modal-tcs" role="radiogroup" aria-label="Tracks">
              {tracks.map((t, i) => (
                <button type="button" role="radio" aria-checked={pickSel === t.id} key={t.id}
                  className={`pp-tc${pickSel === t.id ? ' mine' : ''}`} style={{ '--c': trackLook(i).c } as React.CSSProperties}
                  disabled={!canPick} onClick={() => setPickSel(t.id)}>
                  <span className="pp-ic"><PpIcon name={trackLook(i).icon} /></span>
                  <span className="pp-tx"><b>{t.name}</b><small>{[t.label, `Track ${String(i + 1).padStart(2, '0')}`].filter(Boolean).join(' · ')}</small></span>
                  {pickSel === t.id && <span className="pp-dn"><PpIcon name="check" /></span>}
                </button>
              ))}
            </div>
            {error && <p className="jx-msg bad" role="alert">{error}</p>}
            <div className="pc-modal-acts">
              <button type="button" className="db-btn g sm" onClick={() => setPickOpen(false)}>{canPick ? 'Later' : 'Got it'}</button>
              {canPick && <button type="button" className="db-btn y" disabled={pickSel == null || busy === 'track'}
                onClick={() => pickSel != null && pickTrack(pickSel, tracks.find((t) => t.id === pickSel)?.name ?? '', true)}>
                {busy === 'track' ? 'Saving…' : pickSel != null ? `Confirm ${tracks.find((t) => t.id === pickSel)?.name}` : 'Pick a track'}
              </button>}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </PortalMain>
  );
}
