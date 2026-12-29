import { getDb } from '../db/database'
import { GoalRow, goalDays, isoLocal, daysBetween } from './customGoals'
import { FitnessPeriod, periodBounds, periodStarts } from './fitnessGoals'

const r1 = (n: number) => Math.round(n * 10) / 10
const r3 = (n: number) => Math.round(n * 1000) / 1000

/** The ids of a goal and of the shorter goals that fill it in. */
function chainIds(goal: GoalRow): number[] {
  const db = getDb()
  const ids = [goal.id]
  let next = goal.fed_by_id
  while (next && ids.length < 5 && !ids.includes(next)) {
    ids.push(next)
    next = (db.prepare('SELECT fed_by_id FROM custom_goals WHERE id = ?').get(next) as { fed_by_id: number | null } | undefined)?.fed_by_id ?? null
  }
  return ids
}

interface Day { date: string; value: number; amount: number }

/** What was logged on each day of the range: the log value, or for a count and amount goal the sessions and their amounts. */
function dailyValues(goal: GoalRow, start: string, end: string): Day[] {
  const db = getDb()
  if (goal.input_type === 'both') {
    return db.prepare('SELECT date, SUM(times) AS value, SUM(amount) AS amount FROM custom_goal_sessions WHERE goal_id = ? AND date >= ? AND date <= ? GROUP BY date ORDER BY date')
      .all(goal.id, start, end) as Day[]
  }
  const byDate = new Map<string, number>()
  for (const id of chainIds(goal)) {
    const source = id === goal.id ? goal.source : ((db.prepare('SELECT source FROM custom_goals WHERE id = ?').get(id) as { source: string | null } | undefined)?.source ?? null)
    for (const d of goalDays(id, source, start, end)) byDate.set(d.date, (byDate.get(d.date) ?? 0) + d.value)
  }
  return [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value, amount: 0 }))
}

/**
 * How each of your own goals did over a year. Daily, weekly and monthly goals report how many days, weeks or months
 * met the target. Periods before the goal was made (or first logged) are left out, and a period still running only
 * counts once it is met, or once a limit has been passed.
 */
export function customGoalsYear(year: number, today: string = isoLocal(new Date())) {
  const db = getDb()
  const start = `${year}-01-01`
  const end = `${year}-12-31`
  const goals = db.prepare('SELECT * FROM custom_goals ORDER BY sort_order, id').all() as Array<GoalRow & { created_at: string; stopped_year: number | null }>
  const out: Array<Record<string, unknown>> = []
  for (const g of goals) {
    const made = (g.created_at ?? '').slice(0, 10)
    if (made > end) continue
    if (g.stopped_year != null && year >= g.stopped_year) continue
    const base = {
      id: g.id, label: g.label, period: g.period, input_type: g.input_type, direction: g.direction, unit: g.unit,
      target: g.target, amount_target: g.amount_target, amount_unit: g.amount_unit,
    }
    if (g.input_type === 'quit') {
      if (!g.quit_since || g.quit_since > end) continue
      const until = today < end ? today : end
      out.push({ ...base, quit_days: Math.max(0, daysBetween(g.quit_since, until)), best_days: g.best_days ?? 0 })
      continue
    }
    if (g.input_type === 'weight') {
      const weights = db.prepare('SELECT weight_kg FROM body_metrics WHERE weight_kg IS NOT NULL AND date >= ? AND date <= ? ORDER BY date').all(start, end) as Array<{ weight_kg: number }>
      if (weights.length === 0) continue
      out.push({ ...base, weight_start: weights[0].weight_kg, weight_end: weights[weights.length - 1].weight_kg })
      continue
    }
    const days = dailyValues(g, start, end)
    if (g.input_type === 'mood') {
      if (days.length === 0) continue
      out.push({ ...base, days_logged: days.length, average: r1(days.reduce((n, d) => n + d.value, 0) / days.length) })
      continue
    }
    const total = days.reduce((n, d) => n + d.value, 0)
    const amount = days.reduce((n, d) => n + d.amount, 0)
    const entry: Record<string, unknown> = { ...base, total: r3(total), amount_total: r3(amount), days_logged: days.length }
    const both = g.input_type === 'both'
    if (g.period === 'year') {
      // a yearly goal is one period: how far along it is
      entry.met = g.direction === 'below' ? total <= g.target : total >= g.target && (!both || amount >= (g.amount_target ?? 0))
      out.push(entry)
      continue
    }
    const periods = periodStarts(g.period as FitnessPeriod, start, end)
      .map((d) => periodBounds(g.period as FitnessPeriod, d))
      .filter((b) => b.start <= today)
      .map((b) => {
        const inside = days.filter((d) => d.date >= b.start && d.date <= b.end)
        const value = inside.reduce((n, d) => n + d.value, 0)
        const amt = inside.reduce((n, d) => n + d.amount, 0)
        const met = g.direction === 'below' ? value <= g.target : value >= g.target && (!both || amt >= (g.amount_target ?? 0))
        return { ...b, met, complete: b.end < today, logged: inside.length > 0 }
      })
      // leave out periods before the goal existed, unless something was logged in them
      .filter((p) => p.end >= made || p.logged)
    // A period still running counts once a target is met, or once a limit is passed
    const counted = periods.filter((p) => p.complete || (g.direction === 'below' ? !p.met : p.met))
    if (counted.length === 0 && days.length === 0) continue
    entry.met_periods = counted.filter((p) => p.met).length
    entry.total_periods = counted.length
    out.push(entry)
  }
  return out
}
