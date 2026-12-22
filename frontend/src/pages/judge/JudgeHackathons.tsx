import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { JudgeContest, judgesApi } from '../../api/judges';
import { formatError } from '../../utils/formatError';
import { day, range, time } from '../../utils/judgeDates';
import LoadingScreen from '../../components/LoadingScreen';
import Icon from '../../components/Icon';
import { JudgeMain } from './JudgeDashboard';

type Tab = 'up' | 'past' | 'all';

export default function JudgeHackathons() {
  const [contests, setContests] = useState<JudgeContest[] | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('up');
  const [query, setQuery] = useState('');
  const [matching, setMatching] = useState(true);
  const [showAll, setShowAll] = useState<Record<number, boolean>>({});
  const [busy, setBusy] = useState<string>('');

  const load = () => judgesApi.contests().then((r) => setContests(r.data)).catch((err) => setError(formatError(err, 'Could not load contests')));
  useEffect(() => {
    load();
  }, []);

  const lists = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hit = (c: JudgeContest) => !q || c.name.toLowerCase().includes(q) || (c.partner_name || '').toLowerCase().includes(q)
      || c.tracks.some((t) => t.name.toLowerCase().includes(q));
    const all = (contests || []).filter(hit);
    return { up: all.filter((c) => !c.ended), past: all.filter((c) => c.ended), all };
  }, [contests, query]);

  if (!contests) return error ? <JudgeMain title="Hackathons" sub=""><p className="jx-msg bad">{error}</p></JudgeMain> : <LoadingScreen message="Loading contests…" />;

  const act = async (c: JudgeContest, trackId: number | null, on: boolean) => {
    const key = `${c.id}-${trackId}`;
    setBusy(key);
    setError('');
    try {
      if (on) await judgesApi.interest(c.id, trackId);
      else await judgesApi.withdraw(c.id, trackId);
      await load();
    } catch (err) {
      setError(formatError(err, 'Could not update your interest'));
    } finally {
      setBusy('');
    }
  };

  const action = (c: JudgeContest, trackId: number | null, status: 'interested' | 'confirmed' | null) => {
    if (status === 'confirmed') return <span className="jx-st ok"><i></i>{c.ended ? 'Judged by you' : "You're judging"}</span>;
    if (c.ended) return <span className="jx-st off"><i></i>Completed</span>;
    if (status === 'interested') {
      return (
        <button type="button" className="jx-st wait" title="Withdraw your interest" disabled={busy === `${c.id}-${trackId}`}
          onClick={() => act(c, trackId, false)} style={{ border: 0, cursor: 'pointer' }}>
          <i></i>Interest sent
        </button>
      );
    }
    return (
      <button type="button" className="jx-b" disabled={busy === `${c.id}-${trackId}`} onClick={() => act(c, trackId, true)}>
        I'm interested
      </button>
    );
  };

  const upcoming = (c: JudgeContest) => {
    const hidden = matching && !showAll[c.id] ? c.tracks.filter((t) => !t.match && !t.status) : [];
    const shown = c.tracks.filter((t) => !hidden.includes(t));
    const meta = [range(c.start_date, c.end_date), c.partner_name, c.tracks.length ? `${c.tracks.length} track${c.tracks.length === 1 ? '' : 's'}` : null,
      c.judging_at ? `judging on ${day(c.judging_at, false)}, ${time(c.judging_at)}` : null].filter(Boolean).join(' · ');
    return (
      <section key={c.id} className="jx-card jx-sec s-up show">
        <div className="jx-gh">
          <div><h3>{c.name}</h3><small>{meta}</small></div>
          <Link className="jx-a" to={`/hackathons/${c.id}`}>Contest details</Link>
        </div>
        <ul className="jx-list jx-rows">
          {c.tracks.length ? shown.map((t) => (
            <li key={t.id} className={`jx-r${t.match ? ' m' : ''}${t.status ? ' mine' : ''}`}>
              <div><b>{t.name}</b><small>{[t.label, t.areas.join(', ')].filter(Boolean).join(' · ') || 'Track'}</small></div>
              {action(c, t.id, t.status)}
            </li>
          )) : (
            <li className={`jx-r${c.status ? ' mine' : ''}`}>
              <div><b>Whole contest</b><small>This contest has no tracks</small></div>
              {action(c, null, c.status)}
            </li>
          )}
        </ul>
        {hidden.length > 0 && (
          <button type="button" className="jx-more" style={{ display: 'block', background: 'none', border: 0, cursor: 'pointer', font: 'inherit' }}
            onClick={() => setShowAll((s) => ({ ...s, [c.id]: true }))}>
            {hidden.length} more track{hidden.length === 1 ? '' : 's'} outside your expertise · <u>Show</u>
          </button>
        )}
      </section>
    );
  };

  const past = (list: JudgeContest[]) => (
    <section className="jx-card jx-sec s-past show">
      <div className="jx-gh"><div><h3>Past contests</h3><small>Results stay public</small></div></div>
      {list.length ? (
        <ul className="jx-list jx-rows">
          {list.map((c) => {
            const mine = c.status === 'confirmed' || c.tracks.some((t) => t.status === 'confirmed');
            return (
              <li key={c.id} className={`jx-r${mine ? ' mine' : ''}`}>
                <div><b>{c.name}</b><small>{c.partner_name || 'Contest'}{c.tracks.length ? ` · ${c.tracks.length} tracks` : ''}</small></div>
                <span className="jx-d">{range(c.start_date, c.end_date)}</span>
                <span className={`jx-st ${mine ? 'ok' : 'off'}`}><i></i>{mine ? 'Judged by you' : 'Completed'}</span>
                {mine ? <Link className="jx-a" to={`/reports?contest=${c.id}`}>Results</Link>
                  : <Link className="jx-a mute" to={`/hackathons/${c.id}/leaderboard`}>Winners</Link>}
              </li>
            );
          })}
        </ul>
      ) : <p className="jx-empty">No past contests{query ? ' match your search' : ''}.</p>}
    </section>
  );

  const tabs: [Tab, string, number][] = [['up', 'Upcoming', lists.up.length], ['past', 'Past', lists.past.length], ['all', 'All', lists.all.length]];
  return (
    <JudgeMain title="Hackathons" sub="Contests looking for judges, and the ones already done.">
      {error && <p className="jx-msg bad">{error}</p>}
      <div className="jx-wrap">
        <div className="jx-bar">
          <div className="jx-seg" role="tablist">
            {tabs.map(([key, label, n]) => (
              <label key={key} className={`t-${key}${tab === key ? ' on' : ''}`} role="tab" aria-selected={tab === key} tabIndex={0}
                onClick={() => setTab(key)} onKeyDown={(e) => e.key === 'Enter' && setTab(key)}>
                {label} <em>{n}</em>
              </label>
            ))}
          </div>
          <div className="jx-search">
            <Icon name="search" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search contests" />
          </div>
          <label className="jx-tg" role="switch" aria-checked={matching} tabIndex={0}
            onClick={() => setMatching(!matching)} onKeyDown={(e) => e.key === 'Enter' && setMatching(!matching)}>
            <span className={`jx-sw${matching ? ' on' : ''}`}><i></i></span>Matching my expertise
          </label>
        </div>
        {(tab === 'up' || tab === 'all') && (lists.up.length ? lists.up.map(upcoming)
          : tab === 'up' && <section className="jx-card jx-sec show"><p className="jx-empty">No upcoming contests{query ? ' match your search' : ' right now'}.</p></section>)}
        {(tab === 'past' || tab === 'all') && past(lists.past)}
      </div>
      <p className="jx-help">Want to judge a contest that isn't listed? Write to <a href="mailto:contactus@zetheta.com">contactus@zetheta.com</a></p>
    </JudgeMain>
  );
}
