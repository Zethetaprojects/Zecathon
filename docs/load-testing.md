# Load testing and event capacity

Tested 24 Dec 2026, ahead of the Zeckathon contest (37) starting 15 Jan 2027, 00:00 IST.

## How the test works

`loadtest/journey.js` (k6) plays participants of a live contest:

- **Participants (9 in 10):** dashboard, then the contest page, and sometimes the hackathons list and profile. Each page sends its API calls in parallel, as the browser does, and there are 3–15 s pauses between pages.
- **Anonymous visitors (1 in 10):** the public contest page.

One simulated participant makes about **0.8 requests a second**. That is someone clicking around constantly. A real participant spends most of the contest inside games (hosted elsewhere) or building, so they make far fewer.

Games, ZeTheta login and the AI interview run on other servers and are not part of this test.

Run it against a local copy, never production:

```sh
# Postgres 16 on :5433 with an empty database, then from backend/:
DATABASE_URL=postgresql+psycopg2://zecathon@127.0.0.1:5433/zecathon SECRET_KEY=<32+ chars> \
  PYTHONPATH=. python ../loadtest/seed.py 3000 /tmp/tokens.json          # 3,000 participants, 1,000 teams
DATABASE_URL=... SECRET_KEY=... ENVIRONMENT=production GUNICORN_WORKERS=5 \
  gunicorn app.main:app -c gunicorn.conf.py                              # same setup as the VM
ulimit -n 10240
k6 run -e TOKENS=/tmp/tokens.json -e HID=1 \
  -e STAGES='[{"duration":"30s","target":1000},{"duration":"1m","target":1000}]' ../loadtest/journey.js
```

## What broke, and the fixes

| # | Problem | Effect | Fix |
|---|---|---|---|
| 1 | `GET /api/hackathons/{id}` sent **every team with its members** to every participant: 490 KB and 0.25 s of CPU per contest page view at 1,000 teams. | Cost grew with teams × viewers. It also showed everyone who was in which team. | Participants now get only their own team (2.4 KB, 0.01 s). Organisers, admins and judges still get the full list. |
| 2 | A thread-pool and connection-pool deadlock (see `RequestLimit` in `app/main.py`). | Under a burst, workers hung. After a 2,500-user burst, 8 in 10 requests were still hanging minutes later, so production would have needed a restart. | Each worker now runs at most 10 API requests at once (one per database connection). Extra requests wait without holding a thread. After 15 s they get a 503, which the frontend retries for reads. `get_db` is now async, so closing the session never waits for a thread. |

## Results (local copy, 5 workers, 3,000 participants in 1,000 teams)

| Run | Simulated participants | Requests/s | Failed | 95% of pages loaded within |
|---|---|---|---|---|
| Before the fixes | 500 | ~140 | 2.8%, then the test stopped itself | 30 s (timeouts) |
| After the fixes | 300 steady | 208 | 0% | 0.03 s |
| After the fixes | 1,000, then 2,500 | 908 | **0%** (181,513 requests) | 8.7 s at 2,500 (CPU full, slow but no errors) |

After the overload the server recovered on its own: no stuck connections, and every request answered.

## What this means for the production VM

- **CPU cost:** about 4 ms per request on the test laptop (Apple M4), including Postgres.
- **Production is slower:** the e2-medium's CPU is about 3.7× slower per core (same Python benchmark run on both). That makes it about **15 ms per request**.
- **CPU available:** the e2-medium has 2 shared vCPUs and is guaranteed only 1 of them; it can run on 2 for short bursts.

| | Requests/s it can serve | Constantly-clicking participants | Typical online participants (~0.2 req/s each) |
|---|---|---|---|
| e2-medium, today | ~65 sustained, ~130 burst | ~80–160 | ~300–600 |
| 4 dedicated vCPUs (e.g. n2d-standard-4, `GUNICORN_WORKERS=8`) | ~250–350 | ~300–400 | ~1,200–1,700 |

These are estimates scaled from the local test. Confirm them with a test against the event VM itself before the contest.

## Event-week checklist

1. **Reserve the VM's IP first.** 34.47.208.130 is ephemeral, so stopping the VM, which a resize needs, would change it and break DNS. Reserve it in place with no downtime: `gcloud compute addresses create zecathon-ip --addresses 34.47.208.130 --region asia-south1`.
2. **Resize the VM for the event week** to 4 dedicated vCPUs and set `GUNICORN_WORKERS=8` (8 × 10 connections stays under Postgres's 100). It takes a few minutes of downtime; do it at a quiet hour. Resize back after results.
3. **Logins last 60 minutes** (`ACCESS_TOKEN_EXPIRE_MINUTES`). Mid-contest, everyone is sent back to login every hour. Raise it for the event (e.g. 720) or add token refresh.
4. **Disk:** 9.7 GB with 5.3 GB free. Uploads average ~2.4 MB per submission, so 1,000 teams need ~2.5 GB. Growing the disk to 20 GB is online and cheap.
5. **Ask the game hosts and ZeTheta about their capacity.** At 00:00 everyone logs in through ZeTheta and opens the same round-1 games.
6. **Snapshot just before the start.** The daily snapshot schedule `default-schedule-1` is on the boot disk.
