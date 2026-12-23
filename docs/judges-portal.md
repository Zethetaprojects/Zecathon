# Judges' panel

Accounts with the **judge** role get their own panel at the same addresses everyone else uses:
`/dashboard`, `/hackathons`, `/reports` and `/profile`. Other signed-in pages use the same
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

On a contest's **Rounds** page:

- **Tracks:** edit a track to set the expertise areas it needs. Judges whose areas match see it under *Open for you*. A track can also have its own meeting link.
- **Judges:**
  - Set the final judging date and the meeting link.
  - Confirm judges who asked to judge a track.
  - Add a judge account directly (by username or email), move a judge to another track, or remove them.

Confirmed judges who left *Show me on the contest page* on are listed on the public contest page.

## What judges see

- **Dashboard:**
  - Next session, with *Add to calendar*, the judge guide (`/judges-guide.pdf`) and the meeting link.
  - A three-item checklist.
  - Their contests.
  - Matching open tracks.
- **Hackathons:**
  - Upcoming and past contests.
  - *Matching my expertise* filter.
  - *I'm interested* on a track (tap again to withdraw).
- **Reports:**
  - Only for contests and tracks they are confirmed on.
  - Each team's AI score (out of 1000), the judge's own mark (0–1000), category breakdown, flags and interview questions.
  - Export as CSV.
  - A certificate PDF once the contest has ended.
- **Profile:**
  - Profile details and the public card preview.
  - Certificates.
  - Change password, pledge, and *Log out of all devices*.

## API

- `/api/judges/me…`: the judge's own data (profile, photo, checklist, dashboard, hackathons, interest, reports, certificates).
- `/api/hackathons/{id}/judges`: organisers (needs edit rights on the contest).
- `POST /api/auth/me/logout-all`: signs out every device (tokens issued before now stop working).

Tests: `backend/tests/test_judges.py`.
