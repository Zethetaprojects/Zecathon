import { HackathonRound, Team } from '../types';

/** Whether a team takes part in a round: the round's tracks, then round 1 / "everyone" rounds
 * for every team and other later rounds for the shortlist (publishing is checked separately). */
export function teamInRound(round: HackathonRound | null | undefined, team: Pick<Team, 'id' | 'track_id'> | null | undefined): boolean {
  if (!round || !team) return false;
  if (round.track_ids && !(team.track_id != null && round.track_ids.includes(team.track_id))) return false;
  return round.number === 1 || round.open_to === 'everyone' || Boolean(round.shortlisted_team_ids?.includes(team.id));
}
