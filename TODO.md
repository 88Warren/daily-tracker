# Tracker: To-do log

Last updated: 15 Dec 2026. All data is imported into production via the CSV import, including the Strava runs and walks (with run times, which feed the 5K times chart). Docker build fixes are done (chunk size, npm deprecations, Vite `__dirname`, arm64 dropped). README now documents the DB path and the CSV import formats. `npm run dev` waits for the API, so the startup proxy errors are gone.

## Open

1. ✅ **Alcohol logs: backfilling a missed day from the week dashboard** (done: Alcohol card on the Week page)
   - Add a way in the week dashboard to pick another day of the week and log or edit drinks for it.
   - Show what is already recorded for that day, plus its units and the week's running total, so nothing gets double-entered.
2. ✅ **Alcohol logs: month view shows nothing** (done: Alcohol card on the Month page)
   - Add alcohol to the month view (units per day, weekly and monthly totals, drink-free days).
   - Since drinking less is a yearly goal, decide how progress against it shows (e.g. units vs target, trend by month, drink-free day count) and whether it also feeds the yearly view from item 9.
3. ✅ **Workout page: some exercises only available as a superset (bug)** (done: every logged or programme exercise now shows in the list; Edit on the exercise list renames it and can count it in seconds)
   - Dead hang can only be added as part of a superset, not on its own. Find out how this happened (data, import, or add-exercise logic).
   - Check which other exercises behave the same way and fix them so they can be added on their own.
4. ✅ **Workout page: show last weight next to the rep range** (done: "Best: 35 kg × 6" on each slot, the heaviest weight logged)
   - In the day's workout, show the weight lifted last time for each exercise next to its rep range.
5. **Workout page: search exercises by body part**
   - Make exercises searchable by body part (e.g. "biceps") so a list comes up when adding to a workout.
   - Consider showing when each exercise was last done, so it's easy to pick one not done for a while.
6. **Database backups**
   - Set up a scheduled backup of the live `tracker.db` (on the VPS volume) to a separate location, so the imported history isn't a single copy.
   - Use SQLite's online backup (or `VACUUM INTO`) rather than copying the file while the app is running.
   - Decide the schedule, how many copies to keep, and where they go. Test restoring one.
   - Do this before multi-user login (item 11), when other people's data will be in the same database.
7. **Food log: saved meals**
   - Let a home-cooked meal (e.g. a portion of mac and cheese) be saved once and re-logged without re-entering the ingredients.
   - Decide how a saved meal is built (ingredients with amounts, divided into portions, with calories and protein calculated per portion) and where it is created and picked from in the food log.
   - Decide what happens to past logs if a saved meal is edited later.
8. **Food log: barcode scanning**
   - Add a barcode scan to the food log so products don't have to be entered by hand.
   - Decide the data source for product lookups (e.g. Open Food Facts) and what to do when a barcode isn't found (manual entry, then save it for next time).
   - Decide whether to track more than protein and calories (e.g. carbs, fat, fibre, sugar, salt) now that scanned products provide them, and how that shows on the dashboards.
9. **Yearly goals: adding new goals and how they show on other dashboards**
   - Decide how a new goal gets added to a year (where in the UI, what fields).
   - Decide how goals appear on the other dashboards (cards, progress, history).
   - Check that a goal added mid-year displays sensibly in past and current views.

10. **Year-in-review data (Spotify, Strava, Duolingo, etc.)**
   - Work out how to add yearly summaries from external services so they can be compared year to year.
   - Decide per service: manual entry, file import (e.g. Spotify data export), or API.
   - Decide where it shows (likely alongside the yearly summaries/goals, so it ties in with item 9).

11. **Multi-user login (last, after item 9)**
   - Build a login system so other people can have their own tracking app with their own data.
   - Start with a test user to see what it looks like: a blank account with none of the current personal goals, so a new user sets up their own.
   - Depends on item 9: goals must be addable and display sensibly before a blank account can be personalised.
   - Decide how existing data is tied to a user (adding a user to each table, and assigning the current data to the main account) and how the CSV import works per user.

## Suggested (agreed, to look at tomorrow)

- **Tests**: add server tests for goal handling once item 9 is decided (`npm test --workspace=server`). The CSV import has tests.
