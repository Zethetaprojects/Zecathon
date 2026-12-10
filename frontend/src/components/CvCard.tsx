import { useRef, useState } from 'react';
import { cvApi } from '../api/cv';
import { useAuth } from '../hooks/useAuth';
import { formatError } from '../utils/formatError';

/** The profile's CV section: upload, replace, open, remove. */
export default function CvCard() {
  const { user, refresh } = useAuth();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  if (!user) return null;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setNotice('');
    if (!/\.(pdf|docx?)$/i.test(file.name)) return setError('Upload your CV as a PDF or Word file (.pdf, .docx or .doc).');
    if (file.size > 5 * 1024 * 1024) return setError('Your CV must be 5 MB or smaller.');
    setBusy(true);
    try {
      await cvApi.upload(file);
      await refresh();
      setNotice('CV saved.');
    } catch (err) {
      setError(formatError(err, 'Could not upload your CV'));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const remove = async () => {
    if (!window.confirm('Remove your CV?')) return;
    setBusy(true);
    try {
      await cvApi.remove();
      await refresh();
      setNotice('CV removed.');
    } catch (err) {
      setError(formatError(err, 'Could not remove your CV'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="glass-panel p-6 mb-6" aria-labelledby="cv-h">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 id="cv-h" className="font-pixel text-sm text-white">Your CV</h2>
          {user.has_cv ? (
            <p className="text-sm text-slate-300 mt-2">
              {user.cv_filename}
              {user.cv_uploaded_at && (
                <span className="text-slate-500"> · uploaded {new Date(user.cv_uploaded_at + (user.cv_uploaded_at.endsWith('Z') ? '' : 'Z')).toLocaleDateString(undefined, { dateStyle: 'medium' })}</span>
              )}
            </p>
          ) : (
            <p className="text-sm text-slate-400 mt-2">No CV yet. Add one so contest organisers can consider you for opportunities.</p>
          )}
          <p className="text-[11px] text-slate-500 mt-1">
            PDF or Word, up to 5 MB. Only you, the organisers and judges of contests you take part in, and Zeckathon staff can open it.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept=".pdf,.doc,.docx,application/pdf" className="hidden" onChange={(e) => pick(e.target.files?.[0])} aria-label="Choose your CV file" />
          {user.has_cv && (
            <button type="button" onClick={() => cvApi.open(user.id, user.cv_filename ?? 'cv').catch((err) => setError(formatError(err, 'Could not open your CV')))} className="px-3 py-2 rounded border border-white/15 text-xs text-slate-300 hover:text-white">
              Open
            </button>
          )}
          <button type="button" onClick={() => input.current?.click()} disabled={busy} className="neon-btn neon-btn-primary px-4 py-2 text-xs disabled:opacity-50">
            {busy ? 'Saving…' : user.has_cv ? 'Replace CV' : 'Upload CV'}
          </button>
          {user.has_cv && (
            <button type="button" onClick={remove} disabled={busy} className="px-3 py-2 rounded border border-neon-pink/30 text-xs text-neon-pink">
              Remove
            </button>
          )}
        </div>
      </div>
      {error && <p className="text-xs text-neon-pink mt-3" role="alert">{error}</p>}
      {notice && <p className="text-xs text-neon-cyan mt-3" role="status">{notice}</p>}
    </section>
  );
}
