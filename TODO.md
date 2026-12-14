# Tracker: To-do log

Last updated: 13 Dec 2026. Workout/weights import is done (live DB).

## Open

1. **Yearly goals: adding new goals and how they show on other dashboards**
   - Decide how a new goal gets added to a year (where in the UI, what fields).
   - Decide how goals appear on the other dashboards (cards, progress, history).
   - Check that a goal added mid-year displays sensibly in past and current views.

2. **Year-in-review data (Spotify, Strava, Duolingo, etc.)**
   - Work out how to add yearly summaries from external services so they can be compared year to year.
   - Decide per service: manual entry, file import (e.g. Spotify data export), or API.
   - Decide where it shows (likely alongside the yearly summaries/goals, so it ties in with item 2).

3. **Move the DB from local to the VPS**
   - The live local DB is `~/Library/Application Support/tracker-data/tracker.db` (set by `DB_PATH` in `server/.env`), not `data/tracker.db`. `data/` is only the default from the code and `.env.example` (`../data`). Copy from the live path.
   - Decide the approach: one-off copy vs. an ongoing sync.
   - Check how the deployed app (Docker/Helm/k3s) stores its DB: `DB_PATH` in the container, the volume/PVC path and persistence.
   - Stop the local server and checkpoint the WAL before copying (`PRAGMA wal_checkpoint(TRUNCATE)`), or use `VACUUM INTO` to make a clean single-file copy. Do not copy only `tracker.db` while the `-wal` file holds data.
   - Back up the VPS copy first, then verify the data in the deployed app after the move (workout sets: 3,127 rows, 123 days).
   - The VPS app has its own DB, so it still holds whatever old data it had. The weights import has only been run locally.

4. **Docker build warning: large chunks (Vite)**
   - Warning during the client build: "Some chunks are larger than 500 kB after minification". The build still succeeds (`built in 1.08s`).
   - Options: code-split with dynamic `import()` (e.g. lazy-load pages with `React.lazy`), configure `build.rolldownOptions.output.codeSplitting`, or raise `build.chunkSizeWarningLimit`.
   - Check what is making the bundle large first (a chart or date library is a common cause).

5. **npm deprecation warnings during Docker build**
   - Server build (`npm ci --workspace=server`):
     - `inflight@1.0.6`: not supported, leaks memory.
     - `glob@7.2.3` and `glob@10.5.0`: old versions with known security vulnerabilities.
     - `node-domexception@1.0.0`: use the native `DOMException` instead.
   - Client build (`npm ci --workspace=client`):
     - `recharts@2.15.4`: 2.x is no longer maintained. Upgrade to v3 (see the migration guide: https://github.com/recharts/recharts/wiki/3.0-migration-guide). This is a direct dependency, and may also be behind the large chunk in item 5.
   - `inflight`, `glob` and `node-domexception` are likely transitive. Find the parents with `npm ls inflight glob node-domexception`, then update the parent package, or add an `overrides` entry in `package.json` if no update exists.

6. **Vite config warning: `__dirname`**
   - `vite.config.ts:9:25` uses `__dirname`, which is unsupported by `configLoader: 'native'` (planned to become the default in a future Vite major).
   - Fix: replace with `import.meta.dirname`.

7. **arm64 Docker build crashes under QEMU**
   - `linux/arm64 client-build` fails at `npm ci --workspace=client` with `qemu: uncaught target signal 4 (Illegal instruction)`.
   - This is an error, not a warning, and may fail the multi-arch build. Check whether the amd64 build completes and whether the arm64 image is needed (the VPS architecture decides this).
   - If arm64 is needed: try a newer QEMU/binfmt setup (`docker/setup-qemu-action`), pin the Node base image version, or build natively on an arm64 runner.
   - If not needed: drop `linux/arm64` from the build platforms.

## Suggested (agreed, to look at tomorrow)

- **Duplicate `node_modules.onedrive-bak` folders** exist in the root, `client/` and `server/`. They look like OneDrive sync conflicts. Confirm they can be deleted.
- **Stale DB copy in OneDrive**: `data/tracker.db` (plus `-wal`/`-shm` and `data/backup/`) is not the live DB, but it sits in a synced folder and now contains a copy of the weights import. The live DB is already outside OneDrive. Decide whether to delete or archive the `data/` copy so nothing reads it by mistake.
- **Confusing DB path default**: `.env.example` and the code default point at `data/`, while the real setup uses `Application Support/tracker-data`. Align them or document it in the README, so imports and scripts target the right file.
- **Import safety**: the weights import script (`data/import/import-weights.js`, takes `TRACKER_DB=<path>`) is idempotent and was tested with a dry run. The app's built-in importers (`/api/import/*`) should still get tests, and the weights log format could become a built-in importer.
- **Tests**: add server tests for the import and for goal handling (`npm test --workspace=server`).
- **README**: update the "What's tracked" section once goals and the import exist.
