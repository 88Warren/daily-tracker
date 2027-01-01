import Database from 'better-sqlite3'
import path from 'path'
import fs from 'fs'
import { AsyncLocalStorage } from 'async_hooks'
import { BLANK_USER_HIDDEN_CARDS } from './blankUser'


let db: Database.Database
// The database for the request being handled. Set by the auth middleware for signed-in users other
// than the owner. Outside a request (background jobs, tests) getDb() falls back to the owner's tracker.db.
const requestDb = new AsyncLocalStorage<{ db: Database.Database; userId: number }>()
const userDbs = new Map<number, Database.Database>()

/** The folder holding tracker.db. Read at call time: dotenv.config() runs after imports are evaluated. */
export function getDbDir(): string {
  return process.env.DB_PATH || path.join(__dirname, '../../../data')
}

/** Whether this user already has a database file. Reminders skip anyone who has never opened the app. */
export function userDbExists(userId: number): boolean {
  return userDbs.has(userId) || fs.existsSync(path.join(getDbDir(), 'users', `${userId}.db`))
}

/** Run fn with getDb() returning this database for everything it calls, including async work. */
export function runWithDb<T>(userId: number, fn: () => T): T {
  return requestDb.run({ db: getUserDb(userId), userId }, fn)
}
/** The id of the non-owner user this request belongs to, or null for the owner and background jobs. */
export function getRequestUserId(): number | null {
  return requestDb.getStore()?.userId ?? null
}

/** One database file per user, created empty on first use: <DB_PATH>/users/<id>.db */
export function getUserDb(userId: number): Database.Database {
  let udb = userDbs.get(userId)
  if (!udb) {
    const dir = path.join(getDbDir(), 'users')
    fs.mkdirSync(dir, { recursive: true })
    udb = new Database(path.join(dir, `${userId}.db`))
    udb.pragma('journal_mode = WAL')
    udb.pragma('foreign_keys = ON')
    initSchema(udb)
    seedBlankUser(udb)
    userDbs.set(userId, udb)
  }
  return udb
}

export function getDb(): Database.Database {
  const scoped = requestDb.getStore()
  if (scoped) return scoped.db
  if (!db) {
    const dbDir = getDbDir()
    fs.mkdirSync(dbDir, { recursive: true })
    db = new Database(path.join(dbDir, 'tracker.db'))
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
  }
  return db
}

/** Opens the owner's database (tracker.db), creates any missing tables and seeds the owner's defaults. */
export function initDb(): void {
  const db = getDb()
  initSchema(db)
  seedDefaultTargets(db)
  console.log('Database initialised')
}

/** A new user starts with nothing: no targets, no goals, and every built-in card hidden. */
function seedBlankUser(db: Database.Database): void {
  const seed = db.prepare('INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)')
  seed.run('theme', 'light')
  // Food, water and workouts are optional: they stay off until the user turns them on in Settings
  for (const key of ['track_food', 'track_water', 'track_workouts']) seed.run(key, '0')
  // New accounts show km and kg until changed in Settings (the original account keeps miles)
  seed.run('distance_unit', 'km')
  seed.run('weight_unit', 'kg')
  db.prepare("INSERT OR IGNORE INTO ui_layout (key, value) VALUES ('hidden', ?)")
    .run(JSON.stringify(BLANK_USER_HIDDEN_CARDS))
}

/** Creates and migrates every table. Safe to run again on an existing database. */
function initSchema(db: Database.Database): void {
  db.exec(`
    -- Daily habit logs: one row per habit per day
    CREATE TABLE IF NOT EXISTS habit_logs (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      date        TEXT NOT NULL,          -- ISO date: 2025-08-20
      habit_key   TEXT NOT NULL,          -- e.g. 'weights_session', 'drink_free', 'alcohol_units'
      value       REAL NOT NULL DEFAULT 1,
      note        TEXT,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(date, habit_key)
    );

    -- Yearly goal progress: running totals keyed by year + goal
    CREATE TABLE IF NOT EXISTS goal_entries (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      date        TEXT NOT NULL,          -- date the entry was logged
      year        INTEGER NOT NULL,
      goal_key    TEXT NOT NULL,          -- e.g. 'running_miles', 'tourist_parkrun', 'alcohol_units'
      value       REAL NOT NULL,          -- amount to add (can be negative to correct)
      note        TEXT,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Body metrics: weight and body fat
    CREATE TABLE IF NOT EXISTS body_metrics (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      date            TEXT NOT NULL UNIQUE,
      weight_kg       REAL,
      body_fat_pct    REAL,
      created_at      TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Complete daily-log entries keyed by date, plus settings and reading list.
    CREATE TABLE IF NOT EXISTS daily_log_data (
      entry_key   TEXT PRIMARY KEY,
      value       TEXT NOT NULL,
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Yearly goal targets (editable via settings)
    CREATE TABLE IF NOT EXISTS goal_targets (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      year        INTEGER NOT NULL,
      goal_key    TEXT NOT NULL,
      target      REAL NOT NULL,
      direction   TEXT NOT NULL DEFAULT 'above', -- 'above' = more is better, 'below' = less is better
      label       TEXT NOT NULL,
      unit        TEXT NOT NULL DEFAULT '',
      q1          REAL,
      q2          REAL,
      q3          REAL,
      q4          REAL,
      UNIQUE(year, goal_key)
    );

    -- Weekly goal targets
    CREATE TABLE IF NOT EXISTS weekly_goal_targets (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      year      INTEGER NOT NULL,
      goal_key  TEXT NOT NULL,
      target    REAL NOT NULL,
      label     TEXT NOT NULL,
      unit      TEXT NOT NULL DEFAULT '',
      UNIQUE(year, goal_key)
    );

    -- OAuth tokens for external integrations (Google Calendar)
    CREATE TABLE IF NOT EXISTS oauth_tokens (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      provider      TEXT NOT NULL UNIQUE,  -- 'google_calendar'
      access_token  TEXT NOT NULL,
      refresh_token TEXT,
      expires_at    INTEGER,               -- reserved for future use
      expiry_date   INTEGER,               -- unix ms (Google)
      athlete_name  TEXT,                  -- reserved for future use
      athlete_id    INTEGER,               -- reserved for future use
      email         TEXT,                  -- Google account email
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Food entries: individual food items logged per day
    CREATE TABLE IF NOT EXISTS food_entries (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      date        TEXT NOT NULL,
      name        TEXT NOT NULL,
      kcal        REAL NOT NULL DEFAULT 0,
      protein_g   REAL NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Drink entries: individual alcoholic drinks logged per day
    CREATE TABLE IF NOT EXISTS drink_entries (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      date        TEXT NOT NULL,
      name        TEXT NOT NULL,
      ml          REAL NOT NULL DEFAULT 0,
      abv         REAL NOT NULL DEFAULT 0,
      units       REAL NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Activity entries: runs, walks, etc. logged per day
    CREATE TABLE IF NOT EXISTS activity_entries (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      date        TEXT NOT NULL,
      type        TEXT NOT NULL,           -- 'Run', 'Walk', 'Weights', etc.
      km          REAL NOT NULL DEFAULT 0,
      minutes     REAL NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Workout sets: individual sets logged per day
    CREATE TABLE IF NOT EXISTS workout_sets (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      date        TEXT NOT NULL,
      exercise    TEXT NOT NULL,
      kg          REAL,                    -- null = bodyweight
      reps        INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Books: reading log
    CREATE TABLE IF NOT EXISTS books (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      title       TEXT NOT NULL,
      format      TEXT NOT NULL DEFAULT 'Book',  -- 'Book' | 'Audiobook'
      status      TEXT NOT NULL DEFAULT 'Reading', -- 'Reading' | 'Finished' | 'Dropped'
      started_at  TEXT,
      finished_at TEXT,
      sort_order  INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- App settings: kcal target, protein target, daily water/press-up targets, theme, etc.
    CREATE TABLE IF NOT EXISTS app_settings (
      key         TEXT PRIMARY KEY,
      value       TEXT NOT NULL,
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)

  // User-defined goals (daily / weekly / yearly) and their per-day logs.
  // Built-in goals (water, food, weights, runs, parkruns...) stay in their existing tables.
  db.exec(`
    CREATE TABLE IF NOT EXISTS custom_goals (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      period      TEXT NOT NULL CHECK (period IN ('day','week','month','year')),
      label       TEXT NOT NULL,
      unit        TEXT NOT NULL DEFAULT '',
      target      REAL NOT NULL DEFAULT 1,
      input_type  TEXT NOT NULL DEFAULT 'counter' CHECK (input_type IN ('counter','toggle','value','quit','mood','weight','both')),
      step        REAL NOT NULL DEFAULT 1,
      direction   TEXT NOT NULL DEFAULT 'above' CHECK (direction IN ('above','below')),
      display     TEXT NOT NULL DEFAULT 'ring' CHECK (display IN ('ring','bar','number')),
      rollup      INTEGER NOT NULL DEFAULT 1,           -- daily goals: show weekly total on the Week page
      fed_by_id   INTEGER REFERENCES custom_goals(id) ON DELETE SET NULL, -- yearly goals: sum of a daily/weekly goal
      q1 REAL, q2 REAL, q3 REAL, q4 REAL,
      sort_order  INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS custom_goal_logs (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      goal_id   INTEGER NOT NULL REFERENCES custom_goals(id) ON DELETE CASCADE,
      date      TEXT NOT NULL,
      value     REAL NOT NULL DEFAULT 0,
      UNIQUE(goal_id, date)
    );
    -- Goals that count sessions and add up an amount (yoga: 3 sessions and 90 minutes a week).
    -- Each session is one row with its own amount, because the amount differs every time.
    CREATE TABLE IF NOT EXISTS custom_goal_sessions (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      goal_id   INTEGER NOT NULL REFERENCES custom_goals(id) ON DELETE CASCADE,
      date      TEXT NOT NULL,
      amount    REAL NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_custom_goal_sessions ON custom_goal_sessions(goal_id, date);
  `)

  // Fitness goals: a run and/or walk goal with a distance target, a sessions target, or both, each over its own period.
  // Progress is worked out from activity_entries, so manual, Garmin and Apple Health entries all count.
  db.exec(`
    CREATE TABLE IF NOT EXISTS fitness_goals (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      label       TEXT NOT NULL,
      activities  TEXT NOT NULL,            -- 'Run', 'Walk' or 'Run,Walk'
      min_km      REAL,                     -- optional: a session only counts at this distance or more
      min_minutes REAL,                     -- optional: a session only counts at this time or more
      sort_order  INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS fitness_goal_measures (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      goal_id   INTEGER NOT NULL REFERENCES fitness_goals(id) ON DELETE CASCADE,
      measure   TEXT NOT NULL CHECK (measure IN ('distance','sessions')),
      period    TEXT NOT NULL CHECK (period IN ('day','week','month','year')),
      target    REAL NOT NULL,              -- distance in km
      UNIQUE(goal_id, measure, period)
    );
  `)
  for (const col of ['remind_time TEXT', 'remind_days TEXT']) {
    try { db.exec(`ALTER TABLE fitness_goals ADD COLUMN ${col}`) } catch { /* already exists */ }
  }
  // Dashboard layout: card order per page ('order:today' ...) and hidden card ids ('hidden'), stored as JSON.
  db.exec(`
    CREATE TABLE IF NOT EXISTS ui_layout (
      key        TEXT PRIMARY KEY,
      value      TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)


  // Migrate: add author column to books if it doesn't exist
  try { db.exec(`ALTER TABLE books ADD COLUMN author TEXT`) } catch { /* already exists */ }
  // Migrate: add grams_qty column to food_entries if it doesn't exist
  try { db.exec(`ALTER TABLE food_entries ADD COLUMN grams_qty REAL`) } catch { /* already exists */ }
  // Fat and carbs in grams. Empty means not recorded (entries from before they were tracked), not zero.
  try { db.exec(`ALTER TABLE food_entries ADD COLUMN fat_g REAL`) } catch { /* already exists */ }
  try { db.exec(`ALTER TABLE food_entries ADD COLUMN carbs_g REAL`) } catch { /* already exists */ }
  // Rows created by file imports carry a source so a re-import replaces them instead of duplicating
  // A yearly goal of your own can be stopped from a given year on; its logs are kept
  try { db.exec(`ALTER TABLE custom_goals ADD COLUMN stopped_year INTEGER`) } catch { /* already exists */ }
  // Quit goals (date stopped, best run), body weight goals (starting weight) and goal reminders
  for (const col of ['quit_since TEXT', 'best_days INTEGER NOT NULL DEFAULT 0', 'start_value REAL', 'remind_time TEXT', 'remind_days TEXT', 'amount_target REAL', "amount_unit TEXT NOT NULL DEFAULT ''", 'extras TEXT', 'source TEXT']) {
    try { db.exec(`ALTER TABLE custom_goals ADD COLUMN ${col}`) } catch { /* already exists */ }
  }
  upgradeCustomGoalsTable(db)
  // Details kept with each session of a count and amount goal: how many times (rounds), a note, and the choices made
  for (const col of ['times INTEGER NOT NULL DEFAULT 1', 'note TEXT', 'choices TEXT']) {
    try { db.exec(`ALTER TABLE custom_goal_sessions ADD COLUMN ${col}`) } catch { /* already exists */ }
  }
  try { db.exec(`ALTER TABLE activity_entries ADD COLUMN source TEXT`) } catch { /* already exists */ }
  try { db.exec(`ALTER TABLE drink_entries ADD COLUMN source TEXT`) } catch { /* already exists */ }
  try { db.exec(`ALTER TABLE workout_sets ADD COLUMN superset_with TEXT`) } catch { /* already exists */ }
  try { db.exec(`ALTER TABLE workout_sets ADD COLUMN source TEXT`) } catch { /* already exists */ }
  try { db.exec(`ALTER TABLE workout_sets ADD COLUMN single_leg INTEGER NOT NULL DEFAULT 0`) } catch { /* already exists */ }
  try { db.exec(`ALTER TABLE workout_sets ADD COLUMN superset_kg REAL`) } catch { /* already exists */ }
  try { db.exec(`ALTER TABLE workout_sets ADD COLUMN superset_reps INTEGER`) } catch { /* already exists */ }
  db.exec(`
    -- User-created exercises with their default sets/reps/starting weight
    CREATE TABLE IF NOT EXISTS custom_exercises (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
      sets        INTEGER NOT NULL DEFAULT 3,
      reps        INTEGER NOT NULL DEFAULT 10,
      kg          REAL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)
  // How an exercise is counted: 'reps' or 'seconds' (e.g. dead hangs)
  try { db.exec(`ALTER TABLE custom_exercises ADD COLUMN unit TEXT NOT NULL DEFAULT 'reps'`) } catch { /* already exists */ }
  db.exec(`
    -- Built-in exercises the user has renamed or removed from the list (the old name is hidden)
    CREATE TABLE IF NOT EXISTS hidden_exercises (
      name        TEXT PRIMARY KEY COLLATE NOCASE
    );
  `)
  db.exec(`
    -- Muscle groups the user has chosen for an exercise (comma separated, may be empty).
    -- Exercises with no row here fall back to a guess made from the name in the app.
    CREATE TABLE IF NOT EXISTS exercise_body_parts (
      name        TEXT PRIMARY KEY COLLATE NOCASE,
      parts       TEXT NOT NULL DEFAULT ''
    );
  `)
  db.exec(`
    -- Saved meals and recipes: ingredients with amounts, how many servings they make, optional method
    CREATE TABLE IF NOT EXISTS meals (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      kind        TEXT NOT NULL DEFAULT 'meal',      -- 'meal' | 'recipe'
      name        TEXT NOT NULL,
      servings    REAL NOT NULL DEFAULT 1,
      method      TEXT NOT NULL DEFAULT '',
      source_url  TEXT,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
    -- Amounts are in grams, millilitres or items ('each', e.g. 1 egg). Calories and protein are per
    -- 100 g or 100 ml, or per single item when the unit is 'each'.
    CREATE TABLE IF NOT EXISTS meal_ingredients (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      meal_id     INTEGER NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
      position    INTEGER NOT NULL DEFAULT 0,
      name        TEXT NOT NULL,
      amount      REAL NOT NULL,
      unit        TEXT NOT NULL DEFAULT 'g',
      kcal        REAL NOT NULL DEFAULT 0,
      protein     REAL NOT NULL DEFAULT 0
    );
    -- Remembered values for ingredients, used to pre-fill the next recipe
    CREATE TABLE IF NOT EXISTS ingredient_library (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
      unit        TEXT NOT NULL DEFAULT 'g',
      kcal        REAL NOT NULL DEFAULT 0,
      protein     REAL NOT NULL DEFAULT 0
    );
    -- Products looked up or entered by barcode, per 100 g (or 100 ml). Checked before the online database.
    CREATE TABLE IF NOT EXISTS scanned_products (
      barcode           TEXT PRIMARY KEY,
      name              TEXT NOT NULL,
      brand             TEXT,
      kcal_per_100g     REAL NOT NULL DEFAULT 0,
      protein_per_100g  REAL NOT NULL DEFAULT 0,
      serving_g         REAL,
      updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)

  // Fat and carbs per 100 g, when known
  try { db.exec(`ALTER TABLE scanned_products ADD COLUMN fat_per_100g REAL`) } catch { /* already exists */ }
  try { db.exec(`ALTER TABLE scanned_products ADD COLUMN carbs_per_100g REAL`) } catch { /* already exists */ }
  // Earlier versions stored grams only, with columns named for per-100g values
  const hasColumn = (table: string, col: string) =>
    (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).some((c) => c.name === col)
  if (hasColumn('meal_ingredients', 'grams')) {
    db.exec(`
      ALTER TABLE meal_ingredients RENAME COLUMN grams TO amount;
      ALTER TABLE meal_ingredients RENAME COLUMN kcal_per_100g TO kcal;
      ALTER TABLE meal_ingredients RENAME COLUMN protein_per_100g TO protein;
    `)
  }
  if (!hasColumn('meal_ingredients', 'unit')) db.exec(`ALTER TABLE meal_ingredients ADD COLUMN unit TEXT NOT NULL DEFAULT 'g'`)
  if (hasColumn('ingredient_library', 'kcal_per_100g')) {
    db.exec(`
      ALTER TABLE ingredient_library RENAME COLUMN kcal_per_100g TO kcal;
      ALTER TABLE ingredient_library RENAME COLUMN protein_per_100g TO protein;
    `)
  }
  if (!hasColumn('ingredient_library', 'unit')) db.exec(`ALTER TABLE ingredient_library ADD COLUMN unit TEXT NOT NULL DEFAULT 'g'`)
  db.exec(`
    -- Phones and browsers that have turned on push notifications
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint    TEXT PRIMARY KEY,
      p256dh      TEXT NOT NULL,
      auth        TEXT NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
    -- One reminder per kind: whether it is on and the time (HH:MM, in the saved time zone) it is sent
    CREATE TABLE IF NOT EXISTS reminder_prefs (
      kind        TEXT PRIMARY KEY,
      enabled     INTEGER NOT NULL DEFAULT 1,
      time        TEXT NOT NULL
    );
    -- Reminders for the built-in trackers a new account switches on (run, water, books...): a time, and weekdays (none means every day)
    CREATE TABLE IF NOT EXISTS builtin_reminders (
      feature_key TEXT PRIMARY KEY,
      time        TEXT NOT NULL,
      days        TEXT
    );
    -- A reminder is sent at most once a day per kind
    CREATE TABLE IF NOT EXISTS reminder_log (
      date        TEXT NOT NULL,
      kind        TEXT NOT NULL,
      sent_at     TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (date, kind)
    );
  `)
  db.exec(`
    -- Drinks you have logged before, so they can be picked again instead of typed
    CREATE TABLE IF NOT EXISTS saved_drinks (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
      ml          REAL NOT NULL,
      abv         REAL NOT NULL,
      kcal        REAL,
      last_used   TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)
  // Calories in one drink. Empty means none were recorded, which counts as 0 in the day's calories.
  try { db.exec(`ALTER TABLE drink_entries ADD COLUMN kcal REAL`) } catch { /* already exists */ }
  try { db.exec(`ALTER TABLE saved_drinks ADD COLUMN kcal REAL`) } catch { /* already exists */ }
  db.exec(`
    -- Year-in-review numbers from other services (Spotify, Strava, Duolingo...), typed in once a year
    CREATE TABLE IF NOT EXISTS year_reviews (
      year        INTEGER NOT NULL,
      service     TEXT NOT NULL,
      data        TEXT NOT NULL DEFAULT '{}',
      updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (year, service)
    );
  `)
  // An activity that came from a watch keeps its Garmin id so a later sync never adds it twice
  try { db.exec(`ALTER TABLE activity_entries ADD COLUMN external_id TEXT`) } catch { /* already exists */ }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_activity_external_id ON activity_entries(external_id) WHERE external_id IS NOT NULL`)
  db.exec(`
    -- The Garmin Connect Personal API key (read-only access to your own Garmin data) and how the last sync went
    CREATE TABLE IF NOT EXISTS garmin_connection (
      id                INTEGER PRIMARY KEY CHECK (id = 1),
      api_key           TEXT NOT NULL,
      key_expires_on    TEXT,
      access_token      TEXT,
      token_expires_at  INTEGER,
      last_sync_at      TEXT,
      last_status       TEXT NOT NULL DEFAULT 'new',   -- new | ok | key_invalid | error
      last_message      TEXT,
      alerted_on        TEXT,
      updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
    );
    -- Garmin activities you deleted in the app, so a sync does not bring them back
    CREATE TABLE IF NOT EXISTS ignored_activities (
      external_id TEXT PRIMARY KEY
    );
    -- Daily steps and last night's sleep from the watch (sleep is filed under the day you woke up)
    CREATE TABLE IF NOT EXISTS daily_wellness (
      date           TEXT PRIMARY KEY,
      steps          INTEGER,
      step_goal      INTEGER,
      sleep_minutes  INTEGER,
      sleep_score    INTEGER,
      deep_minutes   INTEGER,
      light_minutes  INTEGER,
      rem_minutes    INTEGER,
      awake_minutes  INTEGER,
      updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
    );
    -- The token the Health Auto Export app on the iPhone uses to send Apple Health workouts (only its hash is kept)
    CREATE TABLE IF NOT EXISTS apple_health_connection (
      id             INTEGER PRIMARY KEY CHECK (id = 1),
      token_hash     TEXT NOT NULL,
      last_sync_at   TEXT,
      last_status    TEXT NOT NULL DEFAULT 'new',   -- new | ok | error
      last_message   TEXT,
      updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)
  db.exec(`
    -- Training programmes: a named list of days, each with exercise slots (days stored as JSON)
    CREATE TABLE IF NOT EXISTS workout_programmes (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL,
      days        TEXT NOT NULL DEFAULT '[]',
      active      INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)
  db.exec(`
    -- Per-day workout notes and saved (confirmed) state, like food_days
    CREATE TABLE IF NOT EXISTS workout_days (
      date          TEXT PRIMARY KEY,
      note          TEXT,
      confirmed_at  TEXT
    );
  `)

  db.exec(`
    -- Workouts that are not weights: classes, circuits, Hyrox, a DVD at home and so on.
    -- Each can hold circuit rows (a round or station with its time).
    CREATE TABLE IF NOT EXISTS workout_sessions (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      date        TEXT NOT NULL,
      kind        TEXT NOT NULL,
      name        TEXT NOT NULL DEFAULT '',   -- e.g. "Insanity: Cardio Challenge", "Tuesday spin"
      minutes     REAL,
      avg_hr      INTEGER,
      max_hr      INTEGER,
      feeling     INTEGER,                    -- 1 (rough) to 5 (great)
      note        TEXT,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_workout_sessions_date ON workout_sessions(date);
    CREATE TABLE IF NOT EXISTS workout_session_parts (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id  INTEGER NOT NULL REFERENCES workout_sessions(id) ON DELETE CASCADE,
      position    INTEGER NOT NULL DEFAULT 0,
      label       TEXT NOT NULL,
      seconds     INTEGER,
      detail      TEXT
    );
  `)
  // Where a session came from (apple_health or garmin) and the id there, so a sync does not add it twice
  try { db.exec(`ALTER TABLE workout_sessions ADD COLUMN source TEXT`) } catch { /* already exists */ }
  try { db.exec(`ALTER TABLE workout_sessions ADD COLUMN external_id TEXT`) } catch { /* already exists */ }
  // Food library: remembered values used to pre-fill a food on any day.
  // Separate from food_entries so editing it never changes a logged day.
  db.exec(`
    CREATE TABLE IF NOT EXISTS food_library (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
      grams_qty   REAL,
      kcal        REAL NOT NULL DEFAULT 0,
      protein_g   REAL NOT NULL DEFAULT 0,
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Days the user has confirmed (saved) on the Food page
    CREATE TABLE IF NOT EXISTS food_days (
      date          TEXT PRIMARY KEY,
      confirmed_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)

  try { db.exec(`ALTER TABLE food_library ADD COLUMN fat_g REAL`) } catch { /* already exists */ }
  try { db.exec(`ALTER TABLE food_library ADD COLUMN carbs_g REAL`) } catch { /* already exists */ }

  // Seed the library once from existing entries (latest entry per name wins)
  const libraryCount = (db.prepare('SELECT COUNT(*) AS n FROM food_library').get() as { n: number }).n
  if (libraryCount === 0) {
    db.exec(`
      INSERT OR IGNORE INTO food_library (name, grams_qty, kcal, protein_g)
      SELECT name, grams_qty, kcal, protein_g FROM food_entries
      WHERE id IN (SELECT MAX(id) FROM food_entries GROUP BY name COLLATE NOCASE)
    `)
  }

}

/**
 * Older databases only allow day, week and year in custom_goals.period and counter, toggle and value in
 * custom_goals.input_type. SQLite cannot change a CHECK in place, so the table is rebuilt once with its
 * rows kept. Foreign keys are switched off while it is swapped, otherwise dropping the old table would
 * delete every goal log through ON DELETE CASCADE.
 */
function upgradeCustomGoalsTable(db: Database.Database): void {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'custom_goals'").get() as { sql: string } | undefined
  if (!row) return
  const oldPeriod = "CHECK (period IN ('day','week','year'))"
  const oldType = "CHECK (input_type IN ('counter','toggle','value'))"
  // Count-and-amount goals came later: the type list needs 'both'
  const noBoth = "CHECK (input_type IN ('counter','toggle','value','quit','mood','weight'))"
  if (!row.sql.includes(oldPeriod) && !row.sql.includes(oldType) && !row.sql.includes(noBoth)) return // already current, or not a shape we know: leave it alone
  const next = row.sql
    .replace(oldPeriod, "CHECK (period IN ('day','week','month','year'))")
    .replace(oldType, noBoth)
    .replace(noBoth, "CHECK (input_type IN ('counter','toggle','value','quit','mood','weight','both'))")
    .replace(/CREATE TABLE (IF NOT EXISTS )?"?custom_goals"?/, 'CREATE TABLE custom_goals_new')
  db.pragma('foreign_keys = OFF')
  try {
    db.transaction(() => {
      db.exec('DROP TABLE IF EXISTS custom_goals_new')
      db.exec(next)
      db.exec('INSERT INTO custom_goals_new SELECT * FROM custom_goals')
      db.exec('DROP TABLE custom_goals')
      db.exec('ALTER TABLE custom_goals_new RENAME TO custom_goals')
      const broken = db.pragma('foreign_key_check') as unknown[]
      if (broken.length) throw new Error('Rebuilding custom_goals left broken references; nothing was changed')
    })()
  } finally {
    db.pragma('foreign_keys = ON')
  }
}

function seedDefaultTargets(db: Database.Database): void {
  const year = new Date().getFullYear()

  const yearlyTargets = [
    { goal_key: 'alcohol_units', target: 400, direction: 'below', label: 'Alcohol Units',    unit: 'units',   q1: 100, q2: 200, q3: 300, q4: 400 },
    { goal_key: 'running_miles', target: 280, direction: 'above', label: 'Running',           unit: 'miles',   q1: 70,  q2: 140, q3: 210, q4: 280 },
    { goal_key: 'tourist_parkrun', target: 10, direction: 'above', label: 'Tourist Parkruns', unit: 'parkruns', q1: 2,  q2: 5,   q3: 8,   q4: 10  },
    { goal_key: 'trelai_parkrun',  target: 16, direction: 'above', label: 'Trelai Parkruns',  unit: 'parkruns', q1: 4,  q2: 8,   q3: 12,  q4: 16  },
    { goal_key: 'audiobooks',      target: 12, direction: 'above', label: 'Audiobooks',       unit: 'books',   q1: 3,  q2: 6,   q3: 9,   q4: 12  },
    { goal_key: 'books',           target: 16, direction: 'above', label: 'Books',            unit: 'books',   q1: 4,  q2: 8,   q3: 12,  q4: 16  },
  ]

  const insert = db.prepare(`
    INSERT OR IGNORE INTO goal_targets (year, goal_key, target, direction, label, unit, q1, q2, q3, q4)
    VALUES (@year, @goal_key, @target, @direction, @label, @unit, @q1, @q2, @q3, @q4)
  `)

  for (const t of yearlyTargets) {
    insert.run({ year, ...t })
  }

  const weeklyTargets = [
    { goal_key: 'weights_sessions', target: 4,  label: 'Workouts', unit: 'sessions' },
    { goal_key: 'run_miles',        target: 6,  label: 'Run Miles',        unit: 'miles'    },
    { goal_key: 'walk_miles',       target: 10, label: 'Walk Miles',       unit: 'miles'    },
  ]

  const insertWeekly = db.prepare(`
    INSERT OR IGNORE INTO weekly_goal_targets (year, goal_key, target, label, unit)
    VALUES (@year, @goal_key, @target, @label, @unit)
  `)

  for (const t of weeklyTargets) {
    insertWeekly.run({ year, ...t })
  }

  // Default app settings
  const defaultSettings: Record<string, string> = {
    kcal_target:    '2200',
    protein_target: '140',
    water_target:   '2500',
    pressups_target: '50',
    alcohol_weekly_target: '14',
    theme:          'light',
  }
  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)
  `)
  for (const [key, value] of Object.entries(defaultSettings)) {
    insertSetting.run(key, value)
  }
}
