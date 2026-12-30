import PageLayout from '../../components/PageLayout';
import '../../styles/judge.css';

/** The Judges Guide page (no PDF). */
export const GUIDE_URL = '/judge/guide';
export const MEET_TEST = 'https://meet.google.com/landing';
const TZ = 'Asia/Kolkata';

/** The judges' panel page frame (styles/judge.css). */
export function JudgeFrame({ children }: { children: React.ReactNode }) {
  return (
    <PageLayout portal>
      <main className="jd">
        <div className="jd-w">{children}</div>
      </main>
    </PageLayout>
  );
}

export function JudgeHead({ kicker, title, sub }: { kicker?: React.ReactNode; title: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <header className="jd-head">
      {kicker && <p>{kicker}</p>}
      <h1>{title}</h1>
      {sub && <small>{sub}</small>}
    </header>
  );
}

const d = (iso: string) => new Date(iso);
/** "Monday" */
export const weekday = (iso: string) => d(iso).toLocaleDateString('en-GB', { weekday: 'long', timeZone: TZ });
/** "18 January" */
export const dayMonth = (iso: string) => d(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: TZ });
/** "Monday 4 January" */
export const longDay = (iso: string) => `${weekday(iso)} ${dayMonth(iso)}`;
/** "2:30 pm" */
export const clock = (iso: string) => d(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: TZ }).toLowerCase();
/** "2:30 – 3:30 pm" (drops the first am/pm when both match). */
export function clockRange(a: string, b: string) {
  const x = clock(a);
  const y = clock(b);
  const [xt, xm] = x.split(' ');
  return xm && y.endsWith(xm) ? `${xt} – ${y}` : `${x} – ${y}`;
}
export const plusMinutes = (iso: string, minutes: number) => new Date(d(iso).getTime() + minutes * 60000).toISOString();
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
