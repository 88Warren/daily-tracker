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
   - Decide how existing data is tied to a user (adding a user to each table, and assigning the current data to the main account) and how the CSV import works per user.
3. **Off-server database backup**
   - Send a copy of the daily backup to cloud storage away from the VPS, so losing the server or its disk doesn't lose the data. Today the backup sits on the same volume as the database.
   - Decide where it goes (e.g. an S3-compatible bucket, Google Drive, Dropbox, or another machine), and how the app authenticates (keep credentials in env vars, never in the repo).
   - Decide how many copies to keep off-server, and whether to encrypt the file before it leaves the VPS since it holds personal health data.
   - Show the last successful upload in Settings > Backup, and test restoring from the off-server copy.
4. **Link Strava**
   - Connect the app to your Strava account so runs and walks come in automatically, instead of exporting a file and importing it. Today they are added by hand or by CSV import.
   - Decide what to bring in: distance, time (which feeds the 5K times chart), and whether Strava weights sessions count as a weights session. Also decide how entries already in the app are matched so nothing is added twice, and whether Strava's more precise numbers replace rounded ones (the CSV import already has a "replace" option for this).
   - Sign in with Strava's own login (OAuth), like the Google Calendar connection, keeping the keys in environment variables and the chart secrets. Check Strava's API limits and terms for personal use.
   - Use the same link to fill in the Strava numbers on the Year in review (days active, distance, time, elevation) so they don't have to be typed in.
## Suggested (agreed, to look at tomorrow)

- **Tests**: add server tests for goal handling once item 1 is decided (`npm test --workspace=server`). The CSV import has tests.
