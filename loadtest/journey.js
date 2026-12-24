// Zeckathon load test: participants on the dashboard, contest page, hackathons and profile,
// plus anonymous visitors on the public contest page. See docs/load-testing.md.
//   k6 run -e BASE=http://127.0.0.1:8000 -e TOKENS=tokens.json -e HID=1 \
//     -e STAGES='[{"duration":"30s","target":500},{"duration":"2m","target":500}]' loadtest/journey.js
import http from 'k6/http';
import { sleep, check } from 'k6';
import { SharedArray } from 'k6/data';
import { Trend } from 'k6/metrics';

const BASE = __ENV.BASE || 'http://127.0.0.1:8000';
const H = __ENV.HID || '1';
const bots = new SharedArray('bots', () => JSON.parse(open(__ENV.TOKENS)).bots);
const pageTime = new Trend('page_load', true);   // time for a whole page's API calls (run in parallel, like the browser)
const STAGES = JSON.parse(__ENV.STAGES || '[{"duration":"1m","target":50}]');

export const options = {
  scenarios: {
    participants: { executor: 'ramping-vus', startVUs: 0, stages: STAGES, gracefulRampDown: '10s' },
  },
  thresholds: {
    http_req_failed: [{ threshold: 'rate<0.10', abortOnFail: true, delayAbortEval: '30s' }],
    page_load: [{ threshold: 'p(95)<10000', abortOnFail: true, delayAbortEval: '30s' }],
  },
  summaryTrendStats: ['avg', 'p(50)', 'p(90)', 'p(95)', 'p(99)', 'max'],
  discardResponseBodies: true,
};

function page(name, paths, auth) {
  const reqs = paths.map((p) => ['GET', BASE + p, null, { headers: auth, tags: { name: p.replace(/\d+/g, ':id') }, timeout: '30s' }]);
  const t0 = Date.now();
  const res = http.batch(reqs);
  pageTime.add(Date.now() - t0, { page: name });
  check(res, { [`${name} ok`]: (rs) => rs.every((r) => r.status === 200) });
}

export default function () {
  const me = bots[(__VU - 1) % bots.length];
  const auth = { Authorization: `Bearer ${me.t}` };
  if (__VU % 10 === 0) {
    // An anonymous visitor on the public contest page.
    page('public', [`/api/hackathons/public/${H}`, `/api/hackathons/public/${H}/rounds`, `/api/hackathons/${H}/tracks`], {});
    sleep(5 + Math.random() * 10);
    return;
  }
  const common = ['/api/auth/me', '/api/auth/me/permissions'];
  page('dashboard', [...common, '/api/participants/me', '/api/participants/contests', '/api/hackathons', `/api/hackathons/public/${H}/rounds`, `/api/hackathons/${H}/tracks`], auth);
  sleep(3 + Math.random() * 7);
  page('contest', [...common, `/api/hackathons/${H}`, '/api/participants/contests', `/api/hackathons/${H}/my-track`, `/api/hackathons/public/${H}/rounds`, `/api/submissions?team_id=${me.team}`], auth);
  sleep(5 + Math.random() * 10);
  if (Math.random() < 0.3) {
    page('hackathons', [...common, '/api/participants/me', '/api/hackathons', '/api/participants/contests', `/api/hackathons/${H}/tracks`, `/api/hackathons/public/${H}/rounds`], auth);
    sleep(3 + Math.random() * 5);
  }
  if (Math.random() < 0.2) {
    page('profile', [...common, '/api/participants/me', '/api/participants/contests', '/api/games/me', '/api/auth/zetheta/config'], auth);
    sleep(3 + Math.random() * 5);
  }
}
