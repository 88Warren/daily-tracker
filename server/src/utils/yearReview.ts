import { getDb } from '../db/database'
import { parseParkrunNote } from './parkrunNote'
import { customGoalsYear } from './customGoalsReview'
import { FitnessGoalRow, fitnessHistory } from './fitnessGoals'
import { SERVICES } from './yearReviewServices'
import type { ServiceValues } from './yearReviewServices'

export { SERVICES, cleanValues, serviceDef } from './yearReviewServices'
export type { ServiceValues, ServiceDef, FieldDef } from './yearReviewServices'

export function getExternal(year: number): Record<string, { values: ServiceValues; updated_at: string } | null> {
  const rows = getDb().prepare('SELECT service, data, updated_at FROM year_reviews WHERE year = ?').all(year) as Array<{ service: string; data: string; updated_at: string }>
  const out: Record<string, { values: ServiceValues; updated_at: string } | null> = {}
  for (const s of SERVICES) out[s.key] = null
  for (const r of rows) {
    try { out[r.service] = { values: JSON.parse(r.data), updated_at: r.updated_at } } catch { /* ignore unreadable row */ }
  }
  return out
}

export function saveExternal(year: number, service: string, values: ServiceValues): void {
  const db = getDb()
  if (Object.keys(values).length === 0) {
    db.prepare('DELETE FROM year_reviews WHERE year = ? AND service = ?').run(year, service)
    return
  }
  db.prepare(`
    INSERT INTO year_reviews (year, service, data, updated_at) VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(year, service) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
  `).run(year, service, JSON.stringify(values))
}

// ── Your own year, worked out from what you logged ───────────────────────────

const KM_PER_MILE = 1.609344
const r1 = (n: number) => Math.round(n * 10) / 10
const r0 = (n: number) => Math.round(n)

type Row = Record<string, unknown>
const all = (sql: string, ...args: unknown[]) => getDb().prepare(sql).all(...args) as Row[]
const one = (sql: string, ...args: unknown[]) => getDb().prepare(sql).get(...args) as Row

function seconds(time: string): number {
  return time.split(':').reduce((t, p) => t * 60 + Number(p), 0)
}

/** Longest run of consecutive days in a sorted list of ISO dates. */
function longestStreak(dates: string[]): number {
  let best = 0
  let run = 0
  let prev: number | null = null
  for (const d of dates) {
    const t = Date.parse(d + 'T12:00:00Z')
    run = prev !== null && t - prev === 86400000 ? run + 1 : 1
    best = Math.max(best, run)
    prev = t
  }
  return best
}

export function buildSummary(year: number) {
  const start = `${year}-01-01`
  const end = `${year}-12-31`
  const db = getDb()

  // ── Movement ──
  const act = (type: string) =>
    one("SELECT COUNT(*) AS n, COALESCE(SUM(km), 0) AS km, COALESCE(MAX(km), 0) AS longest FROM activity_entries WHERE type = ? AND date >= ? AND date <= ?", type, start, end) as { n: number; km: number; longest: number }
  const run = act('Run')
  const walk = act('Walk')
  const minutes = (one('SELECT COALESCE(SUM(minutes), 0) AS m FROM activity_entries WHERE date >= ? AND date <= ?', start, end) as { m: number }).m
  const activeDays = (db.prepare(`
    SELECT COUNT(*) AS n FROM (
      SELECT date FROM activity_entries WHERE date >= @start AND date <= @end
      UNION SELECT date FROM workout_sets WHERE date >= @start AND date <= @end
      UNION SELECT date FROM habit_logs WHERE habit_key = 'weights_session' AND value = 1 AND date >= @start AND date <= @end
    )`).get({ start, end }) as { n: number }).n
  const bestMonth = all(`
    SELECT substr(date, 1, 7) AS month, SUM(km) AS km FROM activity_entries
    WHERE type IN ('Run', 'Walk') AND date >= ? AND date <= ? GROUP BY month ORDER BY km DESC LIMIT 1`, start, end)[0] as { month: string; km: number } | undefined
  const fiveK = all(`
    SELECT date, minutes * 5 / km AS min FROM activity_entries
    WHERE type = 'Run' AND minutes > 0 AND km >= 4.8 AND km <= 5.3 AND date >= ? AND date <= ? ORDER BY min LIMIT 1`, start, end)[0] as { date: string; min: number } | undefined

  // ── Weights ──
  const sessions = (one("SELECT COUNT(*) AS n FROM habit_logs WHERE habit_key = 'weights_session' AND value = 1 AND date >= ? AND date <= ?", start, end) as { n: number }).n
  const sets = one('SELECT COUNT(*) AS n, COALESCE(SUM(COALESCE(kg, 0) * reps), 0) AS volume FROM workout_sets WHERE date >= ? AND date <= ?', start, end) as { n: number; volume: number }
  const topExercises = all('SELECT exercise, COUNT(*) AS sets FROM workout_sets WHERE date >= ? AND date <= ? GROUP BY exercise ORDER BY sets DESC, exercise LIMIT 5', start, end)
  const heaviest = all('SELECT exercise, kg, reps, date FROM workout_sets WHERE kg IS NOT NULL AND date >= ? AND date <= ? ORDER BY kg DESC, reps DESC LIMIT 1', start, end)[0] as { exercise: string; kg: number; reps: number; date: string } | undefined

  // ── Daily habits ──
  const habitSum = (key: string) =>
    one('SELECT COALESCE(SUM(value), 0) AS total, COUNT(CASE WHEN value > 0 THEN 1 END) AS days FROM habit_logs WHERE habit_key = ? AND date >= ? AND date <= ?', key, start, end) as { total: number; days: number }
  const pressups = habitSum('pressups')
  const water = habitSum('water_ml')

  // ── Alcohol ──
  const drinks = one('SELECT COUNT(*) AS n, COALESCE(SUM(units), 0) AS units FROM drink_entries WHERE date >= ? AND date <= ?', start, end) as { n: number; units: number }
  const legacyUnits = (one("SELECT COALESCE(SUM(value), 0) AS u FROM habit_logs WHERE habit_key = 'alcohol_units' AND date >= ? AND date <= ?", start, end) as { u: number }).u
  const dfdDates = (all("SELECT date FROM habit_logs WHERE habit_key = 'drink_free' AND value = 1 AND date >= ? AND date <= ? ORDER BY date", start, end) as Array<{ date: string }>).map((r) => r.date)
  const unitsByMonth = Array<number>(12).fill(0)
  for (const r of all('SELECT substr(date, 6, 2) AS m, SUM(units) AS u FROM drink_entries WHERE date >= ? AND date <= ? GROUP BY m', start, end) as Array<{ m: string; u: number }>) {
    unitsByMonth[Number(r.m) - 1] += r.u
  }
  for (const r of all("SELECT substr(date, 6, 2) AS m, SUM(value) AS u FROM habit_logs WHERE habit_key = 'alcohol_units' AND date >= ? AND date <= ? GROUP BY m", start, end) as Array<{ m: string; u: number }>) {
    unitsByMonth[Number(r.m) - 1] += r.u
  }
  const alcoholTarget = (db.prepare("SELECT target FROM goal_targets WHERE year = ? AND goal_key = 'alcohol_units'").get(year) as { target: number } | undefined)?.target ?? null
  const totalUnits = drinks.units + legacyUnits

  // ── Food ──
  const food = one('SELECT COUNT(DISTINCT date) AS days, COALESCE(SUM(kcal), 0) AS kcal, COALESCE(SUM(protein_g), 0) AS protein FROM food_entries WHERE date >= ? AND date <= ?', start, end) as { days: number; kcal: number; protein: number }
  const topFoods = all('SELECT name, COUNT(*) AS n FROM food_entries WHERE date >= ? AND date <= ? GROUP BY name COLLATE NOCASE ORDER BY n DESC, name LIMIT 5', start, end)

  // ── Books ──
  const books = all("SELECT title, author, format FROM books WHERE status = 'Finished' AND finished_at >= ? AND finished_at <= ? ORDER BY finished_at", start, end) as Array<{ title: string; author: string | null; format: string }>

  // ── Parkruns ──
  const parkrunRows = all("SELECT date, goal_key, note FROM goal_entries WHERE goal_key IN ('trelai_parkrun', 'tourist_parkrun') AND value > 0 AND date >= ? AND date <= ? ORDER BY date", start, end) as Array<{ date: string; goal_key: string; note: string | null }>
  const parkruns = parkrunRows.map((r) => ({ kind: r.goal_key === 'trelai_parkrun' ? 'trelai' : 'tourist', date: r.date, ...parseParkrunNote(r.note) }))
  const timed = parkruns.filter((p) => p.time).sort((a, b) => seconds(a.time as string) - seconds(b.time as string))

  // ── Body ──
  const weights = all('SELECT date, weight_kg FROM body_metrics WHERE weight_kg IS NOT NULL AND date >= ? AND date <= ? ORDER BY date', start, end) as Array<{ date: string; weight_kg: number }>
  const fats = all('SELECT date, body_fat_pct FROM body_metrics WHERE body_fat_pct IS NOT NULL AND date >= ? AND date <= ? ORDER BY date', start, end) as Array<{ date: string; body_fat_pct: number }>

  const milesRun = run.km / KM_PER_MILE
  const milesWalked = walk.km / KM_PER_MILE
  // ── Run and walk goals ──
  const fitness = (db.prepare('SELECT * FROM fitness_goals ORDER BY sort_order, id').all() as FitnessGoalRow[]).map((g) => ({
    label: g.label,
    activities: g.activities.split(',').filter(Boolean),
    measures: fitnessHistory(g, start, end).map((m) => ({
      measure: m.measure, period: m.period, target: m.target, met_periods: m.met_periods, total_periods: m.total_periods,
      // a yearly target is one period: how far along it is
      total: m.period === 'year' ? (m.periods[0]?.value ?? 0) : null,
    })),
  })).filter((g) => g.measures.some((m) => m.total_periods > 0 || m.total !== null))
  return {
    year,
    fitness_goals: fitness,
    custom_goals: customGoalsYear(year),
    movement: {
      active_days: activeDays,
      miles_run: r1(milesRun),
      miles_walked: r1(milesWalked),
      miles_total: r1(milesRun + milesWalked),
      runs: run.n,
      walks: walk.n,
      hours: r1(minutes / 60),
      longest_run_miles: r1(run.longest / KM_PER_MILE),
      best_month: bestMonth ? { month: bestMonth.month, miles: r1(bestMonth.km / KM_PER_MILE) } : null,
      fastest_5k: fiveK ? { date: fiveK.date, seconds: r0(fiveK.min * 60) } : null,
    },
    weights: {
      sessions,
      sets: sets.n,
      volume_kg: r0(sets.volume),
      top_exercises: topExercises.map((e) => ({ exercise: e.exercise as string, sets: e.sets as number })),
      heaviest: heaviest ?? null,
    },
    habits: {
      pressups_total: r0(pressups.total),
      pressups_days: pressups.days,
      water_litres: r1(water.total / 1000),
      water_days: water.days,
    },
    alcohol: {
      units: r1(totalUnits),
      drinks: drinks.n,
      drink_free_days: dfdDates.length,
      longest_drink_free_streak: longestStreak(dfdDates),
      target: alcoholTarget,
      units_by_month: unitsByMonth.map(r1),
    },
    food: {
      days_logged: food.days,
      avg_kcal: food.days ? r0(food.kcal / food.days) : 0,
      avg_protein: food.days ? r0(food.protein / food.days) : 0,
      top_foods: topFoods.map((f) => ({ name: f.name as string, times: f.n as number })),
    },
    books: {
      finished: books.length,
      audiobooks: books.filter((b) => b.format === 'Audiobook').length,
      list: books,
    },
    parkruns: {
      trelai: parkruns.filter((p) => p.kind === 'trelai').length,
      tourist: parkruns.filter((p) => p.kind === 'tourist').length,
      events: [...new Set(parkruns.filter((p) => p.kind === 'tourist').map((p) => p.event).filter(Boolean))] as string[],
      fastest: timed[0] ? { time: timed[0].time as string, event: timed[0].event, date: timed[0].date } : null,
    },
    body: {
      weight_start: weights[0]?.weight_kg ?? null,
      weight_end: weights.length ? weights[weights.length - 1].weight_kg : null,
      body_fat_start: fats[0]?.body_fat_pct ?? null,
      body_fat_end: fats.length ? fats[fats.length - 1].body_fat_pct : null,
    },
  }
}

export type YearSummary = ReturnType<typeof buildSummary>
