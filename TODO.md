# Tracker: To-do log

Last updated: 15 Dec 2026. All data is imported into production via the CSV import, including the Strava runs and walks (with run times, which feed the 5K times chart). Docker build fixes are done (chunk size, npm deprecations, Vite `__dirname`, arm64 dropped). README now documents the DB path and the CSV import formats. `npm run dev` waits for the API, so the startup proxy errors are gone.

## Open
1. **Yearly goals: adding new goals and how they show on other dashboards**
   - Decide how a new goal gets added to a year (where in the UI, what fields).
   - Decide how goals appear on the other dashboards (cards, progress, history).
   - Check that a goal added mid-year displays sensibly in past and current views.

2. **Multi-user login (last, after item 1)**
   - Build a login system so other people can have their own tracking app with their own data.
   - Start with a test user to see what it looks like: a blank account with none of the current personal goals, so a new user sets up their own.
   - Depends on item 1: goals must be addable and display sensibly before a blank account can be personalised.
   - Done: Google sign-in and fingerprint passkeys, `/login` and `/register`, and a separate blank database per user (see README, "Sign-in and extra users"). The owner's `tracker.db` is unchanged. Test it with an email in `ALLOWED_EMAILS`.
   - Decided: Garmin stays on the owner's account only (other users get a 403 and no cards for it). Push reminders now run for every account, for their own goals. Profile page (`/profile`) has email change and the allowed-email list, ready for more settings later.
   - Still to do: automatic daily backup for every user, not just the owner. CSV import already works per user because it writes to the signed-in user's database.
   - Still depends on item 1: a blank user can only add custom goals for now, so item 1 decides how much they can personalise.
3. **Off-server database backup**
   - Send a copy of the daily backup to cloud storage away from the VPS, so losing the server or its disk doesn't lose the data. Today the backup sits on the same volume as the database.
   - Decide where it goes (e.g. an S3-compatible bucket, Google Drive, Dropbox, or another machine), and how the app authenticates (keep credentials in env vars, never in the repo).
   - Decide how many copies to keep off-server, and whether to encrypt the file before it leaves the VPS since it holds personal health data.
   - Show the last successful upload in Settings > Backup, and test restoring from the off-server copy.
4. **Garmin: Year in review numbers and yoga**
   - The Strava numbers on the Year in review are still typed in by hand. Fill days active, distance and time from the synced Garmin runs and walks.
   - Bring yoga in from Garmin too, once new yearly goals can be added (item 1), so it can have its own goal. Strength sessions are not wanted.
   - Consider a notification a week or so before the Garmin key expires, not just after it stops working.
5. **Garmin: sleep and steps**
   - Bring daily steps and sleep from Garmin into the app, once new yearly goals can be added (item 1), so each can have its own goal, such as a daily steps target or hours of sleep.
   - Garmin's Personal API has both. It limits how far back one request can reach (about 28 days for steps and 31 days for sleep), so the first import needs to go in steps.
   - Decide where they show (daily cards, and the Week, Month and Year views) and how they feed the Year in review.
6. **Apple app and Apple Fitness link**
   - Research how to create an app for Apple devices (iOS): tools needed (Xcode, Apple Developer account and its cost), language options (Swift/SwiftUI, or wrapping the existing web app as a PWA or with Capacitor), and how to publish through the App Store or TestFlight.
   - Find out whether the tracker can link to Apple Fitness. Apple has no web API for Fitness or Health data. Data lives in HealthKit on the device, so check whether a native app (or a wrapper with a HealthKit plugin) could read workouts, steps and sleep and send them to the tracker, and what permissions and privacy rules apply.
   - Compare with the Garmin approach (items 4 and 5) and decide whether this is worth doing.
7. **Custom goals: more field options**
   - Add field types beyond the current ones, such as a drop-down list (with options set per goal) and a comments field.
   - Decide how each type is entered on the daily card and how it shows in the Week, Month and Year views and the history (for example, how a drop-down value or a comment counts towards progress, if at all).
   - Let a goal record extra details against each entry, beyond whether the goal was met. Example: a cold water dip goal of 5 minutes. A user may also want to log the location (such as a contrast therapy centre), the actual duration when it differs from the goal (longer than 5 minutes), or several 5-minute rounds in one session.
   - Decide how extras are set up per goal (for example, optional extra fields such as location, duration, rounds and notes, chosen when the goal is created or edited).
   - Decide how actual values count against the target (for example, 3 rounds of 5 minutes or one 12-minute dip still meets a 5-minute goal), and whether one day can hold more than one entry.
   - Show the extras on the daily card and in history, and decide whether the Week, Month and Year views can total or summarise them (such as total minutes or most-used location).
   - Related to item 1: decide the fields available when a new goal is added.
8. **Custom goals: define amount and count, pick what applies**
   - Clearly separate **amount** (a measured quantity, such as minutes, kg or litres) from **count** (how many times, such as sessions or rounds). Let a goal use amount, count, or both. Example: yoga could be 3 sessions a week (count) and 30 minutes each (amount).
   - Keep goals from carrying fields that don't apply. Yoga doesn't need the variables used by quit goals, body weight or mood, so each goal should show only the measures chosen for it.
   - Decide the goal types or templates offered when creating a goal (for example, yes/no, count, amount, count and amount, rating or scale, value over time), and which fields each one shows.
   - Decide how the target is set and met for each type (for example, a weekly count, a daily amount, or both), and how this shows on the cards and in the Week, Month and Year views.
   - Related to items 1 and 7: this decides the base fields of a goal, and item 7 adds optional extras on top.
9. **Imperial or metric units option**
   - Add a setting (per user, probably on the Profile or Settings page) to switch between imperial and metric for distance, weight and any other measured amounts.
   - Decide how values are stored (for example, always metric in the database and converted on display) so switching doesn't change or lose existing data.
   - Apply the setting everywhere units show: daily cards, goals and targets, charts, the 5K times and Year in review, CSV import and export, and synced Garmin data.
   - Related to item 8: custom goals with an amount need a unit that follows the setting where it makes sense.
10. **Fitness goals: distance, sessions, or both per timescale**
   - Let a fitness goal be set as a distance, a number of sessions, or both, over a chosen timescale (for example, 50 km a month, 3 sessions a week, or 3 sessions a week and 20 km a month).
   - Decide the timescale options (day, week, month, year, or a custom date range) and whether a goal with both measures needs each one met or just one.
   - Show progress for each measure on the cards and in the Week, Month and Year views, and in the Year in review.
   - Distance should follow the imperial or metric setting (item 9). Garmin runs and walks could fill both measures automatically (item 4).
   - Related to item 8: this is the fitness version of the amount and count choice.
11. **Rename two goals**
   - Change "Sleep early" to "Go to bed early".
   - Change "Trash" to "Bins".
   - Check every place the names show (daily cards, Week, Month and Year views, Year in review, reminders, CSV import and export headers, README) so existing data and imports still match after the rename.
## Suggested (agreed, to look at tomorrow)

- **Tests**: add server tests for goal handling once item 1 is decided (`npm test --workspace=server`). The CSV import has tests.
