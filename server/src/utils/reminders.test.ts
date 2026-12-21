import { getDb, initDb } from '../db/database'
import { getPrefs, isLogged, localTime, runReminders } from './reminders'
import type { PushPayload } from './reminders'

const DAY = '2035-01-15' // winter: London time is the same as UTC

function clean() {
  const db = getDb()
  db.prepare("DELETE FROM activity_entries WHERE date LIKE '2035-%'").run()
  db.prepare("DELETE FROM habit_logs WHERE date LIKE '2035-%'").run()
  db.prepare("DELETE FROM drink_entries WHERE date LIKE '2035-%'").run()
  db.prepare("DELETE FROM food_entries WHERE date LIKE '2035-%'").run()
  db.prepare("DELETE FROM food_days WHERE date LIKE '2035-%'").run()
  db.prepare("DELETE FROM workout_sets WHERE date LIKE '2035-%'").run()
  db.prepare("DELETE FROM reminder_log WHERE date LIKE '2035-%'").run()
  db.prepare('DELETE FROM reminder_prefs').run()
  db.prepare("DELETE FROM app_settings WHERE key = 'timezone'").run()
}
beforeAll(() => initDb())
beforeEach(clean)
afterAll(clean)

const at = (hhmm: string, day = DAY) => new Date(`${day}T${hhmm}:00Z`)

function recorder(reach = 1) {
  const sent: PushPayload[] = []
  return { sent, send: async (p: PushPayload) => { sent.push(p); return reach } }
}

describe('local time', () => {
  it('gives the date and minutes in a time zone, across summer time and midnight', () => {
    expect(localTime(new Date('2035-07-02T11:30:00Z'), 'Europe/London')).toEqual({ date: '2035-07-02', minutes: 12 * 60 + 30 })
    expect(localTime(new Date('2035-01-15T11:30:00Z'), 'Europe/London')).toEqual({ date: '2035-01-15', minutes: 11 * 60 + 30 })
    expect(localTime(new Date('2035-07-02T23:30:00Z'), 'Europe/London')).toEqual({ date: '2035-07-03', minutes: 30 })
  })
})

describe('what counts as logged', () => {
  it('exercise: any activity, a weights session or logged sets', () => {
    const db = getDb()
    expect(isLogged('exercise', DAY)).toBe(false)
    db.prepare("INSERT INTO activity_entries (date, type, km, minutes) VALUES (?, 'Walk', 2, 30)").run(DAY)
    expect(isLogged('exercise', DAY)).toBe(true)
    db.prepare('DELETE FROM activity_entries').run()
    db.prepare("INSERT INTO habit_logs (date, habit_key, value) VALUES (?, 'weights_session', 1)").run(DAY)
    expect(isLogged('exercise', DAY)).toBe(true)
    db.prepare("DELETE FROM habit_logs WHERE date LIKE '2035-%'").run()
    db.prepare("INSERT INTO workout_sets (date, exercise, kg, reps) VALUES (?, 'Squat', 50, 8)").run(DAY)
    expect(isLogged('exercise', DAY)).toBe(true)
  })

  it('food: any food entry or a saved day', () => {
    const db = getDb()
    expect(isLogged('food', DAY)).toBe(false)
    db.prepare("INSERT INTO food_entries (date, name, kcal, protein_g) VALUES (?, 'Toast', 100, 4)").run(DAY)
    expect(isLogged('food', DAY)).toBe(true)
  })

  it('water: anything logged. press-ups: the target reached', () => {
    const db = getDb()
    db.prepare("INSERT INTO habit_logs (date, habit_key, value) VALUES (?, 'water_ml', 0)").run(DAY)
    expect(isLogged('water', DAY)).toBe(false)
    db.prepare("UPDATE habit_logs SET value = 250 WHERE date = ? AND habit_key = 'water_ml'").run(DAY)
    expect(isLogged('water', DAY)).toBe(true)

    const target = Number((db.prepare("SELECT value FROM app_settings WHERE key = 'pressups_target'").get() as { value: string }).value)
    db.prepare("INSERT INTO habit_logs (date, habit_key, value) VALUES (?, 'pressups', ?)").run(DAY, target - 1)
    expect(isLogged('pressups', DAY)).toBe(false)
    db.prepare("UPDATE habit_logs SET value = ? WHERE date = ? AND habit_key = 'pressups'").run(target, DAY)
    expect(isLogged('pressups', DAY)).toBe(true)
  })

  it('alcohol: a drink, a drink-free day, or units entered the old way', () => {
    const db = getDb()
    expect(isLogged('alcohol', DAY)).toBe(false)
    db.prepare("INSERT INTO habit_logs (date, habit_key, value) VALUES (?, 'drink_free', 1)").run(DAY)
    expect(isLogged('alcohol', DAY)).toBe(true)
    db.prepare("DELETE FROM habit_logs WHERE date LIKE '2035-%'").run()
    db.prepare("INSERT INTO drink_entries (date, name, units) VALUES (?, 'Wine', 2)").run(DAY)
    expect(isLogged('alcohol', DAY)).toBe(true)
  })
})

describe('runReminders', () => {
  it('sends nothing before the time, then the reminder once it is due', async () => {
    const r = recorder()
    expect(await runReminders(at('10:29'), r.send)).toBeNull()
    expect(await runReminders(at('10:30'), r.send)).toBe('pressups')
    expect(r.sent).toHaveLength(1)
    expect(r.sent[0]).toMatchObject({ title: 'Do your press-ups', tag: 'reminder-pressups' })
  })

  it('sends each reminder only once a day', async () => {
    const r = recorder()
    await runReminders(at('10:30'), r.send)
    expect(await runReminders(at('10:31'), r.send)).toBeNull()
    expect(await runReminders(at('11:00'), r.send)).toBeNull()
    expect(r.sent).toHaveLength(1)
    // ...and again the next day
    expect(await runReminders(at('10:30', '2035-01-16'), r.send)).toBe('pressups')
  })

  it('skips a reminder for something already logged', async () => {
    getDb().prepare("INSERT INTO activity_entries (date, type, km, minutes) VALUES (?, 'Run', 5, 30)").run(DAY)
    const r = recorder()
    expect(await runReminders(at('12:30'), r.send)).toBeNull()
    expect(r.sent).toHaveLength(0)
  })

  it('does not send a reminder that is switched off', async () => {
    getDb().prepare("INSERT INTO reminder_prefs (kind, enabled, time) VALUES ('food', 0, '17:30')").run()
    const r = recorder()
    expect(await runReminders(at('17:30'), r.send)).toBeNull()
  })

  it('uses the time you set', async () => {
    getDb().prepare("INSERT INTO reminder_prefs (kind, enabled, time) VALUES ('food', 1, '16:00')").run()
    const r = recorder()
    expect(await runReminders(at('16:00'), r.send)).toBe('food')
    expect(getPrefs().find((p) => p.kind === 'food')?.time).toBe('16:00')
  })

  it('sends one at a time when several are due together', async () => {
    const db = getDb()
    db.prepare("INSERT INTO reminder_prefs (kind, enabled, time) VALUES ('food', 1, '12:30'), ('water', 1, '12:30')").run()
    const r = recorder()
    const first = await runReminders(at('12:30'), r.send)
    const second = await runReminders(at('12:31'), r.send)
    const third = await runReminders(at('12:32'), r.send)
    expect([first, second, third].sort()).toEqual(['exercise', 'food', 'water'])
    expect(r.sent).toHaveLength(3)
  })

  it('is still sent late within two hours, then given up on', async () => {
    const r = recorder()
    expect(await runReminders(at('14:31'), r.send)).toBeNull() // press-ups ended 12:30, exercise ended 14:30
    expect(await runReminders(at('14:29'), r.send)).toBe('exercise')
  })

  it('uses the saved time zone', async () => {
    const r = recorder()
    // 11:30 UTC is 12:30 in London in summer, when exercise is due and the press-ups window has ended;
    // in winter it is 11:30, still inside the press-ups window
    expect(await runReminders(at('11:30', '2035-01-15'), r.send)).toBe('pressups') // 11:30 is inside the press-ups window
    expect(r.sent.map((p) => p.tag)).toEqual(['reminder-pressups'])
    expect(await runReminders(at('11:30', '2035-07-02'), r.send)).toBe('exercise')
    getDb().prepare("INSERT INTO app_settings (key, value) VALUES ('timezone', 'America/New_York')").run()
    // 11:30 UTC in July is 07:30 in New York, before any reminder is due
    expect(await runReminders(at('11:30', '2035-07-03'), r.send)).toBeNull()
  })

  it('does not record a reminder that reached no device, so it is tried again', async () => {
    const none = recorder(0)
    expect(await runReminders(at('10:30'), none.send)).toBeNull()
    const ok = recorder(1)
    expect(await runReminders(at('10:31'), ok.send)).toBe('pressups')
  })
})
