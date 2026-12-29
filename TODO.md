# Tracker: To-do log

Last updated: 15 Dec 2026. All data is imported into production via the CSV import, including the Strava runs and walks (with run times, which feed the 5K times chart). Docker build fixes are done (chunk size, npm deprecations, Vite `__dirname`, arm64 dropped). README now documents the DB path and the CSV import formats. `npm run dev` waits for the API, so the startup proxy errors are gone.

## Open
1. **Yearly goals: adding new goals and how they show on other dashboards**
   - Decide how a new goal gets added to a year (where in the UI, what fields).
   - Decide how goals appear on the other dashboards (cards, progress, history).
   - Check that a goal added mid-year displays sensibly in past and current views.

2. **Multi-user login: daily backup for every user**
   - Done and live: sign-in, a separate database per user, and the allowed-email list (see README, "Sign-in and extra users").
   - Built: the daily backup now covers every account: the owner's database, each user's own database (`backups/users/<id>/tracker-backup.db`) and the accounts database (`backups/auth-backup.db`). See README, "Backups".
   - Built: Apple Health is now available to every account. Each account makes its own token in Settings > Apple Health, and the phone's token decides whose database the runs go into. Garmin is still for the owner's account only.
   - Still to do: after the next deploy, check on the VPS that `/data/backups/users/` and `/data/backups/auth-backup.db` appear within a few minutes of start-up.
3. **Off-server database backup**
   - Copy the whole `backups` folder, which now holds every user's backup and the accounts backup, not just the owner's.
   - Send a copy of the daily backup to cloud storage away from the VPS, so losing the server or its disk doesn't lose the data. Today the backup sits on the same volume as the database.
   - Decide where it goes (e.g. an S3-compatible bucket, Google Drive, Dropbox, or another machine), and how the app authenticates (keep credentials in env vars, never in the repo).
   - Decide how many copies to keep off-server, and whether to encrypt the file before it leaves the VPS since it holds personal health data.
   - Show the last successful upload in Settings > Backup, and test restoring from the off-server copy.
4. **Garmin: Year in review numbers and yoga**
   - The Strava numbers on the Year in review are still typed in by hand. Fill days active, distance and time from the synced Garmin runs and walks.
   - Bring yoga in from Garmin too, once new yearly goals can be added (item 1), so it can have its own goal. Strength sessions are not wanted.
   - Consider a notification a week or so before the Garmin key expires, not just after it stops working.
5. **Apple Health link (runs and walks built, steps and sleep still to do)**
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
   - Later: bring in steps and sleep the same way, once new yearly goals can be added (item 1). Once they are in, add them as goal sources in `SOURCES` (`server/src/utils/customGoals.ts`) so a goal can be filled in from Apple Health too. Garmin steps and sleep are built (see README, "Garmin") and can show how.

## Suggested (agreed, to look at tomorrow)

- **Tests**: add server tests for goal handling once item 1 is decided (`npm test --workspace=server`). The CSV import has tests.
