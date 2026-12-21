# Tracker: To-do log

Last updated: 15 Dec 2026. All data is imported into production via the CSV import, including the Strava runs and walks (with run times, which feed the 5K times chart). Docker build fixes are done (chunk size, npm deprecations, Vite `__dirname`, arm64 dropped). README now documents the DB path and the CSV import formats. `npm run dev` waits for the API, so the startup proxy errors are gone.

## Open
1. **Yearly goals: adding new goals and how they show on other dashboards**
   - Decide how a new goal gets added to a year (where in the UI, what fields).
   - Decide how goals appear on the other dashboards (cards, progress, history).
   - Check that a goal added mid-year displays sensibly in past and current views.

2. **Year-in-review data (Spotify, Strava, Duolingo, etc.)**
   - Work out how to add yearly summaries from external services so they can be compared year to year.
   - Decide per service: manual entry, file import (e.g. Spotify data export), or API.
   - Decide where it shows (likely alongside the yearly summaries/goals, so it ties in with item 1).

3. **Multi-user login (last, after item 1)**
   - Build a login system so other people can have their own tracking app with their own data.
   - Start with a test user to see what it looks like: a blank account with none of the current personal goals, so a new user sets up their own.
   - Depends on item 1: goals must be addable and display sensibly before a blank account can be personalised.
   - Decide how existing data is tied to a user (adding a user to each table, and assigning the current data to the main account) and how the CSV import works per user.
4. **Off-server database backup**
   - Send a copy of the daily backup to cloud storage away from the VPS, so losing the server or its disk doesn't lose the data. Today the backup sits on the same volume as the database.
   - Decide where it goes (e.g. an S3-compatible bucket, Google Drive, Dropbox, or another machine), and how the app authenticates (keep credentials in env vars, never in the repo).
   - Decide how many copies to keep off-server, and whether to encrypt the file before it leaves the VPS since it holds personal health data.
   - Show the last successful upload in Settings > Backup, and test restoring from the off-server copy.
5. **Count alcohol calories in the daily calories**
   - Work out the calories in each logged drink and add them to the day's calorie total, so the calorie tracker and the Food page include what you drank.
   - Decide how calories are worked out (alcohol is about 7 kcal per gram, so it comes from the volume and strength already saved, but beer and wine also have carbohydrate calories) and whether you can enter a drink's calories yourself.
   - Decide where it shows: a separate "Alcohol" line in the day's food log or folded into the calorie ring, and how the Week, Month and Year views and the calorie target treat it.
   - Check what happens to drinks already logged, which have no calories saved, and to drink-free days.
## Suggested (agreed, to look at tomorrow)

- **Tests**: add server tests for goal handling once item 1 is decided (`npm test --workspace=server`). The CSV import has tests.
