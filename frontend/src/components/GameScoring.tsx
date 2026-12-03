import { GameScoring } from '../types';

/** One sentence: how this game's result becomes a percent on Zeckathon. */
export function scoringSentence(scoring?: GameScoring) {
  if (scoring?.method === 'facets' && scoring.facets.length) {
    const names = scoring.facets.map((f) => f.label.toLowerCase());
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    return scoring.facets.length === 1
      ? `Your score is your ${list} score, from 0 to 100%.`
      : `The game rates your ${list}, each from 0 to 100%. Your score is their average.`;
  }
  return "Your score is the game's score as a percentage of its maximum.";
}

/** How a game is scored: the organisers' note, then how Zeckathon turns the result into a percent. */
export default function GameScoringInfo({ name, scoring, compact = false }: { name: string; scoring?: GameScoring; compact?: boolean }) {
  return (
    <div className={compact ? 'text-xs text-slate-400' : 'text-sm text-slate-300'}>
      <p className="font-semibold text-slate-200">{name}</p>
      {scoring?.note && <p className="whitespace-pre-line mt-0.5">{scoring.note}</p>}
      <p className="mt-0.5">{scoringSentence(scoring)}</p>
    </div>
  );
}
