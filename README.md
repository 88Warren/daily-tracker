# Tracker

Personal health tracker for food, hydration, exercise, alcohol, workouts, body metrics, and reading.

## Stack

- **Frontend**: Vite-served HTML, CSS, and JavaScript
- **Backend**: Node.js + Express + TypeScript
- **Database**: SQLite (via `better-sqlite3`), including daily tracker entries
- **CI/CD**: GitHub Actions → Docker Hub → Helm chart → Kubernetes (k3s)

---

## Local development

### Prerequisites

- Node.js 22+
- npm 11+

### Setup

```bash
npm install
cp server/.env.example server/.env
# defaults in .env work for local dev
```

### Where the database lives

The server stores everything in one SQLite file, `tracker.db`, in the folder set by `DB_PATH` in `server/.env`.

- The default (`DB_PATH=../data`, and the code's fallback) is the repo's `data/` folder. It is fine for trying the app out.
- This setup keeps the live database outside the repo, so it is not synced or committed: `DB_PATH=/Users/<you>/Library/Application Support/tracker-data`. Check `server/.env` before running any script against the database.
- In Docker the path is `/data` (set in the `Dockerfile`), mounted as a volume on the VPS.
- Tests never touch either: `server/jest.setup.js` points them at a throwaway temp folder.

### Run

```bash
npm run dev
```

Starts the Express server on `:3001` and the Vite client on `:3000`. Open http://localhost:3000.

### Tests

```bash
npm test --workspace=server
```

---

## Sign-in and extra users

Sign-in uses Google or a passkey (fingerprint, face or device PIN). No passwords are stored. It is off until `AUTH_ENABLED=true`, so local development works as before.

- **You (the owner):** the Google account in `OWNER_EMAIL` opens the original `tracker.db`. Nothing about your data changes.
- **Everyone else:** registers on `/register` and gets their own blank database at `<DB_PATH>/users/<id>.db`, with no goals, targets or cards. They build their own from Settings. Only emails in `ALLOWED_EMAILS` can register, unless `ALLOW_OPEN_REGISTRATION=true`.
- **Blank means blank:** a new account has no built-in goals, targets, programmes or exercises. Food, water and workouts are optional trackers, off until switched on in Settings > Trackers (water has no goal unless one is set). History and Year only show charts the account has data for, plus its own daily and weekly goals. Your own goals can be daily, weekly, monthly or yearly. Past entries for them can be added one at a time or imported from a CSV (`date, goal, value`) under History > Add past data. The original account sees everything it did before.
- **Built-in trackers for new accounts:** some suggestions in Add goal are already built out as their own cards: Run, Walk, Lift weights, Press-ups, Read books, Listen to audiobooks, Less alcohol, Drink water, Calorie intake and Protein. Choosing one switches those cards on for that account and sets its goals (listed under Settings > Your trackers, where they can be edited or removed). Every other suggestion becomes a plain goal card. Each can also have a reminder (a time and weekdays), skipped once that day's run, drinks, water and so on are logged. They are defined in `server/src/utils/builtinGoals.ts`.
- **Accounts:** kept in `<DB_PATH>/auth.db` (email, Google id, passkey public keys, sessions). Back it up with the rest of `DB_PATH`.
- **Fingerprint:** after signing in with Google, add it on each device in Settings > Account. The login page then offers "Sign in with fingerprint". Passkeys only work on the hostname in `APP_ORIGIN` (https, or localhost).
- **Profile:** `/profile` shows your email, with Change email (sign in with the new Google account to prove it is yours; your data stays with your profile), fingerprint sign-in, and Sign out. The owner also manages the list of who can register there. Garmin is for the owner's account only. Apple Health is for every account.
- **Try it locally:** run `npm run dev:login`. It starts the app with sign-in on, a throwaway database in `data/login-test` (your real data is not touched) and a "sign in as any email" box on the login page. Use `owner@test.local` to see the owner view and any other address to see a blank account. Delete `data/login-test` to start again.
- **Setup:** in the Google Cloud console, add `<APP_ORIGIN>/api/auth/google/callback` to the OAuth client's redirect URIs, then set the variables in `server/.env.example`. With sign-in on, basic auth is no longer used.
- **Per user:** the daily automatic backup covers every account (see Backups). The Garmin schedule is for the owner only. Push reminders run for every account (see below).
- **Goal types and reminders:** a goal can be a count, yes/no or amount, either to reach or to stay under ("less coffee"), or a quit goal (days since you stopped, with your best run), a mood (1 to 5 a day) or body weight (follows the weight you log, so it also feeds History). Any goal can have a reminder at a time you choose, on chosen weekdays (daily and weekly goals) or a day of the month. A weekly goal can be broken down into a daily goal, and a monthly goal into weekly and daily ones: you log the shortest goal and the longer ones add it up. Reminders are skipped once the goal is done, and arrive on devices with notifications turned on in Settings. The built-in reminders (press-ups, food, water...) stay with the original account.

## Backups

While the server runs it backs up each database once a day, and 10 seconds after start-up for any that has no backup or one over a day old. Each goes to its own file inside the database folder (`/data/backups` in Docker):

- the owner's `tracker.db` to `backups/tracker-backup.db`
- each other user's `users/<id>.db` to `backups/users/<id>/tracker-backup.db`
- the accounts database `auth.db` (emails, Google ids, passkeys and sessions) to `backups/auth-backup.db`, once sign-in has created it

They run one after another, and a failed one is logged without stopping the rest. Each backup is built in a temporary file, checked with SQLite's integrity check, then moved over the old one, so there is only ever one backup file and a failed run leaves the last good one in place. It is about the size of the database, under 1 MB at the moment.

Settings > Backup shows when it last ran, can back up straight away, and downloads the backup as a `.db` file.

The backup sits on the same volume as the database. It protects against bad data and corruption, not against losing the server, so download a copy now and then and keep it somewhere else.

To restore: stop the app, copy the backup file over the database it came from (`tracker.db`, `users/<id>.db` or `auth.db`), delete that database's `-wal` and `-shm` files if they exist, then start the app. Each user sees and downloads only their own backup in Settings > Backup.

---

## Colour

Settings > Appearance > **Colour** changes the accent colour (buttons, progress rings, highlights) from gold to rose, coral, green, teal, blue or purple. Gold is the default. The last round swatch (a colour wheel until used) opens the device's colour picker for any colour you like. It is saved as `accent_custom` (`#RRGGBB`). A very light or very dark pick is nudged lighter or darker, keeping its hue, so the dark text on buttons, the rings and the highlighted text stay readable. It is saved per account, so every account, the original one included, picks its own, and it works in light and dark mode. The colours are in `client/src/styles/tokens.css` and the list in `client/src/utils/accents.ts`. To add a quick colour, add it to both, and to the allowed list in `server/src/routes/settings.ts`; a test checks the styles exist for each.

## Units

Settings > Appearance has **Distance** (miles or kilometres) and **Weight** (kg, lb, or stone and pounds), saved per account. A new account starts on km and kg; the original account stays on miles and kg until changed.

- **Stored data never changes.** Distances are stored in km and weights in kg. The run and walk goal targets and totals are kept in miles on the server, as before. The setting only changes what is shown and what you type in, so switching back and forth is safe.
- **Where it applies:** run and walk cards on Today, the weekly run and walk goals, yearly distance goals, History charts and goal bars, Add past data (forms and pasted notes), Settings targets and Add goal, body weight cards and charts, body weight goals, gym lifts in the workout builder and History, and the Year in review.
- **Lifts** use kg, or lb for anyone on lb or stone (stone is not used for lifting).
- **Pasted notes** read a unit if one is written ("62.1kg", "137lb", "9st 11lb", "5km", "3.1mi") and use the chosen unit for a bare number.
- **Not converted:** CSV import and export keep their fixed units (km and kg, named in the column headers), so old files still import. Drinks stay in ml, pints and UK units. Your own amount goals keep the unit you typed for them; a suggested distance goal ("Cycle 20 miles") is offered in km to someone using km. Garmin and Apple Health are converted to km when they arrive.

## Count and amount goals

A goal type for things you do in sessions, where each session takes a different amount: yoga, swimming, a workout. Pick **Count and amount** when adding a goal, or choose a suggestion such as Yoga, Work out or Swim.

- **Targets:** a number of sessions and a total amount over one timescale (day, week, month or year). For example, 3 sessions and 90 minutes a week. The goal is met when both are reached.
- **Logging:** type how much this session was and tap **Add session**. Each session keeps its own amount. **Undo last session** removes the latest one of the day. Past sessions can be added in Add past data.
- **Where it shows:** a card with two progress bars on Today, Week or Month, depending on the timescale. Daily goals also show a week total on the Week page. History and the Year page chart the sessions and the amount.
- **Which types a suggestion offers:** body weight and mood suggestions only offer their own type. Quit and reduce goals offer count, amount, yes/no and quit. Everything else offers count, amount, count and amount, and yes/no. A goal made from scratch offers those four, with quit, mood and body weight under "More types".
- **Details with each session (optional):** when you add or edit the goal you can ask for a note and up to two drop-down choices with options you set, such as "Location: Home, Contrast centre, Lake". An extra box on Add session, "times", is for rounds: 3 rounds counts as 3 sessions, and the total amount goes in the amount box. Today's sessions are listed on the card with their details, and each can be removed. History (any range, including a year) lists the sessions with their details and shows how often each option was used.
- **Limits:** a count and amount goal can't be changed to another type later, can't be a limit to stay under, and can't be filled in by or fill in another goal.
- **Where it is stored:** `custom_goals` (with `amount_target` and `amount_unit`) and `custom_goal_sessions`, one row per session. The export has `custom_goal_sessions.csv` (with times, note and choices), and `custom_goals.csv` carries the amount target, unit and extras. Databases made before this are rebuilt once on start-up, so back up before deploying.

## Goals filled in by the watch

An amount goal can be filled in by Garmin instead of typed in: **Steps** (a day's total) or **Sleep** (hours a night). It is offered under "Filled in by" when adding or editing an amount goal, once the watch is connected or has synced (see "Garmin"). The Steps and Sleep suggestions pick it automatically.

- **The watch wins for the day.** Any day Garmin has synced uses its figure, and anything typed in for that day is ignored. Days it has not synced use what you typed, so a missed sync does not leave a gap. Choosing "Nothing, I log it myself" goes back to typed entry, and nothing typed in is lost.
- **Periods:** works for daily, weekly, monthly and yearly goals. Weekly, monthly and yearly goals add up the days, so a weekly sleep goal is total hours.
- **Cards:** a goal fed by the watch says "from Garmin steps" and hides the typing box once today's figure is in.
- **History, Year in review and reminders** use the same figures.
- **Runs and walks** are not a source here. Use a Run, Walk or Run or walk goal (see "Run and walk goals"), which counts typed-in, Garmin and Apple Health entries together.
- **Apple Health** steps and sleep are not brought in yet (see "Apple Health"). When they are, they can be added as sources the same way.
- **Where it is stored:** `source` on `custom_goals`; the figures come from `daily_wellness`. Only amount goals can use a source.

## Run and walk goals

Add one from **Settings > Your goals > Add goal > Fitness** ("Run", "Walk" or "Run or walk"). These are separate from the built-in Run and Walk goals, which are not changed.

- **Targets:** a goal has one or more targets. Each is a distance or a number of sessions, over its own day, week, month or year. For example, 3 sessions a week and 20 km a month. Use each measure only once for the same timescale.
- **Met:** a goal is met only when every one of its targets is met.
- **What counts:** the activities you pick (runs, walks or both). Typed-in, Garmin and Apple Health entries all count, and an entry linked between them counts once. A session is any logged run or walk, whatever its time or distance, unless you set a minimum distance or time on the goal.
- **Where it shows:** a card on Today, Week and Month for the targets of that timescale (yearly targets show on the Month page). Each target has a bar chart on History and the Year page, with how many weeks, months or days met it. The Year in review lists how many periods each target was met.
- **Goals added part-way through:** days, weeks and months that ended before the goal was made are not counted as missed.
- **Reminders:** optional time and weekdays. No reminder is sent once every target is met or a run or walk is logged that day.
- **Units:** distances are stored in km and shown in your miles or km setting.
- **Where it is stored:** `fitness_goals` and `fitness_goal_measures`; the API is `/api/fitness-goals`.

## Year in review

`/review` (linked from the Year view) shows a year at a glance and can play it as a story, like Spotify Wrapped. Pick the year with the arrows; the current year shows "so far".

- **From your own logs:** distance run and walked, days active, fastest 5K, weights sessions and total lifted, press-ups and water, alcohol units against your goal and drink-free days, average calories and protein, books finished, parkruns and weight change, your run and walk goals, and every goal of your own (see below). Numbers are compared with the year before when it has data.
- **Your goals:** one section lists each of your own goals. A daily, weekly or monthly goal shows its total and how many days, weeks or months met the target (or stayed under the limit). A yearly goal shows its total and whether it was met. A count and amount goal is met in a period only when both are reached. Quit goals show the days and best run, mood shows the average, and body weight shows the start and end weight. Days, weeks and months before the goal was made are not counted, and one still running counts once it is met or a limit is passed.
- **From other apps:** type in the numbers from Spotify, Strava and Duolingo's own year-in-review (or any highlights under "Other") with Add or Edit. They are stored per year and sit alongside your own, with the same comparison against last year's numbers when you have entered both.
- **Import and export:** these numbers are in the export as `year_in_review.csv` (columns `year, service, field, value`) and import back from History > Add past data. A service already filled in for a year is left as it is.

---

## Garmin

Settings > Garmin brings runs and walks from your Garmin watch into the app, using [Garmin's Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api), which is free and gives read-only access to your own data. It is used instead of Strava, whose API now needs a paid Strava subscription.

- **Connect:** create a key on the Personal API Key page in Garmin Connect on the web, choose how long it lasts (30, 90, 180 days or a year), tell the app the same, and paste it in. The key is checked with Garmin, then kept in the database (read-only access to your Garmin data, so it is also in the backup you download). It is never sent back to the browser.
- **Preview and import:** pick how far back to look, preview what would change, then import. After that the app checks every hour and picks up anything from the last 7 days.
- **No duplicates:** each activity keeps its Garmin id. A run or walk already in the app on the same day with about the same distance (from the CSV import or typed in) is linked to the Garmin activity instead of added again, and only a missing time is filled in. An activity you delete in the app stays deleted.
- **Only runs and walks** are brought in, with distance and time. Other sports are ignored.
- **Steps and sleep** come in with every sync (same key, same hourly check, looking back the same number of days). Steps are the daily total with Garmin's step goal; sleep is the night's total time, score, and deep and REM time, filed under the day you woke up. Garmin limits how far one request can reach, so the app asks a week at a time. Both show as cards on Today (hide them in Settings) once something has synced. If steps or sleep can't be fetched, runs and walks still import and the message says which failed.
- **Goals and views:** set Steps (a day) and Sleep (hours a night) under Settings > Built-in targets and cards > Daily. Without a steps goal, Garmin's own step goal for the day is used. Today shows rings against the goals; the Week page has Steps this week (total, average a day, days the goal was met) and Sleep this week (average a night, nights the goal was met); History has a steps chart (an average a day in each bar) and a sleep chart in hours. Days with nothing synced are left out of averages rather than counted as 0.
- **Today's steps** are whatever Garmin has at the last sync, so they lag behind your watch until the watch has synced to the phone and the hourly check has run.
- **When the key expires** (Garmin emails you about a week before), the sync stops and Settings says so. You also get a notification once a day while it is stuck. Make a new key and paste it in; nothing already imported is touched.
- **Check it first:** Garmin's response fields could not be checked against a real account when this was built (this includes steps and sleep), so use Preview on the first connection and compare it with Garmin Connect before importing.

---

## Apple Health
Settings > Apple Health brings runs and walks from your Apple Watch or iPhone into the app. Apple Health has no online API and the data stays on the phone, so a web app cannot read it. The [Health Auto Export](https://help.healthyapps.dev/en/health-auto-export/automations/rest-api/) iPhone app reads it and sends workouts to the server.
- **Connect:** in Settings > Apple Health make a token (shown once; only a hash is kept). In Health Auto Export create an automation with REST API, JSON, Data Type Workouts and Export Version 2. Set the URL to `https://<your address>/api/apple-health/ingest` and add the header `Authorization: Bearer <token>`. Turn off Include Route Data and Include Workout Metrics to keep requests small (the server accepts up to 2 MB). Tap Run Now to test, and use Manual Upload in the app for older runs.
- **The phone sends, the server doesn't fetch:** runs arrive only when the phone is unlocked and Health Auto Export is allowed to refresh in the background, so they can be late. Its automations may need a paid upgrade.
- **Same rules as Garmin:** only runs and walks with a distance are used. A run already in the app on the same day with about the same distance is linked, not added again, and a deleted activity stays deleted. A run already in from Garmin is skipped, and a Garmin sync links to a run that came from Apple Health, so a watch and a phone do not add it twice.
- **Every account** has its own token in its own Settings. The token says whose runs these are, so they go into that account's own tracker only. The token is the only thing protecting the ingest address, so make a new one if it leaks. A new token replaces the account's old one, and the old one stops working. (Garmin is still for the original account only.)
- **Not checked on a real phone:** the request format comes from Health Auto Export's documentation. Run Now, then read the message under Settings > Apple Health.
---
## Notifications

The app can send push notifications to your phone to remind you to log things. Each reminder is sent once a day at its time, and only if that thing is not already logged:

| Reminder | Default time | Counts as done |
|---|---|---|
| Press-ups | 10:30 | press-ups reach your daily target |
| Exercise | 12:30 | a run, walk or other activity, a weights session, or any logged workout sets |
| Food | 17:30 | any food entry, or the day saved |
| Water | 18:45 | any water logged (it opens the Food page, where water is logged) |
| Alcohol | 21:00 | a drink, a drink-free day, or units entered |

Settings > Notifications turns each on or off and changes its time. If two are set to the same time they are sent a minute apart. A reminder that could not be delivered is tried again for up to two hours.

To set it up:
1. Generate keys: `npm run vapid-keys --workspace=server`.
2. Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (`mailto:you@example.com`) in the server's environment (`server/.env` locally; the secrets for the deployment in production), then restart the server. Until both keys are set, reminders stay off.
3. Open the app on your phone, go to Settings > Notifications and turn them on for that device. Push needs HTTPS (so the live site, not a plain `http://` address on your network) and the phone's permission.

The times are in the time zone of the phone that last saved them. The service worker (`client/public/sw.js`) only shows notifications; it does no caching.

---

## What's tracked

The five bottom tabs provide daily food, water, press-ups, alcohol, and activity logging; a configurable four-day workout plan and set log; body-weight and body-fat trends; monthly/yearly summaries; and a book/audiobook list.

Past data can be added one entry at a time, pasted from notes, or imported from CSV files (History > Add past data > Import a file). There is one standard CSV format per habit:

| Habit | Columns |
|---|---|
| Running and walking | `date, type, miles` or `km`, `time` (optional, e.g. `25:57`; feeds the 5K times chart) |
| Books | `title, author, finish_date, format` (Book or Audiobook) |
| Drink-free days | `date` |
| Alcoholic drinks | `date, units, kcal` (kcal is optional; one drink per row) |
| Body metrics | `date, weight_kg, body_fat_pct` |
| Parkruns | `date, type, event, time` (type is Trelai or Tourist) |
| Weights sessions | `date` |
| Workout sets | `date, exercise, kg, reps` (blank kg is bodyweight) |
| Year in review | `year, service, field, value` (service is spotify, strava, duolingo or other; a field of lines such as top artists holds one per line in its cell; a service already filled in for that year is left as it is) |
| Meals and recipes | `type, name, servings, ingredient, amount, unit, kcal, protein_g, method, link` (one row per ingredient; type is meal or recipe; unit is g, ml or each; kcal and protein_g are per 100 g or 100 ml, or per item for each; one already in the app is left as it is) |

Dates can be `2026-06-29` or `29/06/2026`. A file saved by a spreadsheet set to US English (`12/31/2026`) is detected from its dates and read month first; a file mixing both styles is refused. Rows already in the app are skipped, so a file can be imported twice safely. For running and walking there is also a "Replace what the app has on the same days" option: for each date and type in the file, the app's entries are swapped for the file's (for example a precise Strava export over rounded entries). Other days are not changed. The export on the Settings page (a zip of CSVs) writes these 10 files in the same format, so an export from one copy of the app imports straight into another.

Adding an alcoholic drink has a quantity (2 pints adds 2 separate drinks) and remembers each drink's name, size, strength and calories, so typing the start of a name suggests it, as in the food log. Calories are estimated from the alcohol until you type your own figure, and a drink's calories are added to the day's calories on the Today page and the Food page. Drinks logged before this had no calories recorded and count as 0.

Food has three tabs: Today, Meals and Recipes. Water is logged on the Today tab, with the food, and is locked when you save the day. A meal or recipe is a list of ingredients (grams, millilitres, or items such as 1 egg) with the servings it makes, and optionally a method and a link. Logging it adds one line to the day with the calories and protein copied at that moment, so editing it later never changes a day already logged. The export includes them as `meals_and_recipes.csv`, and the same file imports back (see the table above).

Each food on the Today tab has calories and protein, and optionally **fat and carbs** in grams. A scanned or searched product fills all four from its values per 100 g, and they follow the quantity. The day's total shows fat and carbs from the foods that have them; foods logged before fat and carbs were tracked, and logged meals and recipes (which have calories and protein only), are left out of those two totals rather than counted as 0. The export's `food_entries.csv` and `food_library.csv` have `fat_g` and `carbs_g` columns, empty when not recorded.

Add food and the ingredient rows have a barcode scan. Products are looked up in the [Open Food Facts](https://world.openfoodfacts.org) database through the server. A barcode you enter by hand is remembered, and so are corrections to a found product; your saved version is used before Open Food Facts on the next scan. The camera reader uses the browser's built-in `BarcodeDetector` (Chrome on Android). Browsers without it, and any browser on a page that is not HTTPS (apart from localhost), can type the barcode number instead.

Add food and the ingredient rows also have **Search foods**, for when there is no barcode. It shows products you have saved before (from a scan or an earlier search) first, then [Open Food Facts](https://world.openfoodfacts.org) results through the server, using its full-text search ([search-a-licious](https://search.openfoodfacts.org)). UK products are searched first, and the whole world only if that finds fewer than 4. Results without calories and protein are left out. Picking one fills the calories and protein per 100 g and offers its serving (for example "average slice (50g)"), 2 servings or 100 g, and the quantity can still be typed. The pick is remembered like any food you log, and a product with a barcode is also saved for the next scan. Open Food Facts allows about 10 searches a minute from one address, so the app searches when you press Search (not on every letter), caches each search for 10 minutes, and makes at most 8 online searches a minute; past that, or if Open Food Facts is down, only your saved products show. Its values are added by its users, so check them against the packet when you can.

Tracker data is stored in the server's SQLite database. The `/api/daily-log` endpoint reads all tracker records, and `PUT /api/daily-log/:key` saves a date, `settings`, or `books` record.

---

## Integrations

| Service | What it does | Status |
|---|---|---|
| Google Calendar | Shows today's/tomorrow's events | OAuth2 read-only |

Connect from the Settings page once credentials are configured in `.env`.

---

## CI/CD pipeline

The pipeline lives in `.github/workflows/deploy.yml` and triggers on a version tag push.

### How to release

```bash
git tag v1.0.0
git push origin v1.0.0
```

### What the pipeline does

1. **check** job — type-checks client + server, runs server tests, verifies the client builds
2. **deploy** job (only runs if check passes):
   - Builds a `linux/amd64` image and scans it with Trivy (blocks on CRITICAL CVEs)
   - Builds and pushes an `amd64` image to Docker Hub as `lmwcode/tracker:v1.x.x` and `:latest`
   - Fires a `repository_dispatch` event to the `lmw-recovery-helmchart` repo, passing the new version tag
   - The helm chart workflow picks up the event and runs `helm upgrade --set app.image.tag=v1.x.x` on the VPS
   - Health checks `https://tracker.lmwrecovery.co.uk/api/health`

### GitHub secrets required

Add these in **Settings → Secrets and variables → Actions**:

| Secret | Value |
|---|---|
| `DOCKER_USERNAME` | Docker Hub username (`lmwcode`) |
| `DOCKER_TOKEN` | Docker Hub access token (not your password) |
| `HELMCHART_DISPATCH_TOKEN` | GitHub fine-grained PAT — see below |

> **Note:** `VPS_HOST`, `VPS_USER`, and `VPS_SSH_KEY` are no longer needed in this repo. The VPS SSH credentials live only in the `lmw-recovery-helmchart` repo.

### HELMCHART_DISPATCH_TOKEN

This PAT allows the tracker workflow to trigger the helm chart workflow in the separate `lmw-recovery-helmchart` repo.

To create or replace it:

1. Go to GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens**
2. Set repository access to **`88Warren/lmw-recovery-helmchart`** only
3. Grant **Contents: Read and write** permission (this is what the `repository_dispatch` API requires — not Actions)
4. Add the token as `HELMCHART_DISPATCH_TOKEN` in this repo's secrets (Settings → Secrets and variables → Actions)

Dependabot is configured to open PRs weekly for npm and GitHub Actions updates.

---

## Deployment (Kubernetes / Helm)

The app runs on the same k3s cluster as lmw-recovery, served at `tracker.lmwrecovery.co.uk`. The Helm chart lives in the `lmw-recovery-helmchart` repo under `tracker/`.

### DNS

Add an A record in your DNS provider:

```
tracker.lmwrecovery.co.uk → <VPS IP>
```

cert-manager on the cluster will automatically issue a Let's Encrypt TLS certificate for the subdomain.

### First deploy (run once on the VPS)

```bash
# Create the namespace if it doesn't exist
kubectl get namespace lmw-recovery || kubectl create namespace lmw-recovery

# Create the secrets file (never commit this)
cat > /opt/lmwrecovery/lmwrecovery-helmcharts/tracker/secrets.prod.yaml << 'EOF'
secrets:
  basicAuthUser: "your_username"
  basicAuthPass: "your_password"
  googleClientId: "your_google_client_id"
  googleClientSecret: "your_google_client_secret"
EOF

# Deploy the chart
helm upgrade --install tracker-release \
  /opt/lmwrecovery/lmwrecovery-helmcharts/tracker \
  --namespace lmw-recovery \
  -f /opt/lmwrecovery/lmwrecovery-helmcharts/tracker/secrets.prod.yaml
```

After that, all deploys happen automatically on `git tag` push.

### Troubleshooting a failed deploy

If the helm chart workflow times out (`context deadline exceeded`), the pod is not becoming ready. Check on the VPS:

```bash
# Pod state
kubectl get pods -n lmw-recovery

# Why it's not ready
kubectl describe pod -n lmw-recovery -l app=tracker

# Crash logs
kubectl logs -n lmw-recovery -l app=tracker --previous
```

Common issues encountered during initial setup:

| Symptom | Cause | Fix |
|---|---|---|
| `Could not locate the bindings file` for `better-sqlite3` | `--ignore-scripts` in production `npm ci` skipped native addon build | Copy `node_modules` from build stage in Dockerfile instead of reinstalling |
| `gyp ERR! find Python` during Docker build | Alpine image missing Python/make/g++ needed by node-gyp | Add `RUN apk add --no-cache python3 make g++` to server-build stage |
| `Error: ts-jest` incompatible with TypeScript 7 | `ts-jest@29` only supports TypeScript `<7` | Install `typescript@6` as `@typescript/typescript6` alias and set `compiler` in jest config |
| `Option 'baseUrl' has been removed` | TypeScript 5.5+ dropped `baseUrl` | Remove `baseUrl`, prefix path mappings with `./` |
| `Cannot find module for side-effect import of .css` | Missing `vite-env.d.ts` | Add `/// <reference types="vite/client" />` to `src/vite-env.d.ts` |
| Startup probe returns 401 | Health check route registered after basic auth middleware | Move `/api/health` route to before `app.use(basicAuth(...))` |
| Wildcard route crashes on startup | Express 5 no longer accepts `'*'` as a route pattern | Change `app.get('*', ...)` to `app.get('*path', ...)` |

---

## Google Calendar callback URL

Update this in `secrets.prod.yaml` on the VPS and in the Google Cloud Console OAuth settings:

| Setting | Value |
|---|---|
| Authorised redirect URI | `https://tracker.lmwrecovery.co.uk/api/calendar/callback` |
