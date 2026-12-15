# Tracker: To-do log

Last updated: 15 Dec 2026. Workout/weights import is done (live DB). Docker build fixes are done (chunk size, npm deprecations, Vite `__dirname`, arm64 dropped).

## Open

1. **Yearly goals: adding new goals and how they show on other dashboards**
   - Decide how a new goal gets added to a year (where in the UI, what fields).
   - Decide how goals appear on the other dashboards (cards, progress, history).
   - Check that a goal added mid-year displays sensibly in past and current views.

2. **Year-in-review data (Spotify, Strava, Duolingo, etc.)**
   - Work out how to add yearly summaries from external services so they can be compared year to year.
   - Decide per service: manual entry, file import (e.g. Spotify data export), or API.
   - Decide where it shows (likely alongside the yearly summaries/goals, so it ties in with item 1).

3. **Load the data into the production site via CSV**
   - Done: standard CSV import, one format per habit (Add past data > Import a file). The export writes the same 8 files, so an export imports straight back. Tested on a copy of the live DB: every file re-imports in full, except a second "Outlive" audiobook entry, which is skipped as a duplicate title (decide whether it is a re-listen or a duplicate).
   - To do: deploy, then export from the local site and import each of the 8 files on production. Use "Check before importing" first. Rows already on production are skipped.
   - Not covered by the import (set up again by hand on production): goal targets, workout programmes, custom goals, settings.
   - After uploading, check the data in the deployed app (workout sets: 3,127 rows, 123 days).
## Suggested (agreed, to look at tomorrow)

- **Confusing DB path default**: `.env.example` and the code default point at `data/`, while the real setup uses `Application Support/tracker-data`. Align them or document it in the README, so imports and scripts target the right file.
- **Tests**: add server tests for goal handling (`npm test --workspace=server`). The CSV import has tests.
- **README**: update the "What's tracked" section once goals and the import exist.
