# Registration reminder emails

Four emails remind people who have a Zeckathon account, but haven't registered for the contest,
to register before it closes. Admin → **Reminder emails** (`/admin/reminders`).

## Who gets them

Accounts that are on no team in the contest yet, or on a team that hasn't picked a track (only
the team leader can pick one, so members are asked to nudge their leader, by name).

Never sent to staff, judges or employers, deactivated or merged accounts, people who said no
to marketing emails on the consent form, or anyone who clicked Unsubscribe in a reminder.

Everyone is checked again just before their email goes out: anyone who registered in the
meantime is skipped. Nobody gets the same reminder twice.

## The series (India time)

| Email | Sends from | Until |
|---|---|---|
| Reminder 1: one step away | 3 Jan, 10:00 | 9 Jan, 10:00 |
| Reminder 2: 6 days left | 9 Jan, 10:00 | 14 Jan, 09:00 |
| Reminder 3: closes tomorrow | 14 Jan, 09:00 | 15 Jan, 09:30 |
| Reminder 4: last call | 15 Jan, 09:30 | registration close (the contest's end date) |

Each email is **off** until an admin switches it on. Switched on before its time, it waits;
switched on during its window, it starts within a minute; once the next email's time comes it
stops, so a late switch never sends two reminders at once.

The wording lives in `backend/app/services/reminders.py` (`STEPS`, `body_for`). The page shows a
preview of each version (no team, team leader, team member) and can send a test to yourself.

## Sending

From the site's Gmail account (the SMTP settings in `/etc/zecathon/zecathon.env`), one email
every `MAIL_SEND_INTERVAL` seconds, by one server process at a time. If Gmail's daily limit is
hit, sending pauses for an hour and carries on. About 1,400 people per email fits the limit.

The contest is `REMINDERS_HACKATHON_ID` (37). `REMINDERS_SENDER=false` stops this server from
sending at all; only production sends.

## Tracking

Each email's button is a sign-up link (`/join/zk-reminder-N?to=tracks`, listed under Sign-up
links) that counts clicks and then opens the contest's track picker after login. The page shows,
per email, how many were sent, failed, clicked and how many of those people have registered since.

## Unsubscribe

Every email has an unsubscribe link and the `List-Unsubscribe` one-click header Gmail shows.
The link opens a page with an Unsubscribe button (so link scanners can't unsubscribe anyone);
it sets `users.reminders_unsubscribed_at`.
