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

Any round of a hackathon, round 1 included, can be a **game round** instead of a submission round. Organisers set it on the hackathon's **Rounds** page.

**Settings**

- **Round type:** "Game round".
- **Games that count:** one or more games from the catalogue.
- **Which attempt counts:** the best attempt per game, or the first attempt only (no replays).
- **Count attempts from (optional):** when left empty, attempts count from the hackathon's start (round 1) or from the moment the round is published (later rounds).
- **End of the window:** the round's deadline. For round 1 that is the hackathon's submission deadline.

**How it works**

- Teams take part as in any round: every team in round 1, the shortlisted teams in later rounds.
- Each member plays the games on the game's own site, signed in with ZeTheta. The game posts results to ZeTheta, and ZeTheta forwards them here.
- **Member score:** the average, over the round's games, of the member's counted attempt as a percent. A game the member hasn't played counts as 0.
- **Team score:** the average of its members' scores. On the leaderboard it is shown out of 1000, like submission rounds.
- **Players must connect ZeTheta.** Results are matched by ZeTheta account, so games played before a member connects ZeTheta don't count. The hackathon page asks unconnected members to connect first.
- Nothing can be submitted to a game round.
- A round that already has submissions can't be turned into a game round.

**Visibility**

- Results stay private until the organiser publishes them, as with any round.
- Organisers, judges and staff see each member's score per game under the round on the Rounds page, via `GET /api/hackathons/{id}/rounds/{n}/game-scores`.
- Shortlisting for the next round can use a game round's ranking ("Select top N").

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
