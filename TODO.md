# Tracker: To-do log

Last updated: 15 Dec 2026. All data is imported into production via the CSV import, including the Strava runs and walks (with run times, which feed the 5K times chart). Docker build fixes are done (chunk size, npm deprecations, Vite `__dirname`, arm64 dropped). README now documents the DB path and the CSV import formats. `npm run dev` waits for the API, so the startup proxy errors are gone.

## Open
1. ✅ **Workout page: search exercises by body part** (done: body-part filters on the Exercises card and the exercise picker)
   - Make exercises searchable by body part (e.g. "biceps") so a list comes up when adding to a workout.
   - Consider showing when each exercise was last done, so it's easy to pick one not done for a while.
2. ✅ **Database backups** (done: daily backup over one file, plus Settings > Backup; off-server copy is still manual)
   - Set up a scheduled backup of the live `tracker.db` (on the VPS volume) to a separate location, so the imported history isn't a single copy.
   - Use SQLite's online backup (or `VACUUM INTO`) rather than copying the file while the app is running.
   - Decide the schedule, how many copies to keep, and where they go. Test restoring one.
   - Do this before multi-user login (item 7), when other people's data will be in the same database.
3. ✅ **Food log: saved meals** (done: Meals and Recipes tabs on the Food page; ingredients by grams, servings, method and link, edit, log portions)
   - Let a home-cooked meal (e.g. a portion of mac and cheese) be saved once and re-logged without re-entering the ingredients.
   - Decide how a saved meal is built (ingredients with amounts, divided into portions, with calories and protein calculated per portion) and where it is created and picked from in the food log.
   - Decide what happens to past logs if a saved meal is edited later.
4. ✅ **Food log: barcode scanning** (done: scan or type a barcode on Add food and on recipe ingredients; looks up Open Food Facts; unknown barcodes are entered by hand and remembered)
   - Still open: decide whether to track more than protein and calories (e.g. carbs, fat, fibre, sugar, salt), now that scanned products provide them, and how that shows on the dashboards.
5. **Yearly goals: adding new goals and how they show on other dashboards**
   - Decide how a new goal gets added to a year (where in the UI, what fields).
   - Decide how goals appear on the other dashboards (cards, progress, history).
   - Check that a goal added mid-year displays sensibly in past and current views.

6. **Year-in-review data (Spotify, Strava, Duolingo, etc.)**
   - Work out how to add yearly summaries from external services so they can be compared year to year.
   - Decide per service: manual entry, file import (e.g. Spotify data export), or API.
   - Decide where it shows (likely alongside the yearly summaries/goals, so it ties in with item 5).

7. **Multi-user login (last, after item 5)**
   - Build a login system so other people can have their own tracking app with their own data.
   - Start with a test user to see what it looks like: a blank account with none of the current personal goals, so a new user sets up their own.
   - Depends on item 5: goals must be addable and display sensibly before a blank account can be personalised.
   - Decide how existing data is tied to a user (adding a user to each table, and assigning the current data to the main account) and how the CSV import works per user.
8. **Off-server database backup**
   - Send a copy of the daily backup to cloud storage away from the VPS, so losing the server or its disk doesn't lose the data. Today the backup sits on the same volume as the database.
   - Decide where it goes (e.g. an S3-compatible bucket, Google Drive, Dropbox, or another machine), and how the app authenticates (keep credentials in env vars, never in the repo).
   - Decide how many copies to keep off-server, and whether to encrypt the file before it leaves the VPS since it holds personal health data.
   - Show the last successful upload in Settings > Backup, and test restoring from the off-server copy.
## Suggested (agreed, to look at tomorrow)

- **Tests**: add server tests for goal handling once item 5 is decided (`npm test --workspace=server`). The CSV import has tests.
