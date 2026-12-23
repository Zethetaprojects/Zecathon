import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { judgesApi } from '../api/judges';
import { useAuth } from '../hooks/useAuth';
import LoadingScreen from './LoadingScreen';

// Remembered per user once setup is finished, so moving between pages doesn't ask the server again.
let doneFor: number | null = null;
export const markJudgeSetupDone = () => {
  doneFor = -1;
};

/** Judges must finish the setup (profile + pledge) before they can use any page of their panel. */
export default function JudgeGate({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  if (doneFor === -1 && uid != null) doneFor = uid;
  const [state, setState] = useState<'wait' | 'setup' | 'ok'>(doneFor != null && doneFor === uid ? 'ok' : 'wait');

  useEffect(() => {
    if (state !== 'wait' || uid == null) return;
    judgesApi
      .me()
      .then((r) => {
        if (r.data.setup_done_at) {
          doneFor = uid;
          setState('ok');
        } else setState('setup');
      })
      .catch(() => setState('ok'));
  }, [state, uid]);

  if (state === 'wait') return <LoadingScreen message="Loading the judges' panel…" />;
  if (state === 'setup') return <Navigate to="/judge/setup" replace />;
  return <>{children}</>;
}
