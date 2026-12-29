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
   - **Sign-in is not switched on on the live site yet.** The live site still shows the browser's shared-password box (basic auth, realm "Tracker") because `AUTH_ENABLED` is off, so nobody can register. Don't give that password to testers: it opens the owner's account and data. It also blocks the Apple Health sync (item 6), because its `Authorization: Bearer` header clashes with basic auth.
   - **To turn it on:**
     1. In the Google Cloud console, create an OAuth client with Application type **Web application** (not iOS). Add the redirect URI `https://tracker.lmwrecovery.co.uk/api/auth/google/callback`. Copy the client ID and secret. If the consent screen is in Testing, add each person as a test user, or publish it.
     2. These settings live in the `88Warren/lmw-recovery-helmchart` repo (`tracker/` chart). `AUTH_ENABLED`, `APP_ORIGIN` and the Google client ID are in `values.yaml`. The client secret, `OWNER_EMAIL` and `ALLOWED_EMAILS` go in `tracker/secrets.prod.yaml` on the VPS (the repo is public, so no emails or secrets in git). Put the secrets on the VPS **before** deploying, because the app refuses to start with sign-in on and these missing. The values are: `AUTH_ENABLED=true`, `APP_ORIGIN=https://tracker.lmwrecovery.co.uk`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `OWNER_EMAIL=<the owner's Google email>`, and `ALLOWED_EMAILS=<new users' Google emails, comma-separated>`. More emails can be added later at `/profile`.
     3. Restart. Basic auth switches off by itself.
     4. Register the owner first at `/register` with the `OWNER_EMAIL` Google account, before anyone else. The first account to use that email becomes the owner and gets the existing data. Then add fingerprint sign-in in Settings > Account.
   - **What a new user does:** open `https://tracker.lmwrecovery.co.uk/register` and choose Google (their email must be on the allowed list). They land in a blank account and build their own goals in Settings. On an iPhone they open the site in Safari, then Share > Add to Home Screen, and can add fingerprint or Face ID in Settings > Account.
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
   - Built: daily steps and sleep come in from Garmin with each sync (a week at a time, because of Garmin's limits) and show as Steps and Sleep cards on Today (steps with a ring against Garmin's step goal; sleep with total time, score, deep and REM). They can be hidden in Settings.
   - Still to do: check them on the real account with Preview (the response fields couldn't be checked against Garmin when this was built). Steps are only as fresh as the last watch and hourly sync.
   - Goals for steps and sleep are made through the add-goal flow with Garmin as the data source (see item 7).
   - Still to do, after item 1: their own goals (a daily steps target or hours of sleep), and showing them on the Week, Month and Year views and the Year in review. Today's steps ring uses Garmin's own step goal for now.
6. **Apple Health link (runs and walks built, steps and sleep still to do)**
   - Findings: Apple Health has no online API. The data stays on the iPhone (HealthKit), so only an app on the phone can read it. The web app already installs on iPhone from Safari (Share > Add to Home Screen), so no native app is needed for that.
   - Chosen route: the Health Auto Export iPhone app posts workouts to `/api/apple-health/ingest` with a token. Built: Settings > Apple Health (make a token, set-up steps, last-received status), the ingest endpoint, de-duplication with typed-in and Garmin runs, tests, README section.
   - Still to do: test it on the real phone (Run Now, check the message in Settings), and check the format against a real request. It needs the phone unlocked, so runs can arrive late. Its automations may need a paid upgrade.
   - **How to set it up and test on an iPhone:**
     1. On the iPhone, open the tracker in Safari, tap Share > Add to Home Screen, and open it from the icon. Sign in.
     2. Install **Health Auto Export** from the App Store and allow it to read Health (workouts at least).
     3. In the tracker go to Settings > Apple Health and tap **Make a token**. Copy it straight away, because it is shown only once.
     4. In Health Auto Export open Export > Automated > New Automation. Choose **REST API**, then format **JSON**.
     5. Set Data Type to **Workouts** and Export Version to **2**. Turn **off** Include Route Data and Include Workout Metrics, so requests stay small.
     6. Set the URL to `https://<your tracker address>/api/apple-health/ingest` (Settings > Apple Health shows it and has a Copy button).
     7. Under HTTP Headers add key `Authorization` and value `Bearer <token>` (the word Bearer, a space, then the token).
     8. Save, then tap **Run Now**. Open the tracker's Settings > Apple Health: it should say "Received N: added ...". Check the new runs and walks on the activity pages.
     9. For older runs, open the automation and use **Manual Upload** with a start and end date.
     10. For automatic runs: turn the automation on, set a Sync Frequency, allow Background App Refresh for Health Auto Export, and turn off Low Power Mode. The phone must be unlocked for it to read Health.
   - **What to check when testing:** a run done on the watch shows once (not twice), with the right date, distance and time. Running Run Now again adds nothing new. A run already typed in is linked, not repeated. A run deleted in the tracker doesn't come back. If it fails, the red message in Settings > Apple Health says why (for example, Data Type isn't set to Workouts), and a 401 means the token or header is wrong.
   - Other routes if this isn't good enough: an Apple Shortcuts automation (free, fiddly), or an own native app or Capacitor wrapper (needs a paid Apple Developer account).
   - Later: bring in steps and sleep the same way, once new yearly goals can be added (item 1), alongside the Garmin work in item 5.
7. **Custom goals: more field options**
   - Add field types beyond the current ones, such as a drop-down list (with options set per goal) and a comments field.
   - Decide how each type is entered on the daily card and how it shows in the Week, Month and Year views and the history (for example, how a drop-down value or a comment counts towards progress, if at all).
   - Let a goal record extra details against each entry, beyond whether the goal was met. Example: a cold water dip goal of 5 minutes. A user may also want to log the location (such as a contrast therapy centre), the actual duration when it differs from the goal (longer than 5 minutes), or several 5-minute rounds in one session.
   - Decide how extras are set up per goal (for example, optional extra fields such as location, duration, rounds and notes, chosen when the goal is created or edited).
   - Decide how actual values count against the target (for example, 3 rounds of 5 minutes or one 12-minute dip still meets a 5-minute goal), and whether one day can hold more than one entry.
   - Show the extras on the daily card and in history, and decide whether the Week, Month and Year views can total or summarise them (such as total minutes or most-used location).
   - **Choose more than one goal type on one goal.** In the add-goal flow, let a goal be more than one type at once, such as count and amount together (cold dip: 3 dips, 5 minutes each), instead of picking a single type. Each chosen type gets its own target, and a goal can use any mix that makes sense.
   - **How extra information is captured for different goals.** Decide whether extras are a fixed menu offered for every goal (location, duration, rounds, notes, a drop-down) or depend on the goal type. For example, a count goal could offer rounds and notes, an amount goal could offer the actual amount against the target, and a drop-down goal could offer its own options. Extras should be optional, so a simple goal stays simple.
   - **Link a goal to a data source in the add-goal flow.** A new goal can be typed in by hand, or fed by Garmin (steps, sleep, runs and walks) or Apple Health (runs and walks). This gives steps and sleep their own goals: daily steps target, hours of sleep (item 5). Decide which goal types each source can feed (steps is an amount, sleep is an amount in hours, runs and walks are count and distance), and what happens when the data and a typed-in entry disagree.
   - Related to item 1: decide the fields available when a new goal is added.
8. **Custom goals: define amount and count, pick what applies**
   - Clearly separate **amount** (a measured quantity, such as minutes, kg or litres) from **count** (how many times, such as sessions or rounds). Let a goal use amount, count, or both. Example: yoga could be 3 sessions a week (count) and 30 minutes each (amount).
   - Keep goals from carrying fields that don't apply. Yoga doesn't need the variables used by quit goals, body weight or mood, so each goal should show only the measures chosen for it.
   - Decide the goal types or templates offered when creating a goal (for example, yes/no, count, amount, count and amount, rating or scale, value over time), and which fields each one shows.
   - Decide how the target is set and met for each type (for example, a weekly count, a daily amount, or both), and how this shows on the cards and in the Week, Month and Year views.
   - Let a goal combine types (for example count and amount) as item 7 describes, so the templates here are starting points and not a single fixed choice.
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
12. **Food tracker: search for a food**
   - Add a search box to Add food so you can find a food by name when you don't know the quantity or have no barcode. Today food can be found by barcode scan (Open Food Facts) or by typing the start of a name you have logged before.
   - Decide where results come from: foods already logged, saved meals and recipes, and probably Open Food Facts's text search (the same database the barcode scan uses, so no new account). Check what it gives for calories and protein, and how complete it is for UK foods and branded products.
   - Let a result be added with a default portion (for example, per 100 g or a stated serving), and make the quantity easy to change afterwards (grams, millilitres or number of items), with the calories and protein updating as it changes.
   - Show a few typical portions to pick from (such as "1 slice", "1 medium"), so a quantity isn't needed up front. Decide whether the app should offer a best guess or leave the choice to you.
   - Remember what you pick, so a food found by search appears with your own foods next time. Keep it working in Add food and in the ingredient rows for meals and recipes.
   - Search is a server request to a third party: debounce typing, handle it being slow or down, and keep the barcode and typed-name options working without it.
## Suggested (agreed, to look at tomorrow)

- **Tests**: add server tests for goal handling once item 1 is decided (`npm test --workspace=server`). The CSV import has tests.
