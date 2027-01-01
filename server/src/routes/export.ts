import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'
import { createZip, toCsv, ZipFile } from '../utils/zip'
import { parseParkrunNote } from '../utils/parkrunNote'
import { formatDuration } from '../utils/csvImport'
import { SERVICES, getExternal } from '../utils/yearReview'

const router = Router()

const KM_PER_MILE = 1.609344
const round = (n: number, dp = 3) => Math.round(n * 10 ** dp) / 10 ** dp

type Row = Record<string, unknown>

// Habits that get their own file; anything else lands in other_habits.csv
const HABIT_FILES = ['water_ml', 'pressups', 'weights_session', 'drink_free']
// Files written in the standard import format (see utils/csvImport.ts)
const STANDARD_FILES = [
  'running_walking.csv', 'books.csv', 'alcohol_drink_free_days.csv', 'alcohol_drinks.csv',
  'body_metrics.csv', 'parkruns.csv', 'weights_sessions.csv', 'workout_sets.csv', 'meals_and_recipes.csv', 'year_in_review.csv',
]

export function buildExportFiles(): ZipFile[] {
  const db = getDb()
  const all = (sql: string, ...args: unknown[]) => db.prepare(sql).all(...args) as Row[]
  const files: ZipFile[] = []
  const add = (name: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) =>
    files.push({ name, data: toCsv(headers, rows) })

  // ── Alcohol ──
  add(
    'alcohol_drinks.csv',
    ['date', 'units', 'kcal'],
    all('SELECT * FROM drink_entries ORDER BY date, id').map((r) => [r.date, r.units, r.kcal] as never),
  )
  add(
    'alcohol_drink_free_days.csv',
    ['date'],
    all("SELECT date FROM habit_logs WHERE habit_key = 'drink_free' AND value = 1 ORDER BY date").map((r) => [r.date] as never),
  )

  // ── Running and walking (distance in miles, time as m:ss or h:mm:ss when logged) ──
  add(
    'running_walking.csv',
    ['date', 'type', 'miles', 'time'],
    all('SELECT * FROM activity_entries ORDER BY date, id').map(
      (r) => [r.date, r.type, round((r.km as number) / KM_PER_MILE), (r.minutes as number) > 0 ? formatDuration(r.minutes as number) : null] as never,
    ),
  )

  // ── Parkruns (a yearly goal) ──
  add(
    'parkruns.csv',
    ['date', 'type', 'event', 'time'],
    all("SELECT date, goal_key, note FROM goal_entries WHERE goal_key IN ('trelai_parkrun','tourist_parkrun') AND value > 0 ORDER BY date, id").map((r) => {
      const p = parseParkrunNote(r.note as string | null)
      return [r.date, r.goal_key === 'trelai_parkrun' ? 'Trelai' : 'Tourist', p.event, p.time] as never
    }),
  )

  // ── Weights ──
  add(
    'weights_sessions.csv',
    ['date'],
    all("SELECT date FROM habit_logs WHERE habit_key = 'weights_session' AND value = 1 ORDER BY date").map((r) => [r.date] as never),
  )
  add(
    'workout_sets.csv',
    ['date', 'exercise', 'kg', 'reps'],
    all('SELECT * FROM workout_sets ORDER BY date, id').map((r) => [r.date, r.exercise, r.kg, r.reps] as never),
  )
  add(
    'workout_days.csv',
    ['date', 'note', 'saved_at'],
    all('SELECT * FROM workout_days ORDER BY date').map((r) => [r.date, r.note, r.confirmed_at] as never),
  )
  add(
    'workout_sessions.csv',
    ['date', 'type', 'name', 'minutes', 'avg_heart_rate', 'max_heart_rate', 'feeling_1_to_5', 'note', 'circuit_rows'],
    all('SELECT * FROM workout_sessions ORDER BY date, id').map((r) => {
      const parts = all('SELECT label, seconds, detail FROM workout_session_parts WHERE session_id = ? ORDER BY position, id', r.id)
        .map((p) => `${p.label}${p.seconds != null ? ` ${Math.floor(Number(p.seconds) / 60)}:${String(Number(p.seconds) % 60).padStart(2, '0')}` : ''}${p.detail ? ` (${p.detail})` : ''}`)
        .join('; ')
      return [r.date, r.kind, r.name, r.minutes, r.avg_hr, r.max_hr, r.feeling, r.note, parts] as never
    }),
  )
  const programmeRows: Array<Array<string | number | null>> = []
  for (const p of all('SELECT * FROM workout_programmes ORDER BY id')) {
    let days: Array<{ name: string; exercises: string[] }> = []
    try { days = JSON.parse(p.days as string) } catch { /* leave empty */ }
    days.forEach((d, di) =>
      d.exercises.forEach((ex, si) => {
        if (ex) programmeRows.push([p.name as string, p.active ? 'yes' : 'no', di + 1, d.name, si + 1, ex])
      }),
    )
  }
  add('workout_programmes.csv', ['programme', 'in_use', 'day_number', 'day_name', 'slot', 'exercise'], programmeRows as never)
  add(
    'custom_exercises.csv',
    ['name', 'sets', 'reps', 'kg'],
    all('SELECT * FROM custom_exercises ORDER BY name').map((r) => [r.name, r.sets, r.reps, r.kg] as never),
  )

  // ── Food ──
  add(
    'food_entries.csv',
    ['date', 'name', 'grams', 'kcal', 'protein_g', 'fat_g', 'carbs_g'],
    all('SELECT * FROM food_entries ORDER BY date, id').map((r) => [r.date, r.name, r.grams_qty, r.kcal, r.protein_g, r.fat_g, r.carbs_g] as never),
  )
  add('food_saved_days.csv', ['date', 'saved_at'], all('SELECT * FROM food_days ORDER BY date').map((r) => [r.date, r.confirmed_at] as never))
  add(
    'food_library.csv',
    ['name', 'grams', 'kcal', 'protein_g', 'fat_g', 'carbs_g'],
    all('SELECT * FROM food_library ORDER BY name').map((r) => [r.name, r.grams_qty, r.kcal, r.protein_g, r.fat_g, r.carbs_g] as never),
  )

  // ── Saved meals and recipes: one row per ingredient, with the meal's details repeated ──
  const mealRows: Array<Array<string | number | null>> = []
  const ingredientsOf = getDb().prepare('SELECT * FROM meal_ingredients WHERE meal_id = ? ORDER BY position, id')
  for (const m of all('SELECT * FROM meals ORDER BY kind, name COLLATE NOCASE, id')) {
    const head = [m.kind as string, m.name as string, m.servings as number]
    const tail = [m.method as string, m.source_url as string | null]
    const ingredients = ingredientsOf.all(m.id) as Row[]
    if (ingredients.length === 0) mealRows.push([...head, null, null, null, null, null, ...tail])
    for (const i of ingredients) {
      mealRows.push([...head, i.name as string, i.amount as number, i.unit as string, i.kcal as number, i.protein as number, ...tail])
    }
  }
  add(
    'meals_and_recipes.csv',
    ['type', 'name', 'servings', 'ingredient', 'amount', 'unit', 'kcal', 'protein_g', 'method', 'link'],
    mealRows as never,
  )
  // kcal and protein_g are per 100 g or 100 ml, or per item when the unit is "each"

  // ── Year in review numbers typed in from other services: one row per value ──
  const reviewRows: Array<Array<string | number | null>> = []
  const years = (all('SELECT DISTINCT year FROM year_reviews ORDER BY year') as Array<{ year: number }>).map((r) => r.year)
  for (const year of years) {
    const saved = getExternal(year)
    for (const service of SERVICES) {
      const data = saved[service.key]
      if (!data) continue
      for (const field of service.fields) {
        const v = data.values[field.key]
        if (v === undefined) continue
        reviewRows.push([year, service.key, field.key, Array.isArray(v) ? v.join('\n') : v])
      }
    }
  }
  add('year_in_review.csv', ['year', 'service', 'field', 'value'], reviewRows as never)

  // ── Daily habits ──
  add('water.csv', ['date', 'ml'], all("SELECT date, value FROM habit_logs WHERE habit_key = 'water_ml' ORDER BY date").map((r) => [r.date, r.value] as never))
  add('pressups.csv', ['date', 'count'], all("SELECT date, value FROM habit_logs WHERE habit_key = 'pressups' ORDER BY date").map((r) => [r.date, r.value] as never))
  const placeholders = HABIT_FILES.map(() => '?').join(',')
  add(
    'other_habits.csv',
    ['date', 'habit', 'value', 'note'],
    all(`SELECT * FROM habit_logs WHERE habit_key NOT IN (${placeholders}) ORDER BY date, habit_key`, ...HABIT_FILES).map(
      (r) => [r.date, r.habit_key, r.value, r.note] as never,
    ),
  )

  // ── Body ──
  add(
    'body_metrics.csv',
    ['date', 'weight_kg', 'body_fat_pct'],
    all('SELECT * FROM body_metrics ORDER BY date').map((r) => [r.date, r.weight_kg, r.body_fat_pct] as never),
  )

  // ── Books ──
  add(
    'books.csv',
    ['title', 'author', 'finish_date', 'format'],
    all('SELECT * FROM books ORDER BY COALESCE(finished_at, started_at, created_at), id').map(
      (r) => [r.title, r.author, r.finished_at, r.format] as never,
    ),
  )

  // ── Goals: targets, other yearly entries, custom goals ──
  add(
    'yearly_goal_targets.csv',
    ['year', 'goal', 'label', 'target', 'unit', 'direction', 'q1', 'q2', 'q3', 'q4'],
    all('SELECT * FROM goal_targets ORDER BY year, goal_key').map(
      (r) => [r.year, r.goal_key, r.label, r.target, r.unit, r.direction, r.q1, r.q2, r.q3, r.q4] as never,
    ),
  )
  add(
    'weekly_goal_targets.csv',
    ['year', 'goal', 'label', 'target', 'unit'],
    all('SELECT * FROM weekly_goal_targets ORDER BY year, goal_key').map((r) => [r.year, r.goal_key, r.label, r.target, r.unit] as never),
  )
  add(
    'yearly_goal_entries.csv',
    ['date', 'year', 'goal', 'value', 'note'],
    all("SELECT * FROM goal_entries WHERE goal_key NOT IN ('trelai_parkrun','tourist_parkrun') ORDER BY date, id").map(
      (r) => [r.date, r.year, r.goal_key, r.value, r.note] as never,
    ),
  )
  add(
    'custom_goals.csv',
    ['id', 'period', 'label', 'unit', 'target', 'input_type', 'direction', 'q1', 'q2', 'q3', 'q4', 'stopped_year', 'amount_target', 'amount_unit', 'extras'],
    all('SELECT * FROM custom_goals ORDER BY period, sort_order, id').map(
      (r) => [r.id, r.period, r.label, r.unit, r.target, r.input_type, r.direction, r.q1, r.q2, r.q3, r.q4, r.stopped_year, r.amount_target, r.amount_unit, r.extras] as never,
    ),
  )
  add(
    'custom_goal_logs.csv',
    ['date', 'goal', 'period', 'value'],
    all('SELECT l.date, g.label, g.period, l.value FROM custom_goal_logs l JOIN custom_goals g ON g.id = l.goal_id ORDER BY l.date, g.label').map(
      (r) => [r.date, r.label, r.period, r.value] as never,
    ),
  )

  add(
    'custom_goal_sessions.csv',
    ['date', 'goal', 'period', 'amount', 'times', 'note', 'choices'],
    all('SELECT s.date, g.label, g.period, s.amount, s.times, s.note, s.choices FROM custom_goal_sessions s JOIN custom_goals g ON g.id = s.goal_id ORDER BY s.date, g.label, s.id').map(
      (r) => [r.date, r.label, r.period, r.amount, r.times, r.note, r.choices] as never,
    ),
  )
  // ── Settings (no secrets: tokens live in a table that is never exported) ──
  add(
    'settings.csv',
    ['setting', 'value'],
    all("SELECT key, value FROM app_settings WHERE key NOT LIKE '%token%' AND key NOT LIKE '%secret%' ORDER BY key").map((r) => [r.key, r.value] as never),
  )

  const listing = files.map((f) => `- ${f.name}`).join('\n')
  files.unshift({
    name: 'README.txt',
    data:
      `Tracker export, ${new Date().toISOString().slice(0, 10)}\n\n` +
      'One CSV per goal or area. Dates are YYYY-MM-DD. Running and walking distance is in miles.\n' +
      'These files are in the standard import format and can be imported again (Add past data > Import a file):\n' +
      STANDARD_FILES.map((f) => `  ${f}`).join('\n') + '\n\n' +
      listing +
      '\n',
  })
  return files
}

// GET /api/export — a zip of CSV files, one per goal or area
router.get('/', (_req: Request, res: Response) => {
  const zip = createZip(buildExportFiles())
  res.setHeader('Content-Type', 'application/zip')
  res.setHeader('Content-Disposition', `attachment; filename="tracker-export-${new Date().toISOString().slice(0, 10)}.zip"`)
  res.setHeader('Cache-Control', 'no-store')
  res.send(zip)
})

export default router
