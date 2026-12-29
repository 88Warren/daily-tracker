import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

const DATE = '2026-03-11' // a Wednesday; its week is 2026-03-09 to 2026-03-15

afterEach(() => {
  const db = getDb()
  db.prepare('DELETE FROM fitness_goals').run()
  db.prepare("DELETE FROM activity_entries WHERE date LIKE '2026-%' AND source IS NULL AND external_id IS NULL").run()
})

function addActivity(date: string, type: string, km: number, minutes: number) {
  getDb().prepare('INSERT INTO activity_entries (date, type, km, minutes) VALUES (?, ?, ?, ?)').run(date, type, km, minutes)
}

async function create(body: Record<string, unknown>) {
  const res = await request(app).post('/api/fitness-goals').send(body)
  expect(res.status).toBe(201)
  return res.body as { id: number }
}

async function find(id: number, date = DATE) {
  const res = await request(app).get(`/api/fitness-goals?date=${date}`)
  return res.body.goals.find((g: { id: number }) => g.id === id)
}

const runGoal = {
  label: 'Run',
  activities: ['Run'],
  measures: [
    { measure: 'sessions', period: 'week', target: 3 },
    { measure: 'distance', period: 'month', target: 20 },
  ],
}

describe('fitness goals: create and validate', () => {
  it('creates a goal with a weekly sessions target and a monthly distance target', async () => {
    const g = await create(runGoal)
    const found = await find(g.id)
    expect(found.measures).toHaveLength(2)
    expect(found.measures[0]).toMatchObject({ measure: 'sessions', period: 'week', target: 3, current: 0, met: false })
    expect(found.met).toBe(false)
  })

  it('rejects bad input', async () => {
    const post = (b: Record<string, unknown>) => request(app).post('/api/fitness-goals').send({ ...runGoal, ...b })
    expect((await post({ label: '' })).status).toBe(400)
    expect((await post({ activities: [] })).status).toBe(400)
    expect((await post({ activities: ['Swim'] })).status).toBe(400)
    expect((await post({ measures: [] })).status).toBe(400)
    expect((await post({ measures: [{ measure: 'speed', period: 'week', target: 1 }] })).status).toBe(400)
    expect((await post({ measures: [{ measure: 'distance', period: 'decade', target: 1 }] })).status).toBe(400)
    expect((await post({ measures: [{ measure: 'distance', period: 'week', target: 0 }] })).status).toBe(400)
    expect((await post({ measures: [{ measure: 'sessions', period: 'week', target: 2.5 }] })).status).toBe(400)
    expect((await post({ min_km: -1 })).status).toBe(400)
  })

  it('refuses the same measure twice for one period', async () => {
    const res = await request(app).post('/api/fitness-goals').send({
      ...runGoal,
      measures: [{ measure: 'distance', period: 'week', target: 5 }, { measure: 'distance', period: 'week', target: 8 }],
    })
    expect(res.status).toBe(400)
  })
})

describe('fitness goals: progress', () => {
  it('counts each period from its own dates', async () => {
    const g = await create(runGoal)
    addActivity('2026-03-09', 'Run', 5, 30) // Monday of this week
    addActivity('2026-03-11', 'Run', 6, 35)
    addActivity('2026-03-02', 'Run', 10, 60) // last week, same month
    addActivity('2026-02-27', 'Run', 8, 50) // last month
    const found = await find(g.id)
    const [sessions, distance] = found.measures
    expect(sessions.current).toBe(2) // this week only
    expect(distance.current).toBe(21) // the whole of March
    expect(distance.met).toBe(true)
    expect(found.met).toBe(false) // sessions 2 of 3
  })

  it('is met only when every measure is met', async () => {
    const g = await create(runGoal)
    addActivity('2026-03-09', 'Run', 8, 50)
    addActivity('2026-03-10', 'Run', 8, 50)
    addActivity('2026-03-11', 'Run', 8, 50)
    expect((await find(g.id)).met).toBe(true)
  })

  it('counts a session whatever its distance or time unless a minimum is set', async () => {
    const g = await create({ label: 'Walk', activities: ['Walk'], measures: [{ measure: 'sessions', period: 'week', target: 2 }] })
    addActivity('2026-03-09', 'Walk', 0, 0)
    addActivity('2026-03-10', 'Walk', 0.4, 5)
    expect((await find(g.id)).measures[0].current).toBe(2)
    await request(app).put(`/api/fitness-goals/${g.id}`).send({ min_km: 1 })
    expect((await find(g.id)).measures[0].current).toBe(0)
    addActivity('2026-03-11', 'Walk', 2, 30)
    expect((await find(g.id)).measures[0].current).toBe(1)
    await request(app).put(`/api/fitness-goals/${g.id}`).send({ min_km: null, min_minutes: 20 })
    expect((await find(g.id)).measures[0].current).toBe(1)
  })

  it('counts only the chosen activities', async () => {
    const run = await create({ label: 'Run', activities: ['Run'], measures: [{ measure: 'distance', period: 'week', target: 5 }] })
    const both = await create({ label: 'Move', activities: ['Run', 'Walk'], measures: [{ measure: 'distance', period: 'week', target: 5 }] })
    addActivity('2026-03-09', 'Run', 3, 20)
    addActivity('2026-03-10', 'Walk', 4, 50)
    addActivity('2026-03-10', 'Weights', 0, 40)
    expect((await find(run.id)).measures[0].current).toBe(3)
    expect((await find(both.id)).measures[0].current).toBe(7)
  })

  it('counts entries from Garmin and Apple Health as well as typed ones', async () => {
    const g = await create({ label: 'Run', activities: ['Run'], measures: [{ measure: 'sessions', period: 'week', target: 3 }] })
    const db = getDb()
    db.prepare("INSERT INTO activity_entries (date, type, km, minutes, source, external_id) VALUES ('2026-03-09', 'Run', 5, 30, 'garmin', 'fit-test-1')").run()
    db.prepare("INSERT INTO activity_entries (date, type, km, minutes, source, external_id) VALUES ('2026-03-10', 'Run', 5, 30, 'apple_health', 'fit-test-2')").run()
    addActivity('2026-03-11', 'Run', 5, 30)
    expect((await find(g.id)).measures[0].current).toBe(3)
    db.prepare("DELETE FROM activity_entries WHERE external_id LIKE 'fit-test-%'").run()
  })

  it('leaves the built-in run goals alone', async () => {
    const before = await request(app).get('/api/goals/weekly')
    await create(runGoal)
    const after = await request(app).get('/api/goals/weekly')
    expect(after.body).toEqual(before.body)
  })
})

describe('fitness goals: edit and delete', () => {
  it('replaces the measures when they are sent', async () => {
    const g = await create(runGoal)
    const res = await request(app).put(`/api/fitness-goals/${g.id}`).send({ measures: [{ measure: 'distance', period: 'year', target: 500 }] })
    expect(res.status).toBe(200)
    expect((await find(g.id)).measures).toHaveLength(1)
    expect((await find(g.id)).measures[0]).toMatchObject({ period: 'year', target: 500 })
  })

  it('keeps the existing measures when none are sent', async () => {
    const g = await create(runGoal)
    await request(app).put(`/api/fitness-goals/${g.id}`).send({ label: 'Running' })
    const found = await find(g.id)
    expect(found.label).toBe('Running')
    expect(found.measures).toHaveLength(2)
  })

  it('deletes the goal and its measures but not the logged runs', async () => {
    const g = await create(runGoal)
    addActivity('2026-03-09', 'Run', 5, 30)
    expect((await request(app).delete(`/api/fitness-goals/${g.id}`)).status).toBe(200)
    expect(await find(g.id)).toBeUndefined()
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM fitness_goal_measures WHERE goal_id = ?').get(g.id)).toEqual({ n: 0 })
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM activity_entries WHERE date = '2026-03-09'").get()).toEqual({ n: 1 })
    expect((await request(app).delete(`/api/fitness-goals/${g.id}`)).status).toBe(404)
  })
})

describe('fitness goals: history', () => {
  const history = async (start: string, end: string) => (await request(app).get(`/api/fitness-goals/history?start=${start}&end=${end}`)).body.goals

  it('reports each week and month in the range against its own target', async () => {
    const g = await create(runGoal)
    getDb().prepare("UPDATE fitness_goals SET created_at = '2026-01-01 09:00:00' WHERE id = ?").run(g.id)
    addActivity('2026-03-02', 'Run', 12, 70) // week of 2 Mar: 1 session
    addActivity('2026-03-09', 'Run', 5, 30)
    addActivity('2026-03-10', 'Run', 5, 30)
    addActivity('2026-03-11', 'Run', 5, 30) // week of 9 Mar: 3 sessions
    const [goal] = (await history('2026-03-01', '2026-03-31')).filter((x: { id: number }) => x.id === g.id)
    const sessions = goal.measures.find((m: { measure: string }) => m.measure === 'sessions')
    const weeks = sessions.periods.filter((p: { start: string }) => p.start >= '2026-03-02' && p.start <= '2026-03-09')
    expect(weeks.map((w: { value: number; met: boolean }) => [w.value, w.met])).toEqual([[1, false], [3, true]])
    const distance = goal.measures.find((m: { measure: string }) => m.measure === 'distance')
    expect(distance.periods).toHaveLength(1) // March
    expect(distance.periods[0]).toMatchObject({ value: 27, met: true })
  })

  it('does not mark the weeks before a goal existed as missed', async () => {
    const g = await create({ label: 'Run', activities: ['Run'], measures: [{ measure: 'sessions', period: 'week', target: 1 }] })
    getDb().prepare("UPDATE fitness_goals SET created_at = '2026-03-10 09:00:00' WHERE id = ?").run(g.id)
    const [goal] = (await history('2026-03-01', '2026-03-15')).filter((x: { id: number }) => x.id === g.id)
    // the week of 9 Mar holds the day it was made; the weeks of 23 Feb and 2 Mar do not count
    expect(goal.measures[0].periods.map((p: { start: string }) => p.start)).toEqual(['2026-03-09'])
  })

  it('needs a valid range', async () => {
    expect((await request(app).get('/api/fitness-goals/history')).status).toBe(400)
    expect((await request(app).get('/api/fitness-goals/history?start=2026-03-10&end=2026-03-01')).status).toBe(400)
  })
})

describe('fitness goals: year in review', () => {
  it('counts the weeks a target was met and the progress on a yearly target', async () => {
    const g = await create({
      label: 'Run', activities: ['Run'],
      measures: [{ measure: 'sessions', period: 'week', target: 1 }, { measure: 'distance', period: 'year', target: 100 }],
    })
    getDb().prepare("UPDATE fitness_goals SET created_at = '2025-01-01 09:00:00' WHERE id = ?").run(g.id)
    addActivity('2025-02-04', 'Run', 10, 60)
    addActivity('2025-02-11', 'Run', 10, 60)
    const res = await request(app).get('/api/review/summary?year=2025')
    const goal = res.body.fitness_goals.find((x: { label: string }) => x.label === 'Run')
    const sessions = goal.measures.find((m: { measure: string }) => m.measure === 'sessions')
    const distance = goal.measures.find((m: { measure: string }) => m.measure === 'distance')
    expect(sessions.met_periods).toBe(2)
    expect(sessions.total_periods).toBeGreaterThan(50)
    expect(distance).toMatchObject({ period: 'year', target: 100, total: 20 })
    getDb().prepare("DELETE FROM activity_entries WHERE date LIKE '2025-02-%'").run()
  })
})

describe('fitness goals: reminders', () => {
  it('accepts a reminder time and weekdays, and rejects days without a time', async () => {
    const ok = await request(app).post('/api/fitness-goals').send({ ...runGoal, remind_time: '18:30', remind_days: '1,3' })
    expect(ok.status).toBe(201)
    expect((await request(app).post('/api/fitness-goals').send({ ...runGoal, remind_days: '1' })).status).toBe(400)
    expect((await request(app).post('/api/fitness-goals').send({ ...runGoal, remind_time: '25:00' })).status).toBe(400)
    expect((await request(app).post('/api/fitness-goals').send({ ...runGoal, remind_time: '18:00', remind_days: '9' })).status).toBe(400)
  })

  it('sends a reminder until a session is logged that day or every target is met', async () => {
    const { runReminders } = await import('../utils/reminders')
    const g = await create({ ...runGoal, remind_time: '18:00' })
    const sent: Array<{ title: string; body: string }> = []
    const send = async (p: { title: string; body: string }) => { sent.push(p); return 1 }
    const day = '2026-03-11' // Wednesday
    const at = new Date(`${day}T18:00:00Z`) // London is UTC in March before the clocks change
    expect(await runReminders(at, send as never, { builtins: false })).toBe(`fitness:${g.id}`)
    expect(sent[0]).toMatchObject({ title: 'Run', body: '2 targets still to reach.' })
    getDb().prepare('DELETE FROM reminder_log').run()
    addActivity(day, 'Run', 5, 30)
    expect(await runReminders(at, send as never, { builtins: false })).toBeNull()
    getDb().prepare('DELETE FROM reminder_log').run()
  })
})
