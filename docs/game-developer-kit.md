# Connecting your game to ZeTheta and Zeckathon

This is everything a game team needs. Your credentials come separately, in a private message.

Your game is played in two ways, and each result is sent to one place:

| How the game was opened | Who the player is | Send the result to |
|---|---|---|
| **Practice**: the player opens your game directly and signs in with ZeTheta | ZeTheta id (`sub` is a UUID) | **ZeTheta**: `POST https://zetheta.online/api/v1/games/results` |
| **Competition**: the player presses Play in a Zeckathon hackathon round | Zeckathon id (`sub` starts with `zk:`) | **Zeckathon**: `POST https://www.zeckathon.com/api/games/round-results` |

The request body is **the same** for both. Only the URL, the key and the player field differ. Never send one play to both: Zeckathon already copies competition results to the player's ZeTheta account, marked as competition attempts. Players see every attempt under **Games** on their ZeTheta dashboard.

## What you build

1. **Sign in with ZeTheta**: standard OpenID Connect (section 1).
2. **Practice results**: server to server, to ZeTheta (section 2).
3. **A launch route for competitions**: it accepts `?token=<JWT>` from Zeckathon (section 3).
4. **Competition results**: server to server, to Zeckathon (section 4).
5. **Optional**: an events API, if your game must create each round on its side first (section 6).

Then send us what section 7 lists.

---

## 1. Sign in with ZeTheta (OpenID Connect)

```env
OAUTH_ISSUER=https://zetheta.online                    # no trailing slash; equals the ID token's iss
OAUTH_AUTHORIZATION_URL=https://zetheta.online/oauth/authorize
OAUTH_TOKEN_URL=https://zetheta.online/oauth/token
OAUTH_JWKS_URL=https://zetheta.online/oauth/jwks
OAUTH_CLIENT_ID=zt_…                                   # from your credentials
OAUTH_CLIENT_SECRET=zts_…                              # from your credentials; server-side only
OAUTH_REDIRECT_URI=https://<your-game>/auth/callback   # must match what we registered exactly
OAUTH_SCOPES=openid profile email
```

All endpoints are also listed at `https://zetheta.online/.well-known/openid-configuration`.

- Use the authorization-code flow with **PKCE (S256)**, plus `state` and `nonce`. Authenticate to the token endpoint with `client_secret_post` or HTTP Basic.
- The ID token is RS256 (the header has a `kid` matching the JWKS). Check `iss`, `aud` (your client id), `exp`, `nbf` and `nonce`. It lives 1 hour.
- **`sub` is the player's permanent ZeTheta id** (a UUID). Store your user by (`iss`, `sub`). You need it to report practice results. Don't key users on email.
- Other claims: `name` (may be `null`: fall back to email), `email`, `email_verified` (`false` for new accounts until ZeTheta sends verification emails), `role` (`candidate`, `employer`, `college`, `admin`), `picture`.
- Callback errors arrive as `?error=…&error_description=…&state=…` with no `code`. Check for `error` first. `error_description` can be shown to the player.
- Codes are single use and expire in 60 seconds. Signed-out players see ZeTheta's login page and can create an account there. Add `prompt=create` to open sign-up directly. There is no consent screen.
- Keep your own game session after login. You don't need ZeTheta's tokens after the callback.

**Playing from the ZeTheta website.** Students also open your game from the Games page on ZeTheta, already signed in there. To get them into the game with no login screen, give us a **sign-in link**: a route such as `https://<your-game>/auth/zetheta` that, when opened, goes straight to ZeTheta's authorize URL (no button to press). Because the student already has a ZeTheta session, ZeTheta sends them back to your callback at once, and they land in the game signed in. Then send their practice result as in section 2, and it appears on their ZeTheta profile.

## 2. Practice results → ZeTheta

When a practice play ends, call this **from your server, never from the browser**:

```http
POST https://zetheta.online/api/v1/games/results
Authorization: Bearer zts_…            (your ZeTheta client secret)
Content-Type: application/json

{
  "sub": "50de7f11-d6f4-4b24-b5a8-0030f51a901f",
  "launchId": "run_8f2c1a",
  "score": 82,
  "maxScore": 100,
  "completed": true,
  "durationSeconds": 340,
  "occurredAt": "2026-12-12T10:15:00Z"
}
```

- `sub` is the player's ZeTheta id from section 1.
- `launchId` is **your own id for this run**. Sending the same id again is a safe retry.
- The other fields are described in section 5.

| Response | Meaning |
|---|---|
| `201 {"status":"recorded","id":…}` | Saved. |
| `200 {"status":"duplicate","id":…}` | Already saved (same run id). |
| `400` | Bad body, or a Zeckathon player (`sub` starting with `zk:`): report those to Zeckathon. |
| `401` | Wrong or missing client secret. |
| `404` | No ZeTheta account has that `sub`. |
| `409` | That run id was already used for a different player. |

## 3. Competition launch from Zeckathon

When a hackathon round uses your game, the player presses **Play** on Zeckathon. Zeckathon redirects them to your **launch URL** with a short-lived signed token:

```
GET https://<your-game>/auth/zeckathon?token=<JWT>
```

You choose the route and tell us. Your normal login stays as it is.

**Verify the token:**

| Check | Value |
|---|---|
| Signature | RS256, against `https://www.zeckathon.com/api/games/launch/jwks.json`. Cache it; re-fetch when you see an unknown `kid`. |
| `iss` | `https://www.zeckathon.com` |
| `aud` | Your game's Zeckathon id (in your credentials, for example `bug-hunt-60`) |
| `exp`, `nbf` | The token lives **5 minutes**: enough to open the game. The play itself can last as long as you like. |
| `jti` | **Single use.** Store it (for example `SET NX EX 600` in Redis) and refuse a token whose `jti` you've seen. |

**What it contains:**

```json
{
  "iss": "https://www.zeckathon.com",
  "aud": "bug-hunt-60",
  "sub": "zk:123",
  "jti": "6f1c0e8a9b2d4c7e8f90a1b2c3d4e5f6",
  "iat": 1796457600, "nbf": 1796457600, "exp": 1796457900,
  "name": "Rahul Sharma",
  "preferred_username": "rahul_s",
  "email": "rahul@example.com",
  "role": "participant",
  "event": {
    "id": "zk-h36-r1",
    "external_round_id": "zk-h36-r1",
    "name": "IIT Patna Hackathon · Round 1",
    "hackathon_id": 36,
    "round": 1,
    "ends_at": "2026-12-12T12:30:00Z",
    "attempt_rule": "best"
  },
  "team": { "id": 41, "name": "Team Phoenix" },
  "launch_id": "6f1c0e8a9b2d4c7e8f90a1b2c3d4e5f6",
  "results_url": "https://www.zeckathon.com/api/games/round-results",
  "return_url": "https://www.zeckathon.com/hackathons/36#round-1"
}
```

| Claim | Use it for |
|---|---|
| `sub` | The player's permanent Zeckathon id. Find or create your user by (`iss`, `sub`). |
| `name`, `preferred_username`, `email` | Display name and contact. |
| `event.id` | The instance of your game for this round, the same for every player in it. If your game has leaderboards or rooms per event, create one the first time you see this id. If you have an events API (section 6), it is the `eventId` you returned. |
| `event.name`, `event.ends_at` | A label, and when the round closes (UTC). A game already in progress is still scored after `ends_at`. |
| `event.attempt_rule` | `best`: replays allowed, best result counts. `first`: only the first counts; Zeckathon refuses further launches itself. |
| `team` | The player's team, if you want to show it. Zeckathon does the team scoring. |
| `launch_id` (= `jti`) | **Keep it on your server with the player's session.** You send it back with the score. |
| `return_url` | Where the player goes when they finish: the contest page, opened at this round. Keep it with the session too. See "When the player finishes" below. |

## 4. Competition results → Zeckathon

When a competition play ends, call this **from your server**:

```http
POST https://www.zeckathon.com/api/games/round-results
Authorization: Bearer zkg_…            (your Zeckathon API key)
Content-Type: application/json

{
  "launchId": "6f1c0e8a9b2d4c7e8f90a1b2c3d4e5f6",
  "score": 82,
  "maxScore": 100,
  "completed": true,
  "durationSeconds": 340,
  "occurredAt": "2026-12-12T10:15:00Z"
}
```

`launchId` is the `launch_id` from the token. **Send each result once.** If a request fails with a network error or a 5xx, retry with the same body. Duplicates are ignored, but repeated sends of a finished play are wasted work.

| Response | Meaning |
|---|---|
| `201 {"status":"recorded","id":…}` | Saved. |
| `200 {"status":"duplicate"}` | Already saved. Safe to retry. |
| `400` | Bad values, for example `score` > `maxScore`. |
| `401` | Wrong or missing API key. |
| `404` | Unknown `launchId`, or a launch of another game. |
| `409` | The `externalId` was already used for a different launch. |
| `422` | The body has the wrong shape: an unknown field, a wrong type, or a missing required field. |

Only network errors and `5xx` are worth retrying. Every other status is final.

### When the player finishes

Show your normal end screen with the player's score, and a **Back to Zeckathon** button.

1. **Send the result first** (above), and show the button once it returns `201` or `200`.
2. The button opens the token's **`return_url`** in the same tab, exactly as given. Don't build the URL yourself.
3. If the send keeps failing, still show the button. Tell the player their score is saved and will appear on Zeckathon shortly, and keep retrying from your server.
4. **Don't redirect on your own.** The player should see their score first. If they close the tab, nothing is lost: the result is already sent.

`return_url` opens the contest page at the round's card. There the player sees which team members have played and their own score for each game. That list refreshes every 30 seconds while the round is open. If they quit before finishing, use the same button. Send a result with `completed: false` only if your game scores unfinished plays.

**Played from ZeTheta (practice, section 2).** The button says **Back to ZeTheta** and opens `https://zetheta.online/candidate/games`, the student's Games page, where every attempt is listed.

## 5. Result fields (both endpoints)

| Field | Required | Rules |
|---|---|---|
| `launchId` | yes, or `externalId` | Competition: the token's `launch_id`. Practice: your run id. |
| `score` | yes | From 0 to `maxScore`. |
| `maxScore` | yes | More than 0. The percent is `score / maxScore`. |
| `completed` | no | Default `true`. Send `false` for an abandoned run: it is stored but doesn't count. |
| `passed` | no | `true` or `false`, if your game has a pass mark. |
| `durationSeconds` | no | From 0 to 604800. |
| `occurredAt` | no | ISO 8601 with a time zone. Defaults to now; can't be in the future. |
| `externalId` | no | Only if one launch can produce several results. |
| `activity` | no | A label such as "Level 3". Defaults to the game name. |
| `data` | no | Any extra JSON, up to 10 KB. Not shown to players. |

Unknown fields are rejected, so a typo returns an error instead of being ignored.

**Scoring by skills.** If your headline score isn't final, you can send `score: 0` and put per-skill results in `data.facets`, each as `{"score": 0.8, "scale": "ratio"}` (0 to 1). Tell us which facets to use: Zeckathon then scores the round as their average, as a percent.

**How Zeckathon uses the score:** each player's best result (or first, for `first` rounds) as a percent. A player's round score is the average over the round's games. A team's score is the average of its players. Practice results never count in a competition.

## 6. Optional: an events API

Only if your game must create each round on its side before players arrive. Give us its address. We send you an events key (`zkp_…`); store its hash.

Before the first launch in a round, Zeckathon calls:

```http
POST <your events API>
Authorization: Bearer zkp_…
Content-Type: application/json

{ "externalRoundId": "zk-h36-r1", "name": "IIT Patna Hackathon · Round 1",
  "endsAt": "2026-12-12T12:30:00Z", "attemptRule": "best" }
```

- Be **idempotent on `externalRoundId`**: always return the same `eventId`.
- Answer `200` or `201` with JSON containing `"eventId"`. It becomes `event.id` in every launch token for that round.
- **Round settings:** tell us the settings your game accepts in `config`, each with limits and a default (Prompt Wars: `timeLimitSeconds`, 60–600, default 300). Organisers set them per round, and only the keys you list are ever sent. A setting left empty is not sent, so your default applies.
- If you list no settings, first-attempt rounds send `"config": {"maxAttemptsPerPlayer": 1}`. Once you list settings, that key is sent only if you list it too.
- A round is created **when the organiser saves it**, as well as on the first launch. `name` is at most 100 characters. Closed rounds are not created.
- If the organiser later renames the round, moves its deadline or changes a setting, Zeckathon sends `PATCH <your events API>/<eventId>` straight away, with only what changed: `{"name": …, "endsAt": …}` and/or `{"config": {…}}`. A cleared setting is sent as your default.
- If a call fails or takes over 10 seconds, the player sees "not ready yet, try again in a few minutes". The next press tries again.

## 7. What to send us

1. **Launch URL**: the route that accepts `?token=` (section 3).
2. **Sign-in link**: the route that starts Sign in with ZeTheta straight away (section 1, "Playing from the ZeTheta website").
3. **Redirect URIs** for Sign in with ZeTheta, if they differ from the ones in your credentials. Also your local development URL.
4. **Events API URL**, only if you built section 6.
5. **How your score works**, in one or two sentences, for example "One point per bug found out of 20". We show it to players next to the game. If you use facets, list their keys.

## 8. Testing

We give you a test hackathon whose round uses your game, and a test player account.

1. Sign in on zetheta.online, open **Games**, and press **Play** on your game. You should land in the game signed in, with no login screen. Play, and check the result appears under **Games** as **Practice**.
2. Press **Play** in the test round on Zeckathon. Check that you receive and verify the token.
3. Finish the play and report the score. Check that it appears in the round on Zeckathon, and on the ZeTheta dashboard as **Competition**.
