import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { reportsApi } from '../api/reports';
import Icon from '../components/Icon';
import PortalMain, { roleKicker } from '../components/PortalMain';
import { useAuth } from '../hooks/useAuth';
import { HackathonReportSummary } from '../types';
import { formatError } from '../utils/formatError';

export default function ReportsPage() {
  const { user } = useAuth();
  const [reports, setReports] = useState<HackathonReportSummary[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    reportsApi
      .list()
      .then((res) => setReports(res.data))
      .catch((err) => {
        setError(formatError(err, 'Failed to load reports'));
        setReports([]);
      });
  }, []);

  const shown = useMemo(
    () => (reports ?? []).filter((r) => r.name.toLowerCase().includes(query.trim().toLowerCase())),
    [reports, query],
  );

  return (
    <PortalMain kicker={roleKicker(user?.role)} title="Reports" sub="Results for each contest: submissions, AI evaluations and the top team.">
      {error && <p className="jx-msg bad">{error}</p>}
      <div className="jx-wrap">
        <div className="jx-bar">
          <div className="jx-search">
            <Icon name="search" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search contests" />
          </div>
        </div>
        <section className="jx-card jx-sec show">
          {reports === null ? (
            <p className="jx-empty">Loading reports…</p>
          ) : shown.length ? (
            <ul className="jx-list px-rows">
              {shown.map((r) => (
                <li key={r.id}>
                  <div>
                    <b>{r.name}</b>
                    <small>
                      {r.top_team_name ? `Top: ${r.top_team_name}${r.top_team_score != null ? ` (${r.top_team_score})` : ''}` : 'No scores yet'}
                      {r.average_score != null ? ` · Average ${r.average_score}` : ''}
                    </small>
                  </div>
                  <span className="px-kv"><b>{r.team_count}</b>Teams</span>
                  <span className="px-kv"><b>{r.submission_count}</b>Submitted</span>
                  <span className="px-kv"><b>{r.evaluated_count}</b>Evaluated</span>
                  <Link className="jx-a" to={`/reports/hackathon/${r.id}`}>Open results</Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="jx-empty">{query ? 'No contest matches your search.' : 'No contests to report on yet.'}</p>
          )}
        </section>
      </div>
    </PortalMain>
  );
}
