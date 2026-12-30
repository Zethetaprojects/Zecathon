# Judges' panel

Accounts with the **judge** role get their own panel at the same addresses everyone else uses:
`/dashboard`, `/hackathons`, `/reports` and `/profile`, plus `/judge/…` pages for their teams, rubric and guide. Other signed-in pages use the same
look (top bar, backdrop and footer included) (`PortalMain` + `styles/portal.css`). Students and employers still see contests as cards;
staff see them as a list with pin and delete actions.

## First login

1. An admin creates the judge account (admin panel, role *judge*, temporary password).
2. On first login the judge goes to `/judge/setup`:
   - **Step 1, About you:** name, role, company, LinkedIn, photo. If the password is temporary, the new password is set here (no need to retype the old one).
   - **Step 2, Expertise and contact:** up to 4 expertise areas (fixed list, `JUDGE_AREAS`), availability, mobile, city, time zone, organisations they are linked with (for conflicts of interest).
   - **Step 3, Pledge:** four boxes. Finishing needs all four.
3. Setup can't be skipped. Until it is finished, every judges' page sends the judge back to it, and a step opens only when the steps before it are complete. The server also refuses to finish setup while a required field from steps 1–2 is empty, or before the pledge is signed.

## Organisers

Judging is **track-based**. Judges can't ask to judge a contest; organisers assign them. On a contest's **Rounds** page, in **Judges**:

- **Session:** the final judging date and meeting link. A track can have its own (edit the track).
- **Assign judges:** add a judge account (username or email) to one track. A contest with tracks needs a track for every judge; only a contest without tracks can have whole-contest judges.
- **Judges' brief:** the onboarding call (time, link, a note), when problem statements are released, and the minutes for review, each pitch and judges' questions. It all shows on the judge's dashboard.
- **Finalists — top 6 a track:** judges only ever see six teams per track. Tick up to six per track; with none ticked, judges get the top six of the last round's shortlist, or of the whole track, ranked by the latest round with scores (unscored teams last, then by name).
- **Judge rubric:** per track, the parts judges score (each with points, an optional description and bands like `480-600: Done correctly`), adding up to 1000. Without one, a track uses the default: *Live task* (600) and *Questions* (400) (`app/services/judging.py`).

Confirmed judges who left *Show me on the contest page* on are listed on the public contest page.

## What judges see

Top bar: **Dashboard · Hackathons · Judges Guide · Rubric** (name → profile).

- **Dashboard** (`/dashboard`): "You are judging *track*", the number of finalist teams and winners, *Open Judges Guide* and *Open rubric*; the judging day (date, time, meeting link, *Add to calendar*); *Before the day* (onboarding call, guide, rubric, problem statements, Google Meet test, ticked by the judge); the judging timeline from the brief; and the finalists. With no assignment it says the Zeckathon team assigns tracks.
- **Hackathons** (`/hackathons`): only the contests and tracks they are assigned to, with judging date, finalists and how many they have scored.
- **Teams** (`/judge/hackathons/:id?track=`): the track's finalists (at most six). Teams open at the start of judging day (India time), or when submissions close if no judging date is set. Before that the judge sees the count and *See how judging day will look* (`/judge/preview`, a sample team; nothing is saved).
- **Team** (`/judge/hackathons/:id/teams/:teamId`), laid out like ZeTheta's employer candidate page: a header (team, track, colleges, AI score as a %, the judge's score), the members (name, college, course, city; no email or phone), *Work handed in* with each submission's AI score, then *Work and report* side by side: the submission (an uploaded PDF inline, files to download, or the GitHub repo with its README), the problem statement PDF and the suggested questions on the left, and the AI evaluation report PDF on the right (`report.pdf` / `statement.pdf` under the team's API path, served inline to the judge only); and *Your score*: points per rubric part (or tap a band), a total out of 1000 and a note. The mark is saved on the team's latest submission (`JudgeScore.score`, with the parts in `JudgeScore.marks`) and feeds the leaderboard like any judge mark.
- **Rubric** (`/judge/rubric`): the track's judge rubric with bands, and for reference the categories the teams' files were scored on.
- **Judges Guide** (`/judge/guide`): the guide as a page (version of 29 December 2026; no PDF).
- **Reports** (`/reports`): results of contests they judged; CSV export; certificate PDF once the contest has ended.
- **Profile:** details, public card preview, certificates, password, pledge, *Log out of all devices*.

Judges can mark (`PUT /api/submissions/{id}/judge-score`) and resolve reviews only for finalist teams of the tracks they judge.

## API

- `/api/judges/me…`: the judge's own data: profile, photo, checklist, dashboard, hackathons, `hackathons/{id}/teams`, `hackathons/{id}/teams/{team}` (+ `/score`), `rubric`, reports, certificates. `me/interest` answers 403 (judges are assigned).
- `/api/hackathons/{id}/judges` and `/api/hackathons/{id}/judging` (brief, finalists, `tracks/{track}/rubric`): organisers (needs edit rights on the contest).
- `POST /api/auth/me/logout-all`: signs out every device (tokens issued before now stop working).

Tests: `backend/tests/test_judges.py`.
