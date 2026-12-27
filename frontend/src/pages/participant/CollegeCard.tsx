import { useEffect, useState } from 'react';
import { participantsApi } from '../../api/participants';
import { formatError } from '../../utils/formatError';

/** Asks a participant with no college on their profile to add it: prizes are checked against it. */
export default function CollegeCard() {
  const [missing, setMissing] = useState(false);
  const [college, setCollege] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    participantsApi.me().then((r) => setMissing(!r.data.college?.trim())).catch(() => {});
  }, []);
  if (!missing) return null;
  if (done) return <p className="jx-msg ok" role="status">Thanks, your college is saved on your profile.</p>;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (college.trim().length < 3) return setError('Type your college\'s full name.');
    setBusy(true);
    setError('');
    try {
      await participantsApi.update({ college: college.trim() });
      setDone(true);
    } catch (err) {
      setError(formatError(err, 'Could not save your college'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="jx-card pc-college">
      <div className="jx-sh"><h3>Add your college</h3><span>Needed for prizes</span></div>
      <p className="pp-p">Your profile has no college yet. Prize winners are checked against it, so add your college's full name (for example "Siddaganga Institute of Technology, Tumakuru").</p>
      <form onSubmit={save} className="pc-cf">
        <input className="pc-in" value={college} onChange={(e) => setCollege(e.target.value)} placeholder="Your college's full name" maxLength={200} aria-label="Your college" />
        <button type="submit" className="db-btn y sm" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
      {error && <p className="jx-msg bad" role="alert">{error}</p>}
    </section>
  );
}
