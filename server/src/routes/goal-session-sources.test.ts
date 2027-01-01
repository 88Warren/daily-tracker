import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

// 2026-03-09 to 2026-03-15 is one week: a Monday to a Sunday
const DAY = '2026-03-11'
afterEach(() => {
  const db = getDb()
  db.prepare('DELETE FROM custom_goal_logs').run()
  db.prepare('DELETE FROM custom_goal_sessions').run()
  db.prepare('DELETE FROM custom_goals').run()
  db.prepare('DELETE FROM workout_sessions').run()
  db.prepare("DELETE FROM habit_logs WHERE habit_key = 'weights_session'").run()
})
const session = (date: string, kind: string, minutes: number | null) =>
  getDb().prepare('INSERT INTO workout_sessions (date, kind, name, minutes) VALUES (?, ?, ?, ?)').run(date, kind, '', minutes)
async function goal(body: Record<string, unknown>) {
  const res = await request(app).post('/api/custom-goals').send({ label: 'Yoga', period: 'week', target: 3, ...body })
  expect(res.status).toBe(201)
  return res.body as { id: number }
}
const read = async (id: number, date = DAY) => (await request(app).get(`/api/custom-goals?date=${date}`)).body.goals.find((g: { id: number }) => g.id === id)

describe('goals filled in by workouts', () => {
  it('counts yoga sessions for a count goal, and ignores other kinds', async () => {
    const g = await goal({ input_type: 'counter', source: 'sessions:yoga' })
    session('2026-03-10', 'yoga', 45); session('2026-03-10', 'yoga', 20); session('2026-03-12', 'yoga', 30); session('2026-03-12', 'hiit', 20)
    const r = await read(g.id)
    expect(r).toMatchObject({ current: 3, source_label: 'Yoga sessions' })
  })

  it('ticks a yes/no goal for each day with a matching workout, and turns off the manual button that day', async () => {
    const g = await goal({ input_type: 'toggle', period: 'week', target: 2, source: 'sessions:pilates' })
    session('2026-03-10', 'pilates', 50); session('2026-03-10', 'pilates', 50); session('2026-03-13', 'pilates', 40)
    expect((await read(g.id)).current).toBe(2) // two days, not three sessions
    session(DAY, 'pilates', 30)
    expect(await read(g.id)).toMatchObject({ today_value: 1, source_today: true })
  })

  it('adds up the minutes for an amount goal', async () => {
    const g = await goal({ input_type: 'value', unit: 'minutes', target: 120, source: 'sessions:yoga' })
    session('2026-03-10', 'yoga', 25.5); session('2026-03-12', 'yoga', 30)
    expect((await read(g.id)).current).toBe(55.5)
  })

  it('fills in both the sessions and the minutes of a count and amount goal, like the quick-set Yoga goal', async () => {
    const g = await goal({ input_type: 'both', unit: 'sessions', target: 2, amount_target: 60, amount_unit: 'minutes', source: 'sessions:yoga' })
    session('2026-03-10', 'yoga', 25); session('2026-03-12', 'yoga', 35)
    expect(await read(g.id)).toMatchObject({ current: 2, amount_current: 60, source_label: 'Yoga sessions' })
    // A session typed in on a day with no workout still counts; on a day with a workout the workout is used
    await request(app).post(`/api/custom-goals/${g.id}/sessions`).send({ date: '2026-03-14', amount: 20 })
    await request(app).post(`/api/custom-goals/${g.id}/sessions`).send({ date: '2026-03-10', amount: 99 })
    expect(await read(g.id)).toMatchObject({ current: 3, amount_current: 80 })
  })

  it('counts every workout, weights days included, for "any workout"', async () => {
    const g = await goal({ input_type: 'counter', target: 4, source: 'sessions:any' })
    session('2026-03-10', 'class', 45); session('2026-03-11', 'hyrox', null)
    getDb().prepare("INSERT INTO habit_logs (date, habit_key, value) VALUES ('2026-03-12', 'weights_session', 1)").run()
    session('2026-03-16', 'yoga', 30) // next week
    expect((await read(g.id)).current).toBe(3)
  })

  it('counts a yearly goal across the year', async () => {
    const g = await goal({ input_type: 'toggle', period: 'year', target: 12, source: 'sessions:yoga' })
    session('2026-01-05', 'yoga', 30); session('2026-06-01', 'yoga', 30); session('2026-06-01', 'yoga', 30); session('2025-12-30', 'yoga', 30)
    expect((await read(g.id)).current).toBe(2)
  })

  it('keeps what was typed in for days without a workout, and goes back to typing when unlinked', async () => {
    const g = await goal({ input_type: 'counter', target: 5, source: 'sessions:yoga' })
    await request(app).post(`/api/custom-goals/${g.id}/log`).send({ date: '2026-03-13', value: 2 })
    session('2026-03-10', 'yoga', 30)
    expect((await read(g.id)).current).toBe(3)
    await request(app).put(`/api/custom-goals/${g.id}`).send({ source: null })
    expect((await read(g.id)).current).toBe(2)
  })

  it('follows new workouts as they are logged or deleted', async () => {
    const g = await goal({ input_type: 'counter', source: 'sessions:yoga' })
    const made = await request(app).post('/api/workout-sessions').send({ date: '2026-03-10', kind: 'yoga', name: 'Flow', minutes: 30 })
    expect((await read(g.id)).current).toBe(1)
    await request(app).delete(`/api/workout-sessions/${made.body.id}`)
    expect((await read(g.id)).current).toBe(0)
  })

  it('only suits goals that count, tick or add up an amount', async () => {
    const make = (body: Record<string, unknown>) => request(app).post('/api/custom-goals').send({ label: 'X', period: 'day', target: 1, ...body })
    expect((await make({ input_type: 'quit', source: 'sessions:yoga' })).status).toBe(400)
    expect((await make({ input_type: 'mood', source: 'sessions:yoga' })).status).toBe(400)
    expect((await make({ input_type: 'counter', source: 'sessions:juggling' })).status).toBe(400)
    expect((await make({ input_type: 'toggle', source: 'garmin_steps' })).status).toBe(400) // the watch only fills in amounts
    expect((await make({ input_type: 'toggle', source: 'sessions:yoga' })).status).toBe(201)
  })
})
