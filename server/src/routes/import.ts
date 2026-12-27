import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'
import { parseParkrunNote } from '../utils/parkrunNote'
import {
  IMPORT_KINDS, ImportKind, ColumnError, KM_PER_MILE,
  parseRunningWalking, parseBooks, parseDates, parseDrinks, parseBodyMetrics, parseParkruns, parseWorkoutSets, parseMeals, parseYearReview, parseCustomGoals,
} from '../utils/csvImport'
import { saveExternal } from '../utils/yearReview'
import { LOGGED_TYPES } from '../utils/customGoals'
import { saveIngredients } from './meals'

const router = Router()
type Database = ReturnType<typeof getDb>

// Rows added by an import are tagged, so you can tell them from ones logged in the app
const SOURCE = 'import:csv'

interface Plan {
  counts: Record<string, number>
  dates: string[]
  warnings: string[]
  write: () => void
}

function range(dates: string[]): { first: string | null; last: string | null } {
  if (dates.length === 0) return { first: null, last: null }
  const sorted = [...dates].sort()
  return { first: sorted[0], last: sorted[sorted.length - 1] }
}

/**
 * Splits file rows into new ones and ones already in the app. Repeats count: two identical
 * sets in the file and one in the app means one is added.
 */
function splitNew<T>(rows: T[], existing: string[], key: (r: T) => string): { fresh: T[]; already: number } {
  const have = new Map<string, number>()
  for (const k of existing) have.set(k, (have.get(k) ?? 0) + 1)
  const fresh: T[] = []
  for (const r of rows) {
    const k = key(r)
    const n = have.get(k) ?? 0
    if (n > 0) have.set(k, n - 1)
    else fresh.push(r)
  }
  return { fresh, already: rows.length - fresh.length }
}

/** All rows of a table for the dates in the file. */
function rowsOnDates<T>(db: Database, sql: string, dates: string[]): T[] {
  const stmt = db.prepare(sql)
  return [...new Set(dates)].flatMap((d) => stmt.all(d) as T[])
}

const r2 = (n: number) => Math.round(n * 100) / 100

interface PlanOptions {
  /** Running and walking only: activities in the app on the same date and type are replaced by the file's */
  replace: boolean
}

function planFor(db: Database, kind: ImportKind, text: string, opts: PlanOptions): Plan {
  switch (kind) {
    case 'running_walking': {
      const { records, warnings } = parseRunningWalking(text)
      if (opts.replace) {
        // Each date and type in the file is taken as the full record for that day, e.g. a more precise
        // copy from another app. What the app has for it is removed; other days are untouched.
        const pairs = [...new Set(records.map((r) => `${r.date}|${r.type}`))].map((k) => k.split('|') as [string, string])
        const count = db.prepare('SELECT COUNT(*) AS n FROM activity_entries WHERE date = ? AND type = ?')
        const replaced = pairs.reduce((n, [d, t]) => n + (count.get(d, t) as { n: number }).n, 0)
        return {
          counts: { runs: records.filter((r) => r.type === 'Run').length, walks: records.filter((r) => r.type === 'Walk').length, other_activities: records.filter((r) => r.type !== 'Run' && r.type !== 'Walk').length, replaced_in_app: replaced },
          dates: records.map((r) => r.date),
          warnings,
          write: () => {
            const del = db.prepare('DELETE FROM activity_entries WHERE date = ? AND type = ?')
            for (const [d, t] of pairs) del.run(d, t)
            const ins = db.prepare('INSERT INTO activity_entries (date, type, km, minutes, source) VALUES (?, ?, ?, ?, ?)')
            for (const r of records) ins.run(r.date, r.type, r.km, r.minutes, SOURCE)
          },
        }
      }
      const key = (r: { date: string; type: string; km: number }) => `${r.date}|${r.type.toLowerCase()}|${r2(r.km / KM_PER_MILE)}`
      const existing = rowsOnDates<{ date: string; type: string; km: number }>(db, 'SELECT date, type, km FROM activity_entries WHERE date = ?', records.map((r) => r.date))
      const { fresh, already } = splitNew(records, existing.map(key), key)
      return {
        counts: { runs: fresh.filter((r) => r.type === 'Run').length, walks: fresh.filter((r) => r.type === 'Walk').length, other_activities: fresh.filter((r) => r.type !== 'Run' && r.type !== 'Walk').length, already_in_app: already },
        dates: fresh.map((r) => r.date),
        warnings,
        write: () => {
          const ins = db.prepare('INSERT INTO activity_entries (date, type, km, minutes, source) VALUES (?, ?, ?, ?, ?)')
          for (const r of fresh) ins.run(r.date, r.type, r.km, r.minutes, SOURCE)
        },
      }
    }
    case 'books': {
      const { records, warnings } = parseBooks(text)
      const exists = db.prepare('SELECT 1 FROM books WHERE title = ? COLLATE NOCASE AND format = ?')
      const fresh = records.filter((b) => !exists.get(b.title, b.format))
      return {
        counts: { books: fresh.filter((b) => b.format === 'Book').length, audiobooks: fresh.filter((b) => b.format === 'Audiobook').length, already_in_app: records.length - fresh.length },
        dates: fresh.map((b) => b.finished_at).filter((d): d is string => !!d),
        warnings,
        write: () => {
          let order = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM books').get() as { m: number }).m
          const ins = db.prepare('INSERT INTO books (title, author, format, status, finished_at, sort_order) VALUES (?, ?, ?, ?, ?, ?)')
          for (const b of fresh) ins.run(b.title, b.author, b.format, b.finished_at ? 'Finished' : 'Reading', b.finished_at, ++order)
        },
      }
    }
    case 'drink_free_days':
    case 'weights_sessions': {
      const habit = kind === 'drink_free_days' ? 'drink_free' : 'weights_session'
      const parsed = parseDates(kind, text)
      const warnings = [...parsed.warnings]
      let dates = parsed.records
      if (kind === 'drink_free_days') {
        // A day with drinks logged cannot also be drink-free
        const hasDrinks = db.prepare('SELECT 1 FROM drink_entries WHERE date = ? AND units > 0')
        const clash = dates.filter((d) => hasDrinks.get(d))
        if (clash.length) warnings.push(`${clash.length} day(s) skipped, drinks are logged on them (${clash.slice(0, 10).join(', ')}${clash.length > 10 ? ' …' : ''})`)
        dates = dates.filter((d) => !clash.includes(d))
      }
      const marked = db.prepare('SELECT 1 FROM habit_logs WHERE date = ? AND habit_key = ? AND value = 1')
      const fresh = dates.filter((d) => !marked.get(d, habit))
      return {
        counts: { [kind]: fresh.length, already_in_app: dates.length - fresh.length },
        dates: fresh,
        warnings,
        write: () => {
          const ins = db.prepare('INSERT INTO habit_logs (date, habit_key, value) VALUES (?, ?, 1) ON CONFLICT(date, habit_key) DO UPDATE SET value = 1')
          for (const d of fresh) ins.run(d, habit)
        },
      }
    }
    case 'drinks': {
      const { records, warnings } = parseDrinks(text)
      const key = (r: { date: string; units: number }) => `${r.date}|${r2(r.units)}`
      const existing = rowsOnDates<{ date: string; units: number }>(db, 'SELECT date, units FROM drink_entries WHERE date = ?', records.map((r) => r.date))
      const { fresh, already } = splitNew(records, existing.map(key), key)
      return {
        counts: { drinks: fresh.length, total_units: r2(fresh.reduce((s, r) => s + r.units, 0)), already_in_app: already },
        dates: fresh.map((r) => r.date),
        warnings,
        write: () => {
          const ins = db.prepare("INSERT INTO drink_entries (date, name, ml, abv, units, kcal, source) VALUES (?, 'Drinks', 0, 0, ?, ?, ?)")
          for (const r of fresh) ins.run(r.date, r.units, r.kcal, SOURCE)
          // A day with drinks must not stay marked drink-free
          const clear = db.prepare("UPDATE habit_logs SET value = 0 WHERE date = ? AND habit_key = 'drink_free'")
          for (const d of new Set(fresh.map((r) => r.date))) clear.run(d)
        },
      }
    }
    case 'body_metrics': {
      const { records, warnings } = parseBodyMetrics(text)
      const get = db.prepare('SELECT weight_kg, body_fat_pct FROM body_metrics WHERE date = ?')
      let added = 0, updated = 0, same = 0
      const changes = records.filter((r) => {
        const cur = get.get(r.date) as { weight_kg: number | null; body_fat_pct: number | null } | undefined
        if (!cur) { added++; return true }
        const differs = (r.weight_kg !== null && r.weight_kg !== cur.weight_kg) || (r.body_fat_pct !== null && r.body_fat_pct !== cur.body_fat_pct)
        if (differs) updated++
        else same++
        return differs
      })
      return {
        counts: { body_metrics: added, updated, already_in_app: same },
        dates: changes.map((r) => r.date),
        warnings,
        write: () => {
          // A blank cell keeps what the app already has for that date
          const up = db.prepare(`
            INSERT INTO body_metrics (date, weight_kg, body_fat_pct) VALUES (?, ?, ?)
            ON CONFLICT(date) DO UPDATE SET
              weight_kg = COALESCE(excluded.weight_kg, weight_kg),
              body_fat_pct = COALESCE(excluded.body_fat_pct, body_fat_pct)
          `)
          for (const r of changes) up.run(r.date, r.weight_kg, r.body_fat_pct)
        },
      }
    }
    case 'parkruns': {
      const { records, warnings: parsedWarnings } = parseParkruns(text)
      const warnings = [...parsedWarnings]
      const keyOf = { trelai: 'trelai_parkrun', tourist: 'tourist_parkrun' } as const
      const existing = db
        .prepare("SELECT date, goal_key, note FROM goal_entries WHERE goal_key IN ('trelai_parkrun','tourist_parkrun') AND value > 0")
        .all() as Array<{ date: string; goal_key: string; note: string | null }>
      const onDate = new Set(existing.map((r) => `${r.date}|${r.goal_key}`))
      // A tourist parkrun counts each event once, as when you add one in the app
      const touristEvents = new Set(existing.filter((r) => r.goal_key === 'tourist_parkrun').map((r) => parseParkrunNote(r.note).event?.toLowerCase()))
      let already = 0
      const repeats: string[] = []
      const fresh = records.filter((r) => {
        if (onDate.has(`${r.date}|${keyOf[r.kind]}`)) { already++; return false }
        if (r.kind === 'tourist') {
          if (touristEvents.has(r.event.toLowerCase())) { repeats.push(`${r.event} on ${r.date}`); return false }
          touristEvents.add(r.event.toLowerCase())
        }
        onDate.add(`${r.date}|${keyOf[r.kind]}`)
        return true
      })
      if (repeats.length) warnings.push(`${repeats.length} repeat tourist visit(s) skipped, each event counts once (${repeats.slice(0, 5).join(', ')}${repeats.length > 5 ? ' …' : ''})`)
      return {
        counts: { trelai_parkruns: fresh.filter((r) => r.kind === 'trelai').length, tourist_parkruns: fresh.filter((r) => r.kind === 'tourist').length, already_in_app: already },
        dates: fresh.map((r) => r.date),
        warnings,
        write: () => {
          const ins = db.prepare('INSERT INTO goal_entries (date, year, goal_key, value, note) VALUES (?, ?, ?, 1, ?)')
          for (const r of fresh) ins.run(r.date, Number(r.date.slice(0, 4)), keyOf[r.kind], `parkrun | ${r.event}${r.time ? ' | ' + r.time : ''}`)
        },
      }
    }
    case 'workout_sets': {
      const parsed = parseWorkoutSets(text)
      const warnings = [...parsed.warnings]
      // Saved (locked) workout days are never changed by an import
      const locked = new Set((db.prepare('SELECT date FROM workout_days WHERE confirmed_at IS NOT NULL').all() as Array<{ date: string }>).map((r) => r.date))
      const lockedHit = [...new Set(parsed.records.filter((s) => locked.has(s.date)).map((s) => s.date))]
      if (lockedHit.length) warnings.push(`Skipped saved days: ${lockedHit.join(', ')}`)
      const records = parsed.records.filter((s) => !locked.has(s.date))
      const key = (s: { date: string; exercise: string; kg: number | null; reps: number }) => `${s.date}|${s.exercise.toLowerCase()}|${s.kg ?? ''}|${s.reps}`
      const existing = rowsOnDates<{ date: string; exercise: string; kg: number | null; reps: number }>(db, 'SELECT date, exercise, kg, reps FROM workout_sets WHERE date = ?', records.map((s) => s.date))
      const { fresh, already } = splitNew(records, existing.map(key), key)
      return {
        counts: { sets: fresh.length, workout_days: new Set(fresh.map((s) => s.date)).size, exercises: new Set(fresh.map((s) => s.exercise.toLowerCase())).size, already_in_app: already },
        dates: fresh.map((s) => s.date),
        warnings,
        write: () => {
          const ins = db.prepare('INSERT INTO workout_sets (date, exercise, kg, reps, source) VALUES (?, ?, ?, ?, ?)')
          for (const s of fresh) ins.run(s.date, s.exercise, s.kg, s.reps, SOURCE)
        },
      }
    }
    case 'meals_and_recipes': {
      const { records, warnings } = parseMeals(text)
      // A meal already in the app (same type and name) is left exactly as it is, so edits are never overwritten
      const have = new Set(
        (db.prepare('SELECT kind, name FROM meals').all() as Array<{ kind: string; name: string }>).map((m) => `${m.kind}|${m.name.toLowerCase()}`),
      )
      const fresh = records.filter((m) => !have.has(`${m.kind}|${m.name.toLowerCase()}`))
      return {
        counts: {
          meals: fresh.filter((m) => m.kind === 'meal').length,
          recipes: fresh.filter((m) => m.kind === 'recipe').length,
          ingredients: fresh.reduce((n, m) => n + m.ingredients.length, 0),
          already_in_app: records.length - fresh.length,
        },
        dates: [],
        warnings,
        write: () => {
          const ins = db.prepare('INSERT INTO meals (kind, name, servings, method, source_url) VALUES (?, ?, ?, ?, ?)')
          for (const m of fresh) {
            const id = Number(ins.run(m.kind, m.name, m.servings, m.method, m.link).lastInsertRowid)
            saveIngredients(db, id, m.ingredients)
          }
        },
      }
    }
    case 'custom_goals': {
      const { records, warnings: parseWarnings } = parseCustomGoals(text)
      const warnings = [...parseWarnings]
      const goals = db.prepare('SELECT id, label, input_type FROM custom_goals').all() as Array<{ id: number; label: string; input_type: string }>
      // Quit and body weight goals do not keep daily entries, so they cannot take imported rows
      const byName = new Map(goals.filter((g) => LOGGED_TYPES.includes(g.input_type)).map((g) => [g.label.toLowerCase(), g]))
      // Names that match none of your goals are reported, not created: add the goal first, then import
      const unknown = [...new Set(records.filter((r) => !byName.has(r.goal.toLowerCase())).map((r) => r.goal))]
      if (unknown.length) {
        const shown = unknown.slice(0, 10).join(', ') + (unknown.length > 10 ? ` and ${unknown.length - 10} more` : '')
        warnings.push(`Rows skipped for goals that do not exist yet (or that are Quit or Body weight goals): ${shown}. Add the goal in Settings, then import again.`)
      }
      const known = records.filter((r) => byName.has(r.goal.toLowerCase()))
      const have = db.prepare('SELECT 1 FROM custom_goal_logs WHERE goal_id = ? AND date = ?')
      const fresh = known.filter((r) => !have.get(byName.get(r.goal.toLowerCase())!.id, r.date))
      return {
        counts: { entries: fresh.length, goals: new Set(fresh.map((r) => r.goal.toLowerCase())).size, already_in_app: known.length - fresh.length },
        dates: fresh.map((r) => r.date),
        warnings,
        write: () => {
          const ins = db.prepare('INSERT OR IGNORE INTO custom_goal_logs (goal_id, date, value) VALUES (?, ?, ?)')
          for (const r of fresh) {
            const g = byName.get(r.goal.toLowerCase())!
            ins.run(g.id, r.date, g.input_type === 'toggle' ? (r.value > 0 ? 1 : 0) : r.value)
          }
        },
      }
    }
    case 'year_in_review': {
      const { records, warnings } = parseYearReview(text)
      // A service already filled in for that year is left as it is, so typed-in numbers are never overwritten
      const have = new Set(
        (db.prepare('SELECT year, service FROM year_reviews').all() as Array<{ year: number; service: string }>).map((r) => `${r.year}|${r.service}`),
      )
      const fresh = records.filter((r) => !have.has(`${r.year}|${r.service}`))
      return {
        counts: {
          services: fresh.length,
          values: fresh.reduce((n, r) => n + Object.keys(r.values).length, 0),
          already_in_app: records.length - fresh.length,
        },
        dates: [],
        warnings,
        write: () => {
          for (const r of fresh) saveExternal(r.year, r.service, r.values)
        },
      }
    }
  }
}

// POST /api/import/:kind — body { text, dryRun?, replace? }, text is a CSV file in the standard format for that kind.
// replace (running_walking only) swaps what the app has on each date and type in the file for the file's rows.
// dryRun reports what would be added without writing. Rows already in the app are skipped, so re-importing is safe.
router.post('/:kind', (req: Request, res: Response) => {
  const kind = String(req.params.kind) as ImportKind
  if (!IMPORT_KINDS.includes(kind)) {
    res.status(404).json({ error: `Unknown import. Use one of: ${IMPORT_KINDS.join(', ')}` })
    return
  }
  const body = req.body as { text?: unknown; dryRun?: unknown; replace?: unknown }
  if (typeof body?.text !== 'string' || !body.text.trim()) {
    res.status(400).json({ error: 'text is required' })
    return
  }
  const dryRun = body.dryRun === true
  const db = getDb()
  let plan: Plan
  try {
    plan = planFor(db, kind, body.text, { replace: kind === 'running_walking' && body.replace === true })
  } catch (err) {
    if (err instanceof ColumnError) {
      res.status(400).json({ error: err.message })
      return
    }
    throw err
  }
  const toAdd = Object.entries(plan.counts).some(([k, n]) => k !== 'already_in_app' && k !== 'total_units' && k !== 'replaced_in_app' && n > 0)
  if (!dryRun && toAdd) db.transaction(plan.write)()
  res.json({ source: kind, counts: plan.counts, ...range(plan.dates), warnings: plan.warnings, saved: !dryRun && toAdd })
})

export default router
