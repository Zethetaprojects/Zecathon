# Sign-up links

Trackable links like `https://www.zeckathon.com/join/<slug>`, made by admins in **Admin panel → Sign-up links** (`/admin/signup-links`). Same idea as ZeTheta's campaign links.

## Making links
- **New link**: a name, an optional link ending (made from the name if left blank), an optional contest, optional UTM source / medium / campaign, and optional From / Until dates (India dates).
- **One per college**: paste college names, one per line. Each gets its own link named from the pattern (`MegaThon · {name}`). The ending is the campaign plus the college (`megathon-iit-delhi`).
- A link can be switched off, edited or (until someone signs up through it) deleted. Changing the ending breaks the old link.

## What a visit does
1. `/join/<slug>` calls `POST /api/signup-links/<slug>/click`. An off, ended or unknown link goes to the home page.
2. The visit is counted **once per browser per link**. Only the referring site's host is stored, never personal data.
3. A first-party, HttpOnly cookie `zk_src` (signed, 30 days) remembers the link and its UTM tags. UTM tags in the visited URL override the link's own.
4. The visitor goes to the link's contest page, or to the sign-up page (the dashboard if already signed in). UTM tags are carried along for Google Analytics / Ads.

## What counts as a sign-up
- When "Continue with ZeTheta" **creates a new Zeckathon account** while the cookie is set, the account gets `users.signup_link_id` and `users.signup_utm`. The cookie is then cleared.
- Existing accounts that sign in, accounts linked by email, and admin-made or bulk-imported accounts are never tagged.

## The report
For each link:
- clicks, plus clicks in the last 7 days;
- sign-ups, and sign-ups per click;
- **Registered**: people from the link who are on a team in the link's contest, or in any contest if the link has none;
- teams.

There are two CSV exports:
- **Export CSV** gives the summary of every link.
- **Sign-ups CSV** for a link lists its accounts: name, email, college, sign-up time, contests joined and UTM tags. Cells are made formula-safe.

Viewing needs `view_admin_panel`; changing needs `manage_users`.
