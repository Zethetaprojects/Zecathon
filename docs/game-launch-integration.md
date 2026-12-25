# Playing a game in a Zeckathon hackathon round

When a hackathon round is a game round, players start your game from Zeckathon. They don't log in to your game separately. When a player clicks **Play**, Zeckathon sends them to your game with a short-lived signed token that says:

- who the player is
- which hackathon round (your "event" instance) they are playing in
- which team they are on

When they finish, your server sends their score back to Zeckathon.

```
Zeckathon: player clicks Play
   -> GET <your launch URL>?token=<JWT>              (browser redirect)
Your game: verify the token, sign the player in, put them in the event for that round
   ... player plays ...
Your server -> POST https://www.zeckathon.com/api/games/round-results   (API key + launch id + score)
```

Your normal login and guest mode stay as they are. This is an additional way in.

If your game keeps its own event per round, Zeckathon creates it through your events API before the first launch (section 6).

## 1. What we give you

| Item | Value |
|---|---|
| Launch URL | The address on your site that accepts `?token=`, for example `https://escaperoom.zetheta.online/auth/login`. You tell us which address; we enter it in Admin → Games. |
| JWKS URL | `https://www.zeckathon.com/api/games/launch/jwks.json` |
| Issuer (`iss`) | `https://www.zeckathon.com` |
| Audience (`aud`) | Your game's id on Zeckathon. For Escape Theta it is `escape-theta`. |
| Algorithm | `RS256`. The token header has a `kid` that matches a key in the JWKS. |
| API key | `zkg_…`, sent privately. Server-side only. It is used to report scores. |
| Events key | `zkp_…`, sent privately, only if you have an events API (section 6). Zeckathon sends it as `Authorization: Bearer` when it creates your events. |

## 2. Verifying the launch token

Your auth module's **`jwt-handoff`** strategy already does this:

```env
JWT_HANDOFF_JWKS_URL=https://www.zeckathon.com/api/games/launch/jwks.json
JWT_HANDOFF_ISSUER=https://www.zeckathon.com
JWT_HANDOFF_AUDIENCE=escape-theta
```

Check all of the following:
- **Signature** against the JWKS. Cache the JWKS and re-fetch it when you see an unknown `kid`.
- **`iss` and `aud`** match the values above exactly.
- **`exp` and `nbf`.** Tokens live **5 minutes**, which is the time to open the game, not to play it. The player's game session can last as long as you like after that.
- **`jti` is single use.** Your `auth:nonce:<jti>` store with `SET NX EX` covers this.

`AUTH_MODE` picks one strategy for `/auth/login`. Keep your usual mode there and expose `jwt-handoff` on its own route, for example `GET /auth/zeckathon?token=…`. Then give us that route as the launch URL.

## 3. What the token contains

```json
{
  "iss": "https://www.zeckathon.com",
  "aud": "escape-theta",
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
  "results_url": "https://www.zeckathon.com/api/games/round-results"
}
```

| Claim | Use it for |
|---|---|
| `sub` | **The player's permanent id.** Find or create your user by (`iss`, `sub`). Don't key on email. |
| `name`, `preferred_username`, `email` | Display name and contact details. `name` falls back to the username. |
| `event.id` | **The instance of your game for this hackathon round.** It is the same for every player in the round. If you have an events API (section 6), it is the `eventId` you returned when Zeckathon created the event. Otherwise it is Zeckathon's id (`zk-h36-r1`): create the event the first time you see it, then add players to it. |
| `event.external_round_id` | Zeckathon's id for the round, always `zk-h<hackathon>-r<round>`. It is the `externalRoundId` Zeckathon created your event with. |
| `event.name` | A readable label for the event, such as a leaderboard title. |
| `event.ends_at` | When the round closes (UTC). Zeckathon stops issuing launches after this time. A game already in progress is still scored when it finishes, so you can let it complete. |
| `event.attempt_rule` | `best`: the player may replay, and their best result counts. `first`: only their first result counts. Zeckathon then refuses further launches for that game, so you don't need to enforce it yourself. |
| `team` | The player's team, if you want to show it. Zeckathon does the team scoring. |
| `launch_id` (= `jti`) | **Keep this on the server with the player's session.** You send it back with the score. |

## 4. Reporting the score

When the play ends, call this **from your server, never from the browser**:

```http
POST https://www.zeckathon.com/api/games/round-results
Authorization: Bearer zkg_…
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

| Field | Required | Rules |
|---|---|---|
| `launchId` | yes | The `jti` / `launch_id` from the token. It must be a launch of **your** game. |
| `score` | yes | A number from 0 up to `maxScore`. |
| `maxScore` | yes | More than 0. Zeckathon uses `score / maxScore` as the percent. |
| `completed` | no | Defaults to `true`. Send `false` for an abandoned run: it is stored but doesn't count. |
| `passed` | no | `true` or `false`, if your game has a pass mark. |
| `durationSeconds` | no | From 0 to 604800. |
| `occurredAt` | no | ISO 8601 with a time zone. Defaults to now; can't be in the future. |
| `externalId` | no | Only needed if one launch can produce **several** results. Without it, one launch is one result. |
| `activity` | no | A label such as "Escape Theta — Level 3". Defaults to the game name. |
| `data` | no | Any extra JSON you want to keep. Not shown to players. |

Unknown fields are rejected, so a typo returns an error instead of being silently ignored.

**Responses:**

| Response | Meaning |
|---|---|
| `201 {"status": "recorded", "id": …}` | Saved. |
| `200 {"status": "duplicate"}` | Already saved (same launch, or same `externalId`). Safe to retry. |
| `400` | Bad values, for example `score` > `maxScore`. |
| `401` | Wrong or missing API key. |
| `404` | Unknown `launchId`, or a launch of a different game. |
| `409` | The `externalId` was already used for a different launch. |

If the call fails because of a network error or a 5xx, **retry with the same body**. Duplicates are ignored.

**Scores that aren't final yet.** If your headline `score` isn't ready, send it as 0 and put per-skill results in `data.facets`, each as `{"score": 0.8, "scale": "ratio"}` (0 to 1). Zeckathon can then score the round from the facets it is set to use: their average, as a percent. Facets with another `scale` are kept but not used. The score you reported is kept with the result.

**Practice play goes to Zetheta.** When your game is played on its own (not launched from Zeckathon), send the same body to Zetheta instead: `POST https://zetheta.online/api/v1/games/results`. Use your game's Zetheta client secret as the Bearer key, and send `"sub": "<the player's Zetheta id>"` in place of a Zeckathon launch. `launchId` can be your own run id. See Zetheta's `docs/integration/game-results-api.md`. Competition plays (`sub` starting with `zk:`) go only to Zeckathon, which copies them to the player's Zetheta account marked as competition attempts. Practice results never count in a Zeckathon round.

## 5. How Zeckathon scores the round

You don't need to implement any of this; it is here so you know what the score is used for.

- Each player's counted result per game is their best one, or their first one if the round says `first`, as a percent.
- A player's round score is the average over the round's games. A game they didn't play counts as 0.
- A team's score is the average of its players' scores.
- Equal team scores go to the team that finished first.
- Results stay private until the organisers publish them.

## 6. Games that create events first (optional)

If your game needs each round created on your side before players arrive, give us your events API address (for example `https://escaperoom.zetheta.online/api/events/external`). We send you an events key (`zkp_…`); store its hash.

The first time a player presses **Play** in a round, Zeckathon calls:

```http
POST <your events API>
Authorization: Bearer zkp_…
Content-Type: application/json

{
  "externalRoundId": "zk-h36-r1",
  "name": "IIT Patna Hackathon · Round 1",
  "endsAt": "2026-12-12T12:30:00Z",
  "attemptRule": "best"
}
```

- Creating must be **idempotent on `externalRoundId`**: return the same `eventId` every time.
- Answer `201` or `200` with JSON containing `"eventId"`. Zeckathon stores it and puts it in every launch token for that round as `event.id`.
- `attemptRule` is always `best`, because Zeckathon enforces the first-attempt rule itself by refusing a second launch.
- **Round settings:** tell us which settings your game accepts in `config`, with limits and a default. For example, Prompt Wars takes `timeLimitSeconds` (60–600, default 300). Staff record them under Admin → Games → "Round settings the events API accepts", and organisers then set values per round. Only listed keys are sent; an empty setting is left out, so your default applies.
- If your game lists no settings, first-attempt rounds send `"config": {"maxAttemptsPerPlayer": 1}`. Once it lists settings, that key is sent only if it is listed too.
- A round without a closing time is sent with `endsAt` a year ahead. Closed rounds are not created. `name` is cut to 100 characters.
- The round is created **when the organiser saves it**, and the organiser sees whether your game accepted it. If that failed, the first launch tries again.

If the organisers later rename the round, move its deadline or change a setting, Zeckathon sends what changed straight away:

```http
PATCH <your events API>/<eventId>
Authorization: Bearer zkp_…

{"name": "…", "endsAt": "…"}      and/or      {"config": {"timeLimitSeconds": 480}}
```

A setting the organiser clears is sent as your default.

If either call fails or times out (after 10 seconds), the player sees "not ready yet, try again in a few minutes" and no token is issued. Nothing is half-created on our side: the next press tries again.

## 7. Testing

Ask the Zeckathon team for:
- a test hackathon whose round 1 is a game round with your game,
- your API key,
- a test player account.

Then:
1. Click **Play** on the hackathon page.
2. Check that you receive the token and can verify it.
3. Report a score.
4. Check that it appears under your team on the hackathon page.

You can also check the token by decoding it against the JWKS URL with any JWT library.
