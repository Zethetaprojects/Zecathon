import { useState } from 'react';
import { cvApi } from '../api/cv';
import { formatError } from '../utils/formatError';

/** "CV" link for organisers and judges; shows nothing when the person has no CV. */
export default function CvButton({ userId, hasCv, name, className = '' }: { userId: number; hasCv?: boolean; name?: string; className?: string }) {
  const [error, setError] = useState('');
  if (!hasCv) return null;
  return (
    <button
      type="button"
      onClick={() => cvApi.open(userId, `${name ?? 'cv'} CV`).catch((err) => setError(formatError(err, 'Could not open the CV')))}
      title={error || `Open ${name ? `${name}'s` : 'the'} CV`}
      className={`text-[11px] px-1.5 py-0.5 rounded border ${error ? 'border-neon-pink/40 text-neon-pink' : 'border-neon-cyan/40 text-neon-cyan hover:bg-neon-cyan/10'} ${className}`}
    >
      CV
    </button>
  );
}
