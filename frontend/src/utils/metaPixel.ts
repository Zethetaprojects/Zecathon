/**
 * Meta (Facebook) Pixel for the ad campaigns. The base code in index.html loads it and sends
 * the first PageView. Only event names and contest details are sent, never names or emails.
 */
type Fbq = (cmd: 'track' | 'trackCustom', event: string, params?: Record<string, unknown>) => void;

function fbq(): Fbq | null {
  const f = (window as unknown as { fbq?: Fbq }).fbq;
  return typeof f === 'function' ? f : null;
}

export function trackPageView(): void {
  fbq()?.('track', 'PageView');
}

/** A new Zeckathon account (signed up through ZeTheta). Sent once per account on this browser. */
export function trackSignup(userId: number, createdAt: string): void {
  const created = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(createdAt) ? createdAt : `${createdAt}Z`);
  if (!Number.isFinite(created) || Date.now() - created > 15 * 60 * 1000) return; // an existing account
  const key = `zk-px-signup-${userId}`;
  try {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
  } catch { /* private mode: send anyway */ }
  fbq()?.('track', 'CompleteRegistration', { content_name: 'Zeckathon sign-up', status: true });
}

/** Registered for a contest: created a team or joined one with a code. */
export function trackContestRegistration(hackathonId: number, hackathonName: string | undefined, how: 'create' | 'join'): void {
  const params = { content_name: hackathonName || `Contest ${hackathonId}`, content_category: 'hackathon', hackathon_id: hackathonId, method: how };
  fbq()?.('track', 'SubmitApplication', params);
  fbq()?.('trackCustom', 'HackathonRegistration', params);
}
