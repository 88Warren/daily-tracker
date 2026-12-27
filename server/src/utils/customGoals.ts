import { getDb } from '../db/database'

/** How a goal is logged. quit, mood and weight are special: they do not add up amounts like the first three. */
export const INPUT_TYPES = ['counter', 'toggle', 'value', 'quit', 'mood', 'weight'] as const
export type InputType = (typeof INPUT_TYPES)[number]
/** Types that live on the Today page and have no weekly or monthly roll-up. */
export const DAILY_ONLY_TYPES: readonly string[] = ['quit', 'mood', 'weight']
/** Types whose entries are one number per goal per day in custom_goal_logs. */
export const LOGGED_TYPES: readonly string[] = ['counter', 'toggle', 'value', 'mood']

export interface GoalRow {
  id: number
  period: 'day' | 'week' | 'month' | 'year'
  label: string
  unit: string
  target: number
  input_type: InputType
  step: number
  direction: 'above' | 'below'
  display: string
  rollup: number
  fed_by_id: number | null
  q1: number | null
  q2: number | null
  q3: number | null
  q4: number | null
  sort_order: number
  /** quit goals: the day the habit was stopped, and the longest run so far */
  quit_since: string | null
  best_days: number
  /** body weight goals: the weight when the goal was made */
  start_value: number | null
  /** reminder: time like 18:30, and which days (weekdays 0-6 for daily and weekly goals, a day of the month for the rest) */
  remind_time: string | null
  remind_days: string | null
}

// ── Date helpers (local time, so dates never shift across midnight/UTC) ──────
export const pad = (n: number) => String(n).padStart(2, '0')
export const isoLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export function parseDate(s?: unknown): Date {
  if (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  const n = new Date()
  return new Date(n.getFullYear(), n.getMonth(), n.getDate())
}
export function weekBounds(d: Date) {
  const diff = d.getDay() === 0 ? -6 : 1 - d.getDay()
  const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diff)
  const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6)
  return { start: isoLocal(mon), end: isoLocal(sun) }
}
/** Whole days from one ISO date to another. */
export function daysBetween(from: string, to: string): number {
  const a = parseDate(from)
  const b = parseDate(to)
  return Math.round((b.getTime() - a.getTime()) / 86_400_000)
}

// ── Computed progress ────────────────────────────────────────────────────────
export function withProgress(g: GoalRow, date: Date) {
  const db = getDb()
  const sum = (goalId: number, start: string, end: string) =>
    (db.prepare('SELECT COALESCE(SUM(value), 0) AS t FROM custom_goal_logs WHERE goal_id = ? AND date >= ? AND date <= ?')
      .get(goalId, start, end) as { t: number }).t
  const day = isoLocal(date)
  const week = weekBounds(date)
  const y = date.getFullYear()
  const month = `${y}-${pad(date.getMonth() + 1)}`
  const out: Record<string, unknown> = {
    ...g,
    rollup: !!g.rollup,
    today_value: sum(g.id, day, day),
  }
  if (g.input_type === 'quit') {
    const days = g.quit_since ? Math.max(0, daysBetween(g.quit_since, day)) : 0
    out.quit_days = days
    out.best_days = Math.max(g.best_days ?? 0, days)
    out.current = days
  } else if (g.input_type === 'weight') {
    // Weight is logged with the body metrics, so it also feeds the weight chart on History
    const latest = db.prepare('SELECT weight_kg FROM body_metrics WHERE weight_kg IS NOT NULL AND date <= ? ORDER BY date DESC LIMIT 1')
      .get(day) as { weight_kg: number } | undefined
    out.latest_weight = latest?.weight_kg ?? null
    out.current = latest?.weight_kg ?? 0
  } else if (g.period === 'day') {
    out.current = out.today_value
    out.week_total = sum(g.id, week.start, week.end)
    out.week_target = g.target * 7
  } else {
    // Weekly, monthly and yearly goals add up their own logs plus those of the goals that fill them in
    const feeder = g.fed_by_id
      ? (db.prepare('SELECT id, label FROM custom_goals WHERE id = ?').get(g.fed_by_id) as { id: number; label: string } | undefined)
      : undefined
    const total = (goalId: number, start: string, end: string, depth = 0): number => {
      const next = depth < 4
        ? (db.prepare('SELECT fed_by_id FROM custom_goals WHERE id = ?').get(goalId) as { fed_by_id: number | null } | undefined)?.fed_by_id
        : null
      return sum(goalId, start, end) + (next ? total(next, start, end, depth + 1) : 0)
    }
    if (g.period === 'week') {
      out.current = total(g.id, week.start, week.end)
    } else if (g.period === 'month') {
      out.current = total(g.id, `${month}-01`, `${month}-31`)
    } else {
      out.current = total(g.id, `${y}-01-01`, `${y}-12-31`)
      out.month_total = total(g.id, `${month}-01`, `${month}-31`)
    }
    out.fed_by_label = feeder?.label ?? null
  }
  return out
}
