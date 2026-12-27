/** Dates for the judges' panel, in India time (the contests run on IST). */
const TZ = 'Asia/Kolkata';

const parse = (iso: string | null | undefined) => (iso ? new Date(iso) : null);

/** "Mon 18 Jan 2027" */
export function day(iso: string | null | undefined, withYear = true) {
  const d = parse(iso);
  if (!d) return '';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: TZ });
}

/** "18 Jan 2027" */
export function shortDay(iso: string | null | undefined, withYear = true) {
  const d = parse(iso);
  if (!d) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: TZ });
}

/** "Oct 2026" */
export function monthYear(iso: string | null | undefined) {
  const d = parse(iso);
  if (!d) return '';
  return d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: TZ });
}

/** "6:30 pm" */
export function time(iso: string | null | undefined) {
  const d = parse(iso);
  if (!d) return '';
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: TZ }).toLowerCase();
}

/** "15–18 Jan 2027" for a date range. */
export function range(start: string | null | undefined, end: string | null | undefined) {
  const a = parse(start);
  const b = parse(end);
  if (!a) return '';
  if (!b) return shortDay(start);
  if (shortDay(start) === shortDay(end)) return shortDay(end);
  const sameMonth = shortDay(start).split(' ').slice(1).join(' ') === shortDay(end).split(' ').slice(1).join(' ');
  return sameMonth ? `${a.toLocaleDateString('en-GB', { day: 'numeric', timeZone: TZ })}–${shortDay(end)}` : `${shortDay(start, false)} – ${shortDay(end)}`;
}

/** "in 27 days", "tomorrow", "today", "3 days ago" */
export function relative(iso: string | null | undefined) {
  const d = parse(iso);
  if (!d) return '';
  const days = Math.round((d.getTime() - Date.now()) / 86400000);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days > 1) return `in ${days} days`;
  return days === -1 ? 'yesterday' : `${-days} days ago`;
}

/** Good morning / afternoon / evening, by the viewer's own clock. */
export function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** A Google Calendar "add event" link for a 3-hour session. */
export function calendarLink(title: string, iso: string, details: string) {
  const start = new Date(iso);
  const end = new Date(start.getTime() + 3 * 3600 * 1000);
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const q = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${f(start)}/${f(end)}`, details });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

export function initials(name: string | null | undefined) {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
}
