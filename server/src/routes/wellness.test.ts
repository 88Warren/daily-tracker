import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'
import { getISOWeekBounds } from '../utils/dates'

const clean = () => {
  getDb().prepare('DELETE FROM daily_wellness').run()
  getDb().prepare("DELETE FROM app_settings WHERE key IN ('steps_target', 'sleep_target')").run()
}
beforeEach(clean)
afterAll(clean)

const put = (date: string, steps: number | null, sleep: number | null, garminGoal: number | null = 8000) =>
  getDb().prepare('INSERT INTO daily_wellness (date, steps, step_goal, sleep_minutes) VALUES (?, ?, ?, ?)').run(date, steps, garminGoal, sleep)
const addDays = (day: string, n: number) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

describe('steps and sleep goals', () => {
  it("uses Garmin's step goal until you set your own, and has no sleep goal until set", async () => {
    put('2039-05-02', 9000, 420)
    expect((await request(app).get('/api/wellness').query({ date: '2039-05-02' })).body).toMatchObject({ step_goal: 8000, sleep_goal_minutes: null })
    await request(app).put('/api/settings').send({ steps_target: 12000, sleep_target: 7.5 })
    expect((await request(app).get('/api/wellness').query({ date: '2039-05-02' })).body).toMatchObject({ step_goal: 12000, sleep_goal_minutes: 450 })
  })
  it('clears a goal when sent empty, and refuses ones that are not sensible', async () => {
    await request(app).put('/api/settings').send({ steps_target: 10000 })
    await request(app).put('/api/settings').send({ steps_target: null })
    expect((await request(app).get('/api/settings')).body.settings.steps_target).toBeUndefined()
    for (const bad of [{ steps_target: 5 }, { steps_target: 'lots' }, { sleep_target: 30 }, { sleep_target: 0 }]) {
      expect((await request(app).put('/api/settings').send(bad)).status).toBe(400)
    }
  })
})

describe('GET /api/wellness/week', () => {
  const { start, end } = getISOWeekBounds()
  it('adds up the week, averaging only the days that have data', async () => {
    put(start, 10000, 480)
    put(addDays(start, 1), 6000, 360)
    put(addDays(start, 2), null, 420)
    put(addDays(start, -1), 99999, 600) // last week: not counted
    await request(app).put('/api/settings').send({ sleep_target: 7 })
    const w = (await request(app).get('/api/wellness/week')).body
    expect(w).toMatchObject({
      start, end, has_data: true,
      steps_total: 16000, steps_days: 2, steps_average: 8000,
      step_goal: null, steps_goal_met: 1, // against Garmin's 8000 for each day
      sleep_nights: 3, sleep_average_minutes: 420, sleep_goal_minutes: 420, sleep_goal_met: 2,
    })
    expect(w.days).toHaveLength(3)
  })
  it('counts the goal met against your own steps goal when set', async () => {
    put(start, 10000, null)
    put(addDays(start, 1), 12500, null)
    await request(app).put('/api/settings').send({ steps_target: 12000 })
    expect((await request(app).get('/api/wellness/week')).body).toMatchObject({ step_goal: 12000, steps_goal_met: 1, sleep_average_minutes: null })
  })
  it('takes another week, and refuses a badly written one', async () => {
    put('2039-01-03', 5000, 400) // Monday of 2039-W01
    expect((await request(app).get('/api/wellness/week').query({ week: '2039-W01' })).body).toMatchObject({ start: '2039-01-03', steps_total: 5000 })
    expect((await request(app).get('/api/wellness/week').query({ week: 'next' })).status).toBe(400)
  })
})

describe('trends', () => {
  it('returns daily steps and sleep in hours for History', async () => {
    put('2039-06-01', 7000, 450)
    put('2039-06-02', null, 400)
    const t = (await request(app).get('/api/trends').query({ start: '2039-06-01', end: '2039-06-30' })).body
    expect(t.steps_daily).toEqual([{ date: '2039-06-01', value: 7000 }])
    expect(t.sleep_daily).toEqual([{ date: '2039-06-01', value: 7.5 }, { date: '2039-06-02', value: 6.7 }])
    expect(t.has).toMatchObject({ steps: true, sleep: true })
  })
})
