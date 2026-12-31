/**
 * Ad and analytics tracking: Meta (Facebook) Pixel, the Google Ads Sign-up conversion, and Google Tag Manager (dataLayer events
 * `virtual_page_view`, `sign_up`, `hackathon_registration`). The base code for both is in index.html; it sends
 * the first PageView. Only event names and contest details are sent, never names or emails.
 */
type Fbq = (cmd: 'track' | 'trackCustom', event: string, params?: Record<string, unknown>) => void;

/** Google Tag Manager: GTM tags trigger on these custom events. */
function gtmPush(data: Record<string, unknown>): void {
  const w = window as unknown as { dataLayer?: unknown[] };
  w.dataLayer = w.dataLayer || [];
  w.dataLayer.push(data);
}

/** Google Ads conversions, sent through the gtag.js tag in index.html (AW-18665747864). */
const ADS_SIGNUP = 'AW-18665747864/5bRWCMHkoNkdEJjrwsRF';

function adsConversion(sendTo: string): void {
  const g = (window as unknown as { gtag?: (...args: unknown[]) => void }).gtag;
  if (typeof g === 'function') g('event', 'conversion', { send_to: sendTo });
}

function fbq(): Fbq | null {
  const f = (window as unknown as { fbq?: Fbq }).fbq;
  return typeof f === 'function' ? f : null;
}

export function trackPageView(): void {
  fbq()?.('track', 'PageView');
  gtmPush({ event: 'virtual_page_view', page_path: window.location.pathname, page_location: window.location.href, page_title: document.title });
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
  gtmPush({ event: 'sign_up', method: 'zetheta' });
  adsConversion(ADS_SIGNUP);
}

/** Registered for a contest: created a team or joined one with a code. */
export function trackContestRegistration(hackathonId: number, hackathonName: string | undefined, how: 'create' | 'join'): void {
  const params = { content_name: hackathonName || `Contest ${hackathonId}`, content_category: 'hackathon', hackathon_id: hackathonId, method: how };
  fbq()?.('track', 'SubmitApplication', params);
  fbq()?.('trackCustom', 'HackathonRegistration', params);
  gtmPush({ event: 'hackathon_registration', hackathon_id: hackathonId, hackathon_name: params.content_name, method: how });
}
