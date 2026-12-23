# Participants' portal

Signed-in participants get the participants' portal design (`~/Downloads/zeckathon-participants-portal.html`)
at the usual addresses: `/dashboard`, `/hackathons`, `/profile`, and the contest page
(`/hackathons/{id}` or the partner URL). Organisers, judges and visitors keep their own pages.

- **Setup** (`/participant/setup`): two steps, About you (name, mobile, college, course, graduation
  year, city) and Skills & CV (up to 3 interest tracks, skills, CV, LinkedIn, GitHub, "Let recruiters
  find me"). Shown once on first sign-in; participants may skip it and finish later from the dashboard
  or profile. API: `GET/PUT /api/participants/me` (`finish`, `skip`), `POST /api/participants/me/photo`.
- **Dashboard**: the contest they're registered for (team, track, countdown to the next stage),
  "Do these next" (teammates without a CV, invite, GitHub, track), how the contest works (from its
  rounds), round games, team, more contests. API: `GET /api/participants/contests`.
- **Contest page**: timeline from the rounds, track picking, game play (same launch rules as before),
  AI interview rounds, problem statements and submit links, rubric, prizes, team.
- **Prizes**: `prize_pool` (e.g. "₹30 Lakhs") and `prizes` (per-team, in order) on a hackathon,
  set with `PUT /api/hackathons/{id}`; hidden when empty.
- Styles: `.pp` rules in `styles/portal.css`. The judges' purple theme is scoped to `.jt`
  (judges and staff); participants use the base yellow look.

Note: the design's copy says a team's problem statement unlocks only when every member has a CV.
The server does not enforce this yet.
