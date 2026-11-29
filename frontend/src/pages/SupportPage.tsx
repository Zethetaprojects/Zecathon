import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import PageLayout from '../components/PageLayout';
import { useAuth } from '../hooks/useAuth';
import { supportApi } from '../api/support';
import { formatError } from '../utils/formatError';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const FAQ: { q: string; a: string }[] = [
  { q: 'How do I create a hackathon?', a: 'Use the Host button after logging in as an Organizer.' },
  { q: 'What file types can non-tech teams upload?', a: 'PDF, DOCX, PPTX, and XLSX.' },
  { q: 'Why are scores discrete?', a: 'Tie-breaking keeps every rank earned and fair.' },
];

export default function SupportPage() {
  const { user } = useAuth();
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  // Prefill the signed-in user's email (only if the visitor hasn't typed one).
  useEffect(() => {
    if (user?.email) setEmail((current) => current || user.email);
  }, [user]);

  const emailError = EMAIL_RE.test(email.trim()) ? '' : 'Enter a valid email address, e.g. you@example.com.';
  const messageError = message.trim() ? '' : 'Please write a message.';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    setError('');
    if (emailError || messageError) return;
    setBusy(true);
    try {
      await supportApi.sendMessage({ email: email.trim(), message: message.trim() });
      setSent(true);
      setMessage('');
      setAttempted(false);
    } catch (err: any) {
      setError(formatError(err, 'Could not send your message. Please try again or email us directly.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageLayout site>
      <div className="pg-hero">
        <div className="v2-wrap">
          <div className="pg-crumb">
            <Link to="/">Home</Link>
            <span>/</span>
            <b>Support</b>
          </div>
          <h1 className="pg-h1">Support</h1>
          <p className="pg-sub">Need help running or competing in a ZECKATHON? Reach out below.</p>
          <div className="pg-line"></div>
        </div>
      </div>
      <div className="pg-main">
        <div className="v2-wrap">
          <div className="sp-grid">
            <div className="sp-col">
              <section className="pg-glass sp-mail">
                <div className="sp-k">
                  <span>
                    <svg className="pg-ic" viewBox="0 0 24 24" aria-hidden="true">
                      <rect x="3" y="5" width="18" height="14" rx="2" />
                      <path d="M3 7l9 6 9-6" />
                    </svg>
                  </span>
                  Email us
                </div>
                <a className="sp-addr" href="mailto:contactus@zetheta.com">
                  contactus@zetheta.com
                </a>
                <span className="sp-time">
                  <svg className="pg-ic" viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 2" />
                  </svg>
                  Typical response time: 1-2 business days.
                </span>
              </section>
              <section className="pg-glass sp-faq">
                <h2>Common questions</h2>
                {FAQ.map((item, i) => (
                  <details key={item.q} className="sp-q" open={i === 0}>
                    <summary>
                      <svg className="pg-ic" viewBox="0 0 24 24" aria-hidden="true">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01" />
                      </svg>
                      {item.q}
                    </summary>
                    <p>{item.a}</p>
                  </details>
                ))}
              </section>
            </div>

            <form className="pg-glass sp-form" onSubmit={handleSubmit} noValidate>
              <h2>Send a message</h2>
              {sent && (
                <div className="pg-ok" role="status">
                  Message received. We will get back to you soon.
                </div>
              )}
              {error && (
                <div className="pg-alert" role="alert">
                  {error}
                </div>
              )}
              <div className="au-f">
                <label className="pg-label" htmlFor="sp-email">
                  Your email
                </label>
                <div className={`pg-field${attempted && emailError ? ' err' : ''}`}>
                  <svg className="pg-ic" viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="4" />
                    <path d="M16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1" />
                  </svg>
                  <input
                    id="sp-email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setSent(false);
                    }}
                    aria-invalid={attempted && !!emailError}
                  />
                </div>
                {attempted && emailError && <p className="pg-err">{emailError}</p>}
              </div>
              <div className="au-f">
                <label className="pg-label" htmlFor="sp-message">
                  Message
                </label>
                <div className={`pg-field sp-ta${attempted && messageError ? ' err' : ''}`}>
                  <svg className="pg-ic" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 2h9l5 5v15H6z" />
                    <path d="M14 2v6h6M9 13h8M9 17h8" />
                  </svg>
                  <textarea
                    id="sp-message"
                    placeholder="How can we help?"
                    value={message}
                    onChange={(e) => {
                      setMessage(e.target.value);
                      setSent(false);
                    }}
                    aria-invalid={attempted && !!messageError}
                  ></textarea>
                </div>
                {attempted && messageError && <p className="pg-err">{messageError}</p>}
              </div>
              <button className="pg-btn" type="submit" disabled={busy}>
                {busy ? 'Sending...' : 'Send message'}{' '}
                <svg className="pg-ic" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M22 2L11 13M22 2l-7 20-4-9-9-4z" />
                </svg>
              </button>
            </form>
          </div>
        </div>
      </div>
    </PageLayout>
  );
}
