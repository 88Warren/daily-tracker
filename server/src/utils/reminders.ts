import { getDb } from '../db/database'
import { GoalRow, parseDate, withProgress } from './customGoals'
import { featureByKey } from './builtinGoals'
import { FitnessGoalRow, fitnessGoalWithProgress } from './fitnessGoals'

export type ReminderKind = 'exercise' | 'food' | 'water' | 'pressups' | 'alcohol'

export interface Reminder {
  kind: ReminderKind
  label: string
  /** When it is sent unless you change it, spread through the day. */
  defaultTime: string
  title: string
  body: string
  /** The page the notification opens. */
  url: string
}

export const REMINDERS: Reminder[] = [
  { kind: 'pressups', label: 'Press-ups', defaultTime: '10:30', title: 'Do your press-ups', body: 'Then log them.', url: '/' },
  { kind: 'exercise', label: 'Exercise', defaultTime: '12:30', title: 'Log your exercise', body: 'A run, a walk or weights. Aim to be done before 2pm.', url: '/' },
  { kind: 'food', label: 'Food', defaultTime: '17:30', title: 'Log your food', body: 'Calories and protein for today, before 7pm.', url: '/food' },
  { kind: 'water', label: 'Water', defaultTime: '18:45', title: 'Log your water', body: 'Water for today, before 8pm.', url: '/food' },
  { kind: 'alcohol', label: 'Alcohol', defaultTime: '21:00', title: "Log today's alcohol", body: 'Add your drinks, or mark a drink-free day.', url: '/' },
]

export const REMINDER_KINDS = REMINDERS.map((r) => r.kind)

/** A reminder is still sent for this long after its time, in case the server was briefly down. */
const WINDOW_MINUTES = 120

export interface ReminderPref { kind: ReminderKind; enabled: boolean; time: string }

export function getPrefs(): ReminderPref[] {
  const db = getDb()
  const rows = db.prepare('SELECT kind, enabled, time FROM reminder_prefs').all() as Array<{ kind: string; enabled: number; time: string }>
  const byKind = new Map(rows.map((r) => [r.kind, r]))
  return REMINDERS.map((r) => {
    const saved = byKind.get(r.kind)
    return { kind: r.kind, enabled: saved ? saved.enabled === 1 : true, time: saved?.time ?? r.defaultTime }
  })
}

export function getTimezone(): string {
  const row = getDb().prepare("SELECT value FROM app_settings WHERE key = 'timezone'").get() as { value: string } | undefined
  return row?.value && isValidTimezone(row.value) ? row.value : 'Europe/London'
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** The date and minutes since midnight at `now` in a time zone. */
export function localTime(now: Date, timeZone: string): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minutes: Number(get('hour')) * 60 + Number(get('minute')) }
}

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

const count = (sql: string, ...args: unknown[]) => (getDb().prepare(sql).get(...args) as { n: number }).n
const habit = (key: string, date: string) =>
  (getDb().prepare('SELECT value FROM habit_logs WHERE date = ? AND habit_key = ?').get(date, key) as { value: number } | undefined)?.value ?? 0

/** Whether the thing a reminder is about has already been logged for that date. */
export function isLogged(kind: ReminderKind, date: string): boolean {
  switch (kind) {
    case 'exercise':
      return count('SELECT COUNT(*) AS n FROM activity_entries WHERE date = ?', date) > 0
        || habit('weights_session', date) >= 1
        || count('SELECT COUNT(*) AS n FROM workout_sets WHERE date = ?', date) > 0
    case 'food':
      return count('SELECT COUNT(*) AS n FROM food_entries WHERE date = ?', date) > 0
        || count('SELECT COUNT(*) AS n FROM food_days WHERE date = ?', date) > 0
    case 'water':
      return habit('water_ml', date) > 0
    case 'pressups': {
      const row = getDb().prepare("SELECT value FROM app_settings WHERE key = 'pressups_target'").get() as { value: string } | undefined
      const target = Number(row?.value)
      return habit('pressups', date) >= (Number.isFinite(target) && target > 0 ? target : 1)
    }
    case 'alcohol':
      return count('SELECT COUNT(*) AS n FROM drink_entries WHERE date = ?', date) > 0
        || habit('drink_free', date) >= 1
        || habit('alcohol_units', date) > 0
  }
}

export interface PushPayload { title: string; body: string; url: string; tag: string }
/** Sends to every device and returns how many it reached. */
export type Sender = (payload: PushPayload) => Promise<number>

// ── Reminders for your own goals ──────────────────────────────────────────────
const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay()

/** Whether a goal's reminder falls on this date: its weekdays, or its day of the month. */
export function goalIsDueOn(g: Pick<GoalRow, 'period' | 'remind_days'>, date: string): boolean {
  const days = g.remind_days ? g.remind_days.split(',') : []
  if (g.period === 'month' || g.period === 'year') return Number(date.slice(8, 10)) === Number(days[0] ?? 1)
  const today = String(weekdayOf(date))
  if (g.period === 'week') return (days.length ? days : ['0']).includes(today) // a weekly goal with no day is checked on Sundays
  return days.length === 0 || days.includes(today)
}

const round1 = (n: number) => Math.round(n * 10) / 10
const PAGE: Record<string, string> = { day: '/', week: '/week', month: '/month', year: '/month' }

/** What to say for a goal, or null when there is nothing to remind about because it is already done. */
function goalMessage(g: GoalRow, date: string): { title: string; body: string; url: string } | null {
  const p = withProgress(g, parseDate(date)) as Record<string, number>
  const url = PAGE[g.period] ?? '/'
  if (g.input_type === 'quit') return { title: g.label, body: `Day ${p.quit_days} and going. Keep it up.`, url }
  if (g.input_type === 'mood') return p.today_value > 0 ? null : { title: g.label, body: 'How are you feeling today?', url }
  if (g.input_type === 'weight') {
    const weighed = getDb().prepare('SELECT 1 FROM body_metrics WHERE date = ? AND weight_kg IS NOT NULL').get(date)
    return weighed ? null : { title: g.label, body: 'Time to log your weight.', url }
  }
  if (g.input_type === 'both') {
    const sessions = p.current
    const amount = (p as unknown as { amount_current: number }).amount_current
    const left = (g.amount_target ?? 0)
    if (sessions >= g.target && amount >= left) return null
    const noun = g.unit ? ` ${g.unit}` : ' sessions'
    const au = g.amount_unit ? ` ${g.amount_unit}` : ''
    return { title: g.label, body: `${round1(sessions)} of ${round1(g.target)}${noun}, ${round1(amount)} of ${round1(left)}${au} so far.`, url }
  }
  const unit = g.unit ? ` ${g.unit}` : ''
  if (g.direction === 'below') {
    return p.today_value > 0 ? null : { title: g.label, body: `Log it today to keep your total right. Your limit is ${round1(g.target)}${unit}.`, url }
  }
  if (p.current >= g.target) return null
  return g.input_type === 'toggle'
    ? { title: g.label, body: 'Not done yet.', url }
    : { title: g.label, body: `${round1(p.current)} of ${round1(g.target)}${unit} so far.`, url }
}

/** What to say for a run or walk goal, or null when it is met or a session is already logged today. */
function fitnessMessage(g: FitnessGoalRow, date: string): { title: string; body: string; url: string } | null {
  const p = fitnessGoalWithProgress(g, parseDate(date))
  if (p.met) return null
  const types = g.activities.split(',').filter(Boolean)
  if (types.length && count(`SELECT COUNT(*) AS n FROM activity_entries WHERE date = ? AND type IN (${types.map(() => '?').join(',')})`, date, ...types) > 0) return null
  const left = p.measures.filter((m) => !m.met).length
  return { title: g.label, body: left === 1 ? 'One target still to reach.' : `${left} targets still to reach.`, url: '/' }
}
/** Whether the thing a built-in tracker's reminder is about has already been logged for that date. */
function builtInDone(key: string, date: string): boolean {
  switch (key) {
    case 'run': return count("SELECT COUNT(*) AS n FROM activity_entries WHERE date = ? AND type = 'Run'", date) > 0 || habit('run_miles', date) > 0
    case 'walk': return count("SELECT COUNT(*) AS n FROM activity_entries WHERE date = ? AND type = 'Walk'", date) > 0 || habit('walk_miles', date) > 0
    case 'weights': return habit('weights_session', date) >= 1
    case 'pressups': return isLogged('pressups', date)
    case 'alcohol': return isLogged('alcohol', date)
    case 'water': return isLogged('water', date)
    case 'calories':
    case 'protein': return isLogged('food', date)
    default: return false // books and audiobooks: there is no "done" for the day, so the reminder is sent
  }
}

export interface RunOptions {
  /** The original account's own reminders (press-ups, food, water...). New accounts only get reminders for their goals. */
  builtins?: boolean
}

/**
 * Sends the next reminder that is due and not yet done, if any. One per call, so reminders set for the
 * same time arrive a minute apart instead of together. A reminder is only recorded once it has reached
 * a device, so one that could not be sent is tried again until its window ends.
 * Returns what was sent: a reminder kind, or goal:<id> for a goal.
 */
export async function runReminders(now: Date, send: Sender, opts: RunOptions = { builtins: true }): Promise<string | null> {
  const db = getDb()
  const { date, minutes } = localTime(now, getTimezone())
  const sent = new Set((db.prepare('SELECT kind FROM reminder_log WHERE date = ?').all(date) as Array<{ kind: string }>).map((r) => r.kind))
  const inWindow = (time: string) => minutes >= toMinutes(time) && minutes < toMinutes(time) + WINDOW_MINUTES

  interface Item { key: string; time: string; message: () => { title: string; body: string; url: string } | null; tag: string }
  const items: Item[] = []
  if (opts.builtins !== false) {
    for (const pref of getPrefs()) {
      const reminder = REMINDERS.find((r) => r.kind === pref.kind) as Reminder
      if (!pref.enabled) continue
      items.push({
        key: pref.kind, time: pref.time, tag: `reminder-${pref.kind}`,
        message: () => (isLogged(pref.kind, date) ? null : { title: reminder.title, body: reminder.body, url: reminder.url }),
      })
    }
  }
  const builtIns = db.prepare('SELECT feature_key, time, days FROM builtin_reminders').all() as Array<{ feature_key: string; time: string; days: string | null }>
  for (const r of builtIns) {
    const f = featureByKey(r.feature_key)
    if (!f || !goalIsDueOn({ period: 'day', remind_days: r.days }, date)) continue
    items.push({
      key: `builtin:${r.feature_key}`, time: r.time, tag: `builtin-${r.feature_key}`,
      message: () => (builtInDone(r.feature_key, date) ? null : f.reminder),
    })
  }
  const goals = db.prepare('SELECT * FROM custom_goals WHERE remind_time IS NOT NULL').all() as GoalRow[]
  for (const g of goals) {
    if (!goalIsDueOn(g, date)) continue
    items.push({ key: `goal:${g.id}`, time: g.remind_time as string, tag: `goal-${g.id}`, message: () => goalMessage(g, date) })
  }

  // Run and walk goals remind on chosen weekdays, and stay quiet once every target is met or a session is logged today
  const fitness = db.prepare('SELECT * FROM fitness_goals WHERE remind_time IS NOT NULL').all() as FitnessGoalRow[]
  for (const g of fitness) {
    if (!goalIsDueOn({ period: 'day', remind_days: g.remind_days }, date)) continue
    items.push({
      key: `fitness:${g.id}`, time: g.remind_time as string, tag: `fitness-${g.id}`,
      message: () => fitnessMessage(g, date),
    })
  }
  const due = items
    .filter((i) => !sent.has(i.key) && inWindow(i.time))
    .sort((a, b) => toMinutes(a.time) - toMinutes(b.time))
  for (const item of due) {
    const message = item.message()
    if (!message) continue
    const delivered = await send({ ...message, tag: item.tag })
    if (delivered > 0) {
      db.prepare('INSERT OR IGNORE INTO reminder_log (date, kind) VALUES (?, ?)').run(date, item.key)
      return item.key
    }
    return null
  }
  return null
}
