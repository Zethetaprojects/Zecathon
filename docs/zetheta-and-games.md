# Sign in with ZeTheta, social login and assessment games

ZeTheta (the new Zetheta website, `Zetheta-new-website`) is the single login for Zeckathon, the games and the employer dashboard. Its login page offers email/password plus Google, LinkedIn and GitHub. Zeckathon never talks to Google, LinkedIn or GitHub directly.

```
Google / LinkedIn / GitHub
          │
          ▼
   ZeTheta login (OpenID Connect provider)      one account, one `sub`
     │                 │                   │
 Zeckathon          games            employer dashboard
 (OIDC client)   (OIDC clients)

Scores: game ──► ZeTheta Results API ──► signed webhook ──► Zeckathon /api/games/results
```

## What users get

- **Continue with ZeTheta** on Zeckathon's login and register pages. New users get a Zeckathon account automatically; ZeTheta account types map to roles via `ZETHETA_ROLE_MAP` (candidate → participant, employer → employer, college → organizer). A ZeTheta admin is **never** made a Zeckathon admin; promote people in the Admin page.
- Existing Zeckathon users can **Connect ZeTheta** from their Profile. An existing account is linked automatically on email only when ZeTheta says the email is verified (true for Google/LinkedIn/GitHub sign-ups); otherwise the user is asked to log in with their password and connect from the profile, so nobody can take over an account by signing up on ZeTheta with someone else's email.
- **Profile** (`/profile`): best score per game (the best attempt counts), attempts, full history. Only the player and staff (admin, superadmin) can see game scores.
- **Play** (`/play/<slug>`, also from the home page cards): sends the player to the game's site, which signs them in with ZeTheta (instantly if they're already signed in there).
- **Hackathons**: staff can switch game scores on for a hackathon (Rounds page → Game scores), pick which games count and an optional date window. Participants see which games count on the hackathon page; that hackathon's organisers and judges then see each team's game score on the Rounds and Teams pages. Team score = average of members; member score = mean of their best percent per counted game (not played = 0).
- **Staff tools**: Admin → Games (play URLs and ZeTheta client ids), Admin → Support inbox, Admin → user → Game scores (void/restore suspicious attempts; nothing is deleted).
- Everyone is asked once to accept the Terms and Privacy Policy (new registrations accept them on the form).

## Setup, step by step

**Shortcut:** put the Google / LinkedIn / GitHub login values in `~/Zetheta-new-website/web/.env.local`, then run `bash scripts/deploy-zetheta-secrets.sh` from this repo on a machine with `gcloud` access. It does steps 1 and 2 below on both VMs (secrets, webhook table, Zeckathon client registration, redeploys) and is safe to re-run.

### 1. ZeTheta website (`Zetheta-new-website/deploy/.env` on its VM)

Social login (see `Zetheta-new-website/docs/integration/social-login.md` for each console):

| Variable | Where it comes from |
|---|---|
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Cloud → Google Auth Platform → Clients (Web application). Redirect URI: `<ZeTheta site>/api/auth/social/google/callback`. While the consent screen is in **Testing**, only listed test users can sign in. |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | LinkedIn app "Zetheta Login for Users" → Auth. Add the product **Sign In with LinkedIn using OpenID Connect**, and the redirect URI `<ZeTheta site>/api/auth/social/linkedin/callback`. |
| `GITHUB_LOGIN_CLIENT_ID`, `GITHUB_LOGIN_CLIENT_SECRET` | GitHub → Settings → Developer settings → **OAuth Apps** → New OAuth App (one per environment). Callback: `<ZeTheta site>/api/auth/social/github/callback`. Not the existing GitHub App used for repo connect. |

Results forwarding to Zeckathon:

| Variable | Value |
|---|---|
| `RESULTS_WEBHOOK_URLS` | `https://www.zeckathon.com/api/games/results` (the bare domain also works: `/api` is never redirected) |
| `RESULTS_WEBHOOK_SECRET` | a random secret (`openssl rand -hex 32`); the same value goes into Zeckathon |
| `CRON_SECRET` | another random secret; enables retries (the `webhook-cron` service calls the retry route every minute) |

Also apply the `WebhookDelivery` table SQL (`web/prisma/migrations/20261130120000_results_webhook_delivery/migration.sql`) through the database repo, as the ZeTheta deploy README requires.

Register Zeckathon as a client on the ZeTheta VM (server app, any account type):

```bash
./deploy/oauth-client.sh create --name "Zeckathon" \
  --redirect https://www.zeckathon.com/api/auth/zetheta/callback \
  --redirect https://zeckathon.com/api/auth/zetheta/callback \
  --redirect http://localhost:5173/api/auth/zetheta/callback \
  --logout-redirect https://www.zeckathon.com/ \
  --scopes "openid profile email"
```

It prints a `client_id` (`zt_…`) and, once only, a `client_secret` (`zts_…`).

### 2. Zeckathon (`/etc/zecathon/zecathon.env` on the VM, `backend/.env` locally)

```env
PUBLIC_BASE_URL=https://www.zeckathon.com      # the canonical host; local dev through Vite: http://localhost:5173
ZETHETA_ISSUER=https://34.100.229.153.sslip.io  # ZeTheta issuer, no trailing slash
ZETHETA_CLIENT_ID=zt_...
ZETHETA_CLIENT_SECRET=zts_...
ZETHETA_RESULTS_WEBHOOK_SECRET=<same as RESULTS_WEBHOOK_SECRET on ZeTheta>
```

Then `cd /opt/zecathon && sudo git pull --ff-only origin main && sudo bash gcp/update-vm.sh`. `gcp/docker-compose.vm.yml` already passes these variables to the backend. The button stays hidden until the client id and secret are set; the webhook answers 404 until its secret is set.

### 3. Each game

1. Get a ZeTheta client for the game (`./deploy/oauth-client.sh create --name "<Game>" … --scopes "openid profile email results:write"`); the game follows `Zetheta-new-website/docs/integration/game-oauth-mode.md` and posts results to the ZeTheta Results API with `score` and `maxScore`.
2. In Zeckathon, **Admin → Games**: set the game's **Play URL** and its **ZeTheta client id**. The game goes live on the site as soon as it has a play URL. Results that arrived before the client id was set count as soon as it is.

## Game rounds

Any round of a hackathon, round 1 included, can be a **game round** instead of a submission round. Organisers set it up on the hackathon's **Rounds** page.

### Setting one up

On the Rounds page, organisers choose:

- **Round type:** Game round.
- **Games that count:** one or more games.
- **Which attempt counts:**
  - **Best:** each member's best attempt per game counts.
  - **First:** only the first attempt counts, so replays don't help.
- **Count attempts from** (optional). When empty, the round opens at the hackathon's start (round 1) or when the organiser publishes it (later rounds).
- **Games close at.** For round 1 this is optional and falls back to the hackathon's submission deadline. For later rounds it is the round's deadline.

Only attempts inside that window count, based on when the game says the attempt happened. Players can still play the game after the round closes, but those attempts don't change the round's score.

### Who plays

- Round 1: every team.
- Later rounds: the teams on the shortlist, once the organiser publishes the round.

### Status

Each game round is **Upcoming**, **Live** or **Closed**. The Rounds page and the hackathon page show the status with a countdown to the opening or closing time.

### Scoring

- **Member score:** the average, over the round's games, of the member's counted attempt as a percent. A game the member hasn't played counts as 0.
- **Team score:** the average of its members' scores, shown out of 1000 on the leaderboard.
- **Ties:** equal scores rank the team whose last counted attempt came first higher.

### Where scores show

**Organisers and judges (Rounds page, under the round)**
- Every team, and every member's percent per game.
- Who hasn't connected ZeTheta.
- How many players have played so far.
- **Download CSV** button.
- Refreshes every 30 seconds while the round is live.
- API: `GET /api/hackathons/{id}/rounds/{n}/game-scores`.

**Players (hackathon page)**
- A card for each game round: its rules, the countdown, and Play buttons while it's live.
- A prompt to connect ZeTheta if they haven't.
- Their team's progress: which teammates have played each game, and their own percents.
- Teammates' percents and the team score appear once results are published.
- API: `GET /api/hackathons/{id}/rounds/{n}/my-game-progress`.

**Leaderboard**
- One row per team: score out of 1000, the percent, and how many members played.
- Hidden until the organiser publishes the round's results.
- Organisers who want a live public leaderboard can publish results while the round is live. It then updates every 30 seconds.

### Next round and integrity

- **Shortlisting:** "Select top N" on the next round uses the game round's ranking.
- **Suspicious attempts:** staff can void an attempt in Admin → user → Games. It then stops counting everywhere.

### Two ways a game can take part

1. **Launch token (recommended for hackathons).** The game's **Hackathon launch URL** is set in Admin → Games.
   - **Play** sends the player to that URL with a signed token saying who they are, which round (the game's event instance) and which team.
   - The game reports the score straight to Zeckathon with its API key.
   - No ZeTheta account is needed, and the result counts only in the round it was launched from.
   - If the game keeps its own event per round, set its **Events API URL** and create an **events key**. Zeckathon then creates the round's event on the game before the first launch, and updates its name and deadline if they change.
   - If the game's own score isn't final, list the facets to score from in **Score from facets**. The round score is then their average.
   - **How the game scores a run** (Admin → Games) is shown to players with a sentence built from the settings above. It appears in the round's "How this round is scored" box, on the leaderboards and on the game's page. Every game scores differently, so fill it in for each game.
   - Each result is also copied to the player's ZeTheta account (ZeTheta's `POST /api/v1/results/import`, with Zeckathon's client credentials and the `results:import` scope). Players are matched by their linked ZeTheta id only, never by email. A player who hasn't linked ZeTheta has their results sent when they link it. A failed send is retried after later results.
   - The full spec for game developers is in [game-launch-integration.md](game-launch-integration.md).
2. **ZeTheta sign-in.** The game has no launch URL. Players sign in on the game with ZeTheta, and results arrive through ZeTheta's webhook. They count when they happened inside the round's window. This path has the requirements below.

### Requirements for scores to count (ZeTheta sign-in games)

- **The player has connected ZeTheta.** Results are matched by ZeTheta account, so games played before connecting don't count.
- **The game posts results to ZeTheta.** It must send `score` and `maxScore` with the access token from the player's ZeTheta login.
- **ZeTheta forwards results to Zeckathon.** It needs `RESULTS_WEBHOOK_URLS` to include `https://www.zeckathon.com/api/games/results`, and `RESULTS_WEBHOOK_SECRET` must equal Zeckathon's `ZETHETA_RESULTS_WEBHOOK_SECRET`.
  - The webhook may name either ZeTheta address as its issuer. Zeckathon accepts both, via `ZETHETA_OTHER_ISSUERS`, default `https://zetheta.online`.
- **The game is registered in Admin → Games** with its **ZeTheta client id**, which is how results are matched to the game.

The older staff-only "Game scores" switch on a hackathon still works and is separate. It shows game scores to organisers without making them a round.

## Endpoints (Zeckathon)

| Endpoint | Who |
|---|---|
| `GET /api/auth/zetheta/start?next=&prompt=create` | browser redirect into ZeTheta |
| `GET /api/auth/zetheta/callback` | ZeTheta redirects back here |
| `POST /api/auth/zetheta/exchange` | the SPA swaps a single-use 2-minute code for a token (tokens never travel in URLs) |
| `POST /api/auth/zetheta/link-start` | signed-in user connects ZeTheta |
| `POST /api/auth/me/accept-terms` | signed-in user |
| `GET /api/games`, `GET /api/games/me` | public / player |
| `GET /api/games/users/{id}`, `PUT /api/games/attempts/{id}/void`, `GET/PUT /api/games/admin/games[/{slug}]` | staff |
| `PUT /api/games/hackathons/{id}/settings` | staff |
| `GET /api/games/hackathons/{id}/teams` | staff, that hackathon's organisers and judges |
| `POST /api/games/results` | ZeTheta only (HMAC `X-Zetheta-Signature`, 5-minute timestamp window, idempotent on result id) |
| `POST /api/support/messages`; `GET`, `PUT …/resolve` | anyone (rate limited); staff |

## Security notes

- Authorization code flow with PKCE (S256), `state` and `nonce` in a signed, httpOnly, 10-minute cookie scoped to `/api/auth/zetheta`; ID token checked for RS256 signature (JWKS, refetched on unknown `kid`), `iss`, `aud`, `exp`/`nbf`, `nonce`, `at_hash`.
- Users are keyed on ZeTheta `sub`, never on email. `next` redirects are same-site paths only.
- ZeTheta-only accounts have no usable password; password login tells them to use ZeTheta.
- Webhook: constant-time HMAC check, previous secret accepted during rotation (`ZETHETA_RESULTS_WEBHOOK_SECRET_PREVIOUS`), 64 KB body limit, issuer must match `ZETHETA_ISSUER`.
