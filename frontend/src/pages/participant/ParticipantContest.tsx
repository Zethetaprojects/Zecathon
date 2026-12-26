import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { authApi } from '../../api/auth';
import { gamesApi } from '../../api/games';
import { MyContest, participantsApi } from '../../api/participants';
import { roundsApi } from '../../api/rounds';
import { tracksApi } from '../../api/tracks';
import PortalMain from '../../components/PortalMain';
import { InterviewRoundCards } from '../../components/InterviewRounds';
import { useAuth } from '../../hooks/useAuth';
import { useConfirm } from '../../hooks/useConfirm';
import { GameProgress, Hackathon, HackathonRound, MyTrack, Submission, Team } from '../../types';
import { formatError } from '../../utils/formatError';
import { hackathonPath, isPast } from '../../utils/hackathon';
import { calendarLink, range, time } from '../../utils/judgeDates';
import { DEFAULT_NON_TECH_RUBRIC, DEFAULT_TECH_RUBRIC } from '../../utils/rubric';
import { teamInRound } from '../../utils/tracks';
import PpIcon from './PpIcon';
import EmployerSharingCard from './EmployerSharingCard';
import { TeamCard, trackLine } from './ParticipantDashboard';
import { CountdownBoxes, contestSteps, dayShort, gameLook, nextStep, partOfDay, trackLook } from './common';

function resolveFile(path: string) {
  return /^https?:\/\//.test(path) ? path : path.startsWith('/') ? path : `/${path}`;
}

/** The contest page for a signed-in participant (participants' portal design). Organisers and visitors get the full page. */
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

  useEffect(() => {
    participantsApi.contests().then((r) => setContest(r.data.find((c) => c.hackathon.id === hackathon.id) ?? null)).catch(() => {});
    if (myTeam && hackathon.tracks?.length) tracksApi.mine(hackathon.id).then((r) => setMine(r.data)).catch(() => {});
  }, [hackathon.id, myTeam?.id, myTeam?.track_id]);

  // Games send players back to #round-<n>.
  useEffect(() => {
    if (window.location.hash.length > 1) window.setTimeout(() => document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'start' }), 300);
  }, []);

  const tracks = useMemo(() => [...(hackathon.tracks ?? [])].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id), [hackathon.tracks]);
  const track = tracks.find((t) => t.id === myTeam?.track_id) ?? null;
  const trackIndex = track ? tracks.indexOf(track) : -1;
  const steps = useMemo(() => contestSteps(hackathon, rounds, track?.judging_at), [hackathon, rounds, track?.judging_at]);
  const up = nextStep(steps);
  const ideathon = (track?.label || '').toLowerCase().includes('idea');
  const path = hackathonPath(hackathon);
  const host = hackathon.partner_name ? `${hackathon.name} by ${hackathon.partner_name}` : hackathon.name;
  const gameRounds = rounds.filter((r) => r.kind === 'game' && (r.number === 1 || r.published));
  const gameRoundKey = gameRounds.map((r) => r.number).join(',');
  useEffect(() => {
    if (!myTeam) return;
    gameRounds.forEach((r) => {
      roundsApi.myGameProgress(hackathon.id, r.number).then((res) => setProgress((x) => ({ ...x, [r.number]: res.data }))).catch(() => {});
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hackathon.id, myTeam?.id, myTeam?.track_id, gameRoundKey]);
  const liveGame = gameRounds.find((r) => r.game_status === 'live');
  const statements = hackathon.problem_statements ?? [];
  const members = contest?.team.members ?? [];
  const withCv = members.filter((m) => m.has_cv);
  const missingCv = members.filter((m) => !m.has_cv);
  const deadline = hackathon.submission_deadline;
  // Only the team leader submits for the team.
  const iLead = !myTeam?.members?.length || myTeam.members.some((m) => m.user_id === user?.id && m.role === 'leader');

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
  const pickTrack = async (id: number, name: string) => {
    if (!myTeam) return;
    const ok = await confirm({
      title: `Pick ${name}?`,
      message: "Your whole team plays this track's game and works on its problem statements. You can change it until someone in your team plays the track game or you submit, or until the picking deadline.",
      confirmLabel: 'Pick this track',
    });
    if (!ok) return;
    setBusy('track');
    setError('');
    try {
      await tracksApi.setTeamTrack(myTeam.id, id);
      onChanged();
    } catch (err) {
      setError(formatError(err, 'Could not pick the track'));
    } finally {
      setBusy('');
    }
  };

  // The one main action for where the team is now.
  const primary = !myTeam ? <Link className="db-btn y" to={`/hackathons/${hackathon.id}/teams`}>Join or create a team <PpIcon name="right" /></Link>
    : tracks.length && !track && mine?.can_change ? <a className="db-btn y" href="#tracks">Pick your track <PpIcon name="right" /></a>
      : liveGame && teamInRound(liveGame, myTeam) !== false ? <a className="db-btn y" href={`#round-${liveGame.number}`}>Play Round {liveGame.number} games <PpIcon name="right" /></a>
        : statements.length && !isPast(deadline) ? <a className="db-btn y" href="#statement">Open problem statement <PpIcon name="right" /></a>
          : up?.when ? <span className="db-btn y pp-dis"><PpIcon name="lock" />{up.round ? `Round ${up.round}` : up.title} opens {dayShort(up.when)}</span>
            : <Link className="db-btn y" to={`/hackathons/${hackathon.id}/teams`}>Your team <PpIcon name="right" /></Link>;
  const calendarAt = up?.when || hackathon.start_date;

  const rubric = hackathon.rubric?.[ideathon ? 'non_tech' : 'tech'] ?? (ideathon ? DEFAULT_NON_TECH_RUBRIC : DEFAULT_TECH_RUBRIC);

  return (
    <PortalMain className="pp" kicker="" title="">
      <p className="pp-crumb"><Link to="/hackathons">Hackathons</Link> / {host}</p>
      {error && <p className="jx-msg bad" role="alert">{error}</p>}
      <section className="jx-card pp-hero pp-ch">
        <div className="pp-hl">
          <div className="pp-tags">
            {myTeam ? <span className="pp-reg"><PpIcon name="check" />Registered · Team {myTeam.name.replace(/^team\s+/i, '')}</span> : <span>Not registered yet</span>}
            {contest?.track ? <span>{trackLine(contest)}</span> : track && <span>{track.label ? `${track.label} track` : 'Track'} {String(trackIndex + 1).padStart(2, '0')}</span>}
            {track && mine?.can_change && !changing && <a className="jx-a" href="#tracks" onClick={() => setChanging(true)} style={{ fontSize: 12.5, alignSelf: 'center' }}>Change track</a>}
          </div>
          <h1 className="pp-h1">{track?.name ?? hackathon.name}</h1>
          <p className="jx-m">
            {[track ? host : hackathon.partner_name, range(hackathon.start_date, hackathon.end_date), 'Online',
              hackathon.max_team_members ? `Teams of up to ${hackathon.max_team_members}` : '',
              track ? (ideathon ? 'Submit a PDF/PPTX' : 'Submit a GitHub repo + PDF/PPTX') : ''].filter(Boolean).join(' · ')}
          </p>
          <div className="jx-acts">
            {primary}
            {calendarAt && <a className="db-btn g" href={calendarLink(`${track?.name ?? hackathon.name} · Zeckathon`, calendarAt, `${window.location.origin}${path}`)} target="_blank" rel="noreferrer">Add to calendar</a>}
          </div>
        </div>
        {up?.when && (
          <div className="pp-hr"><small>Opens in</small><CountdownBoxes iso={up.when} label={`${up.title} opens ${dayShort(up.when)}`} /></div>
        )}
      </section>

      <div className="pp-cg">
        <div>
          {myTeam && <EmployerSharingCard />}
          {steps.length > 0 && (
            <section className="jx-card">
              <div className="jx-sh"><h3>How it works</h3><span>{[range(hackathon.start_date, deadline || hackathon.end_date), `${rounds.length} round${rounds.length === 1 ? '' : 's'}`].filter(Boolean).join(', ')}</span></div>
              <ol className="pp-tl">
                {steps.map((s) => (
                  <li key={s.key} className={s === up ? 'now' : ''} style={{ '--c': s.c } as React.CSSProperties}>
                    <span><PpIcon name={s.icon} /></span>
                    <div><small>{s.whenLabel}</small><b>{s.title}</b><p>{s.text}</p></div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {myTeam && tracks.length > 0 && (!track || (changing && mine?.can_change)) && (
            <section className="jx-card" id="tracks">
              <div className="jx-sh"><h3>{track ? 'Your track' : 'Pick your track'}</h3><span>{mine?.track_deadline ? `Until ${dayShort(mine.track_deadline)}, ${time(mine.track_deadline)}` : 'One per team'}</span></div>
              <p className="pp-p">{track ? `Your team is in ${track.name}. You can still change it.` : mine?.can_change === false ? `${mine.locked_reason ?? 'Track picking is closed'}. Ask the organisers to put your team in a track.` : "Pick one to unlock your track game and your track's problem statements."}</p>
              <div className="pp-tcs">
                {tracks.map((t, i) => (
                  <article key={t.id} className={`pp-tc${t.id === track?.id ? ' mine' : ''}`} style={{ '--c': trackLook(i).c } as React.CSSProperties}>
                    <span className="pp-ic"><PpIcon name={trackLook(i).icon} /></span>
                    <div className="pp-tx"><b>{t.name}</b><small>{[t.label, `Track ${String(i + 1).padStart(2, '0')}`].filter(Boolean).join(' · ')}</small></div>
                    {t.id === track?.id ? <span className="pp-dn">Yours</span>
                      : mine?.can_change ? <button type="button" className="jx-b" disabled={busy === 'track'} onClick={() => pickTrack(t.id, t.name)}>{track ? 'Switch' : 'Pick'}</button> : <span></span>}
                  </article>
                ))}
              </div>
            </section>
          )}

          {gameRounds.map((full) => {
            const taking = myTeam ? teamInRound(full, myTeam) : null;
            const live = full.game_status === 'live';
            const games = (full.games ?? []).filter((g) => g.track_id == null || !track || g.track_id === track.id);
            const needsZt = games.some((g) => !g.launch) && !user?.zetheta_linked && taking && full.game_status !== 'closed';
            const opens = full.window_start || full.opens_at || (full.number === 1 ? hackathon.start_date : null);
            const prog = progress[full.number];
            const me = prog?.members.find((m) => m.you);
            const pct = (v: number | null | undefined) => (v == null ? '' : `${Math.round(v * 10) / 10}%`);
            return (
              <section key={full.number} className="jx-card" id={`round-${full.number}`}>
                <div className="jx-sh"><h3>Round {full.number} · Games</h3>
                  <span>{full.game_status === 'closed' ? 'Closed' : live ? `Play all ${games.length} before ${full.window_end ? `${dayShort(full.window_end)}, ${time(full.window_end)}` : 'the round closes'}` : opens ? `Play all ${games.length === 3 ? 'three' : games.length} on ${dayShort(opens)}` : 'Opens soon'}</span>
                </div>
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
              </section>
            );
          })}

          {rounds.some((r) => r.kind === 'interview' && r.published) && (
            <div className="pp-int">
              <InterviewRoundCards hackathonId={hackathon.id} rounds={rounds} inRound={(r) => (myTeam ? teamInRound(r, myTeam) : null)} />
            </div>
          )}

          {statements.length > 0 ? (
            <section className="jx-card" id="statement">
              <div className="jx-sh"><h3>Problem statement{statements.length > 1 ? 's' : ''}</h3><span>{statements.length > 1 ? `${statements.length} to choose from` : track?.name}</span></div>
              <ul className="jx-list">
                {statements.map((ps) => {
                  const sub = submissions.find((s) => s.problem_statement_id === ps.id);
                  const roundQuery = ps.round_number && ps.round_number > 1 ? `?round=${ps.round_number}` : '';
                  return (
                    <li key={ps.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 16px' }}>
                      <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                        <b>{ps.title}</b>
                        {ps.description && <small style={{ whiteSpace: 'pre-line' }}>{ps.description}</small>}
                      </div>
                      {ps.file_path && <a className="jx-b" href={resolveFile(ps.file_path)} target="_blank" rel="noreferrer"><PpIcon name="download" />Download</a>}
                      {myTeam && !isPast(deadline) && !iLead && !sub && <span className="jx-st" title="Only your team leader can submit for the team">Your team leader submits</span>}
                      {myTeam && !isPast(deadline) && iLead && (
                        <Link className={sub ? 'jx-b' : 'db-btn y sm'} to={`/hackathons/${hackathon.id}/submit/${myTeam.id}/${ps.id}${roundQuery}`}>{sub ? 'Update submission' : 'Submit'}</Link>
                      )}
                      {sub && <span className="jx-st ok"><i></i>Submitted</span>}
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : (
            <section className="jx-card pp-lockc" id="statement">
              <span className="pp-ti" style={{ '--c': '#d59bff' } as React.CSSProperties}><PpIcon name="lock" /></span>
              <div>
                <h3>Problem statement</h3>
                <p>{(() => {
                  const ps = steps.find((s) => s.title === 'Problem statement');
                  return `Unlocks ${ps?.when ? `on ${dayShort(ps.when)}` : 'when its round opens'}${ps?.whenLabel.startsWith('After') ? ` ${ps.whenLabel.toLowerCase()}` : ''}, once every member of your team has uploaded a CV.`;
                })()}</p>
                {members.length > 0 && (
                  <>
                    <div className="pp-pr"><i style={{ width: `${Math.round((withCv.length / members.length) * 100)}%` }}></i></div>
                    <small>{withCv.length} of {members.length} CVs uploaded{missingCv.length ? ` · ${missingCv.map((m) => (m.is_me ? 'you' : m.name.split(' ')[0])).join(', ')} still need${missingCv.length === 1 && !missingCv[0].is_me ? 's' : ''} to add ${missingCv.length === 1 ? (missingCv[0].is_me ? 'yours' : 'theirs') : 'theirs'}` : ''}</small>
                  </>
                )}
              </div>
            </section>
          )}

          <section className="jx-card">
            <div className="jx-sh"><h3>Your submission</h3><span>{deadline ? `${isPast(deadline) ? 'Closed' : 'Deadline'} ${dayShort(deadline)}, ${partOfDay(deadline).toLowerCase()}` : 'No deadline set'}</span></div>
            <div className="pp-subs">
              {!ideathon && (
                <div className="pp-sb"><PpIcon name="github" /><div><b>GitHub repository</b>
                  <small>{submissions.some((s) => s.type === 'tech') ? 'Submitted' : 'A public link to your repo'}</small></div></div>
              )}
              <div className="pp-sb"><PpIcon name="file" /><div><b>Presentation</b>
                <small>{submissions.some((s) => s.ppt_url || s.type === 'non_tech') ? 'Submitted' : 'PDF or PPTX · opens during the build'}</small></div></div>
            </div>
            {hackathon.submission_guidelines && <p className="pp-p" style={{ whiteSpace: 'pre-line', marginTop: 14 }}>{hackathon.submission_guidelines}</p>}
            <p className="jx-fine">No submissions are accepted after the deadline.</p>
          </section>

          <section className="jx-card" id="scoring">
            <div className="jx-sh"><h3>How you're scored</h3><span>ZeTheta WorkLens + judges</span></div>
            <p className="pp-p">WorkLens reads every submission and writes a structured report for the judges.{track?.judging_at || hackathon.judging_at ? ` The top teams in each track then pitch live on ${dayShort(track?.judging_at || hackathon.judging_at)}.` : ''}</p>
            <ul className="pp-rub">
              {Object.entries(rubric).map(([k, v]) => <li key={k}><b>{k}</b><span>{v} points</span></li>)}
            </ul>
          </section>
        </div>

        <aside>
          {(hackathon.prizes?.length ?? 0) > 0 && (
            <section className="jx-card pp-prz">
              <div className="jx-sh"><h3>Prizes per team</h3></div>
              <ul>{hackathon.prizes!.map((p, i) => <li key={i} className={`p${Math.min(i + 1, 3)}`}><span>{['1st', '2nd', '3rd'][i] ?? `${i + 1}th`}</span><b>{p}</b></li>)}</ul>
              <p className="jx-fine">Stipends, plus interviews with hiring partners.</p>
            </section>
          )}
          {contest ? <TeamCard contest={contest} compact /> : (
            <section className="jx-card">
              <div className="jx-sh"><h3>Your team</h3></div>
              <p className="pp-p">{myTeam ? `You're in ${myTeam.name}.` : 'Create a team or join one with a team code from a friend.'}</p>
              <div className="jx-acts"><Link className="db-btn y sm" to={`/hackathons/${hackathon.id}/teams`}>{myTeam ? 'Team page' : 'Join or create a team'}</Link></div>
            </section>
          )}
          {myTeam && <p className="jx-fine" style={{ margin: '-6px 0 16px' }}><Link className="jx-a" to={`/hackathons/${hackathon.id}/teams`}>Manage your team</Link></p>}
          <section className="jx-card">
            <div className="jx-sh"><h3>Questions?</h3></div>
            <ul className="jx-list pp-faq">
              <li><Link className="jx-a" to="/rubrics">Full rules and rubric</Link></li>
              <li><Link className="jx-a" to="/docs">FAQs</Link></li>
              <li><a className="jx-a" href="mailto:contactus@zetheta.com">contactus@zetheta.com</a></li>
            </ul>
          </section>
        </aside>
      </div>
    </PortalMain>
  );
}
