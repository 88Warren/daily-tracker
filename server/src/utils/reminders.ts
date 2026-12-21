import { getDb } from '../db/database'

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

/**
 * Sends the next reminder that is due and not yet done, if any. One per call, so reminders set for the
 * same time arrive a minute apart instead of together. A reminder is only recorded once it has reached
 * a device, so one that could not be sent is tried again until its window ends.
 */
export async function runReminders(now: Date, send: Sender): Promise<ReminderKind | null> {
  const db = getDb()
  const { date, minutes } = localTime(now, getTimezone())
  const sent = new Set((db.prepare('SELECT kind FROM reminder_log WHERE date = ?').all(date) as Array<{ kind: string }>).map((r) => r.kind))

  const due = getPrefs()
    .filter((p) => p.enabled && !sent.has(p.kind))
    .filter((p) => minutes >= toMinutes(p.time) && minutes < toMinutes(p.time) + WINDOW_MINUTES)
    .sort((a, b) => toMinutes(a.time) - toMinutes(b.time))

  for (const pref of due) {
    if (isLogged(pref.kind, date)) continue
    const reminder = REMINDERS.find((r) => r.kind === pref.kind) as Reminder
    const delivered = await send({ title: reminder.title, body: reminder.body, url: reminder.url, tag: `reminder-${reminder.kind}` })
    if (delivered > 0) {
      db.prepare('INSERT OR IGNORE INTO reminder_log (date, kind) VALUES (?, ?)').run(date, pref.kind)
      return pref.kind
    }
    return null
  }
  return null
}
