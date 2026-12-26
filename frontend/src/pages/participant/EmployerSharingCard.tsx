import { useEffect, useState } from 'react';
import { authApi } from '../../api/auth';
import { formatError } from '../../utils/formatError';

type State = Awaited<ReturnType<typeof authApi.employerSharing>>['data'];

/**
 * Asks once whether employers on ZeTheta may see the participant and their hackathon reports
 * (ZeTheta's own consent wording). Until answered it is a card; afterwards one line with Change.
 */
export default function EmployerSharingCard() {
  const [state, setState] = useState<State | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    authApi.employerSharing().then((r) => setState(r.data)).catch(() => setState(null));
  }, []);

  if (!state) return null;
  const save = async (share: boolean) => {
    setBusy(true);
    setErr('');
    try {
      await authApi.setEmployerSharing(share);
      setState({ ...state, answer: share, answered_at: new Date().toISOString() });
      setEditing(false);
    } catch (e) {
      setErr(formatError(e, 'Could not save your answer'));
    } finally {
      setBusy(false);
    }
  };

  if (state.answer !== null && !editing) {
    return (
      <section className="jx-card">
        <p style={{ margin: 0, fontSize: 14 }}>
          {state.answer
            ? 'Employers on ZeTheta can see your profile, scores and hackathon reports.'
            : 'Employers on ZeTheta cannot see you or your hackathon reports.'}{' '}
          <button type="button" className="jx-a" onClick={() => setEditing(true)}>Change</button>
        </p>
      </section>
    );
  }
  return (
    <section className="jx-card" id="employer-sharing">
      <div className="jx-sh"><h3>Let employers see your work?</h3></div>
      <p style={{ marginTop: 0 }}>
        Your team's submission gets an official ZeTheta WorkLens score and report. It counts in your ZT² score on ZeTheta
        either way. Employers hiring on ZeTheta can see you and open the report only if you agree to:
      </p>
      <ul style={{ paddingLeft: 18 }}>
        {state.questions.map((q) => (
          <li key={q.key} style={{ marginBottom: 6 }}>{q.label}</li>
        ))}
      </ul>
      <p style={{ fontSize: 13, opacity: 0.75 }}>
        {state.zetheta_linked
          ? 'Your answer is saved on your ZeTheta account. You can change it here or in ZeTheta Settings at any time.'
          : 'It is saved on your ZeTheta account when you link it. You can change it at any time.'}
      </p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" className="db-btn y" disabled={busy} onClick={() => save(true)}>Yes, I agree</button>
        <button type="button" className="jx-a" disabled={busy} onClick={() => save(false)}>No, keep me hidden</button>
      </div>
      {err && <p style={{ color: '#e5484d', fontSize: 13 }}>{err}</p>}
    </section>
  );
}
