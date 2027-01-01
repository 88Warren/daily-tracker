import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'
import { runReminders } from '../utils/reminders'
import type { PushPayload } from '../utils/reminders'

const year = new Date().getFullYear()
const find = (res: request.Response, key: string) => res.body.features.find((f: { key: string }) => f.key === key)

beforeEach(() => {
  // Behave like a new account: every built-in card hidden, nothing set
  const db = getDb()
  db.prepare("INSERT INTO ui_layout (key, value) VALUES ('hidden', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(JSON.stringify(['day:run', 'week:run_miles', 'day:calories', 'month:books', 'day:alcohol', 'week:alcohol', 'week:drink_free', 'month:alcohol', 'day:pressups']))
  db.prepare("DELETE FROM weekly_goal_targets WHERE goal_key = 'run_miles'").run()
  db.prepare('DELETE FROM builtin_reminders').run()
  db.prepare("DELETE FROM reminder_log WHERE date LIKE '2037-%'").run()
  db.prepare("DELETE FROM activity_entries WHERE date LIKE '2037-%'").run()
  db.prepare("DELETE FROM goal_targets WHERE goal_key IN ('running_miles','books','alcohol_units')").run()
  db.prepare("DELETE FROM app_settings WHERE key IN ('kcal_target','pressups_target','alcohol_weekly_target','track_food','track_water')").run()
})
afterAll(() => {
  const db = getDb()
  db.prepare("DELETE FROM ui_layout WHERE key = 'hidden'").run()
  db.prepare("DELETE FROM weekly_goal_targets WHERE goal_key = 'run_miles' AND year = ?").run(year)
})

describe('/api/builtin-goals', () => {
  it('lists the features with whether each is on', async () => {
    const res = await request(app).get('/api/builtin-goals')
    expect(res.status).toBe(200)
    expect(find(res, 'run')).toMatchObject({ enabled: false, label: 'Run' })
    expect(find(res, 'run').targets.map((t: { id: string }) => t.id)).toEqual(['weekly', 'yearly'])
  })

  it('switches a feature on: shows its cards and sets its targets', async () => {
    const res = await request(app).put('/api/builtin-goals/run').send({ targets: { weekly: 8, yearly: 300 } })
    expect(res.status).toBe(200)
    expect(find(res, 'run').enabled).toBe(true)
    expect(find(res, 'run').targets.map((t: { value: number }) => t.value)).toEqual([8, 300])
    const hidden = (await request(app).get('/api/layout')).body.hidden
    expect(hidden).not.toContain('day:run')
    expect(hidden).not.toContain('week:run_miles')
    expect(hidden).toContain('day:calories') // others stay off
    const weekly = await request(app).get(`/api/goals/weekly?week=${year}-W10`)
    expect(weekly.body.goals.find((g: { goal_key: string }) => g.goal_key === 'run_miles').target).toBe(8)
    const yearly = await request(app).get(`/api/goals/yearly?year=${year}`)
    expect(yearly.body.goals.find((g: { goal_key: string }) => g.goal_key === 'running_miles').target).toBe(300)
  })

  it('uses the defaults when no targets are given, and a blank optional target means no goal', async () => {
    const res = await request(app).put('/api/builtin-goals/run').send({ targets: { yearly: null } })
    expect(find(res, 'run').targets.map((t: { value: number | null }) => t.value)).toEqual([6, null])
  })

  it('sets a setting target, and turns the food tracker on for calories', async () => {
    const res = await request(app).put('/api/builtin-goals/calories').send({ targets: { daily: 1800 } })
    expect(find(res, 'calories')).toMatchObject({ enabled: true })
    const settings = (await request(app).get('/api/settings')).body.settings
    expect(settings.kcal_target).toBe(1800)
    expect(settings.track_food).toBe(1)
  })

  it('sets a stay-under yearly goal in the right direction', async () => {
    await request(app).put('/api/builtin-goals/alcohol').send({ targets: { weekly: 10, yearly: 300 } })
    const yearly = await request(app).get(`/api/goals/yearly?year=${year}`)
    expect(yearly.body.goals.find((g: { goal_key: string }) => g.goal_key === 'alcohol_units')).toMatchObject({ direction: 'below', target: 300 })
    expect((await request(app).get('/api/settings')).body.settings.alcohol_weekly_target).toBe(10)
    const hidden = (await request(app).get('/api/layout')).body.hidden
    for (const id of ['day:alcohol', 'week:alcohol', 'week:drink_free', 'month:alcohol']) expect(hidden).not.toContain(id)
  })

  it('switches a feature off again and hides its cards', async () => {
    await request(app).put('/api/builtin-goals/run').send({})
    const res = await request(app).delete('/api/builtin-goals/run')
    expect(find(res, 'run').enabled).toBe(false)
    expect((await request(app).get('/api/layout')).body.hidden).toEqual(expect.arrayContaining(['day:run', 'week:run_miles']))
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM weekly_goal_targets WHERE goal_key = 'run_miles'").get()).toEqual({ n: 0 })
  })

  it('turns the water tracker on and off with the water feature', async () => {
    await request(app).put('/api/builtin-goals/water').send({ targets: { daily: null } })
    expect((await request(app).get('/api/settings')).body.settings.track_water).toBe(1)
    await request(app).delete('/api/builtin-goals/water')
    expect((await request(app).get('/api/settings')).body.settings.track_water).toBe(0)
  })

  it('rejects an unknown feature, a bad number, or a blank required target', async () => {
    expect((await request(app).put('/api/builtin-goals/nope').send({})).status).toBe(404)
    expect((await request(app).put('/api/builtin-goals/run').send({ targets: { weekly: -2 } })).status).toBe(400)
    expect((await request(app).put('/api/builtin-goals/run').send({ targets: { weekly: null } })).status).toBe(400)
  })
})

describe('reminders for built-in trackers', () => {
  const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00Z`) // January: London time equals UTC
  const recorder = () => {
    const sent: PushPayload[] = []
    return { sent, send: async (p: PushPayload) => { sent.push(p); return 1 } }
  }

  it('are saved with the feature and cleared when it is removed', async () => {
    const on = await request(app).put('/api/builtin-goals/run').send({ reminder: { time: '17:30', days: '1,3,5' } })
    expect(find(on, 'run').reminder).toEqual({ time: '17:30', days: '1,3,5' })
    const off = await request(app).put('/api/builtin-goals/run').send({ reminder: { time: null } })
    expect(find(off, 'run').reminder).toEqual({ time: null, days: null })
    await request(app).put('/api/builtin-goals/run').send({ reminder: { time: '08:00' } })
    const removed = await request(app).delete('/api/builtin-goals/run')
    expect(find(removed, 'run').reminder).toEqual({ time: null, days: null })
  })

  it('reject a bad time or weekday', async () => {
    expect((await request(app).put('/api/builtin-goals/run').send({ reminder: { time: '25:00' } })).status).toBe(400)
    expect((await request(app).put('/api/builtin-goals/run').send({ reminder: { time: '10:00', days: '8' } })).status).toBe(400)
    expect((await request(app).put('/api/builtin-goals/run').send({ reminder: { time: null, days: '1' } })).status).toBe(400)
  })

  it('are sent at their time on their days, and skipped once the thing is logged', async () => {
    await request(app).put('/api/builtin-goals/run').send({ reminder: { time: '17:30', days: '2' } }) // Tuesdays
    const r = recorder()
    // 2037-01-13 is a Tuesday, 2037-01-14 a Wednesday
    expect(await runReminders(at('2037-01-14', '17:31'), r.send, { builtins: false })).toBeNull()
    expect(await runReminders(at('2037-01-13', '17:00'), r.send, { builtins: false })).toBeNull()
    expect(await runReminders(at('2037-01-13', '17:31'), r.send, { builtins: false })).toBe('builtin:run')
    expect(r.sent[0]).toMatchObject({ title: 'Log your run', url: '/' })

    getDb().prepare("INSERT INTO activity_entries (date, type, km, minutes) VALUES ('2037-01-20', 'Run', 5, 30)").run()
    expect(await runReminders(at('2037-01-20', '17:31'), r.send, { builtins: false })).toBeNull() // already ran
    expect(r.sent).toHaveLength(1)
  })
})
