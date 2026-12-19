# Tracks

A hackathon can be split into **tracks** (for Zeckathon 2027: HR-Thon, Invest-Thon,
Bank-a-Thon, HealthTech, Fin-IdeaThon, Marketing Strategy IdeaThon). Each team picks one
track; the track decides which games the team plays, which problem statements it sees and
which interview questions its members get. Results are shown per track and overall.

A hackathon without tracks works exactly as before.

## The Zeckathon flow

| Step | What happens |
|---|---|
| Round 1 (games) | Every member plays the common games (Prompt War Games, Virtual Risk Analyser). |
| Pick a track | The team picks one of the six tracks. |
| Round 1, track game | Members play their track's game. Round 1's score is the mean over all three games. |
| Round 2 (submission) | When the round opens, the team sees only its track's problem statements, picks one and submits on it. |
| Round 3 (AI interview) | Each member answers questions drafted from the statement their team submitted on. |
| Results | Leaderboard per track and overall. |

## Organiser settings

**Tracks** (Rounds page, "Tracks" section): name, label (e.g. Tech, Ideathon), short
description, order. Optional deadline for picking. A track can't be removed once a team is in it.

**Rounds** gain three settings:

- *Tracks*: all tracks (default) or only some. Lets tracks have a different number or kind of rounds.
- *Track games* (game rounds): one or more extra games per track, on top of the round's common games.
- *Who takes part* (rounds 2+): "Shortlisted teams" (as before) or "Everyone" (no cut).
  Shortlisting has a "Top N in each track" helper.

**Problem statements** gain a *track* (or all tracks) and a *round* (or any round). A
statement tied to a round stays hidden from participants until that round opens.

**AI interview rounds** can have one question bank per problem statement. A member gets the
bank for the statement their team submitted on in the latest earlier round; if there is no
bank for it, the round-wide bank (if any).

## Rules

- A team picks its track (leader or any member; organisers can set or change it for any team).
- The track can be changed until any member launches a track game, the team submits to a
  track's statement, or the picking deadline passes. After that only organisers can change it.
- A team without a track plays only the common games; its round score still counts the track
  game as 0, so picking late costs points. It can't see or submit to track statements.
- The one-statement-per-team rule applies within a round when statements are tied to rounds.
- Overall leaderboard = the same scores across all tracks (no normalisation).

## Data

- `tracks`: id, hackathon_id, name, label, description, sort_order.
- `hackathons.track_deadline`.
- `teams.track_id`.
- `hackathon_rounds.track_ids` (JSON list, null = all), `track_games` (JSON {track_id: [slugs]}),
  `open_to` ("shortlist" | "everyone").
- `problem_statements.track_id`, `problem_statements.round_number`.
- `interview_assessments.problem_statement_id` (null = round-wide bank).
