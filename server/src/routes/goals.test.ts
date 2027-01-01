import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'
import { seedTargetsForYear } from './testHelpers'

beforeAll(() => seedTargetsForYear(2026))

afterAll(() => {
  const db = getDb()
  db.prepare('DELETE FROM goal_entries').run()
})

describe('GET /api/goals/yearly', () => {
  it('returns yearly goals with targets and current totals', async () => {
    const res = await request(app).get('/api/goals/yearly')
    expect(res.status).toBe(200)
    expect(res.body).toHaveProperty('year')
    expect(Array.isArray(res.body.goals)).toBe(true)
    expect(res.body.goals.length).toBeGreaterThan(0)

    const running = res.body.goals.find((g: any) => g.goal_key === 'running_miles')
    expect(running).toBeDefined()
    expect(running).toHaveProperty('target')
    expect(running).toHaveProperty('current')
  })
})

describe('GET /api/goals/weekly', () => {
  it('returns weekly goals with targets', async () => {
    const res = await request(app).get('/api/goals/weekly')
    expect(res.status).toBe(200)
    expect(res.body).toHaveProperty('week_start')
    expect(res.body).toHaveProperty('week_end')
    expect(Array.isArray(res.body.goals)).toBe(true)
    expect(res.body.goals.length).toBe(3)
  })
})

describe('GET /api/goals/weekly over New Year', () => {
  it("uses the new year's targets for a week that crosses 31 December", async () => {
    const db = getDb()
    // 2032-W53 runs from 27 Dec 2032 to 2 Jan 2033
    db.prepare("INSERT INTO weekly_goal_targets (year, goal_key, target, label, unit) VALUES (2033, 'run_miles', 42, 'Run Miles', 'miles')").run()
    try {
      const res = await request(app).get('/api/goals/weekly?week=2032-W53')
      expect(res.body.week_end).toBe('2033-01-02')
      expect(res.body.goals.find((g: any) => g.goal_key === 'run_miles')?.target).toBe(42)
    } finally {
      db.prepare('DELETE FROM weekly_goal_targets WHERE year = 2033').run()
    }
  })
})
describe('parkruns', () => {
  it('logs a Trelai parkrun with details, updates the yearly goal and the history list', async () => {
    const before = await request(app).get('/api/goals/yearly?year=2026')
    const res = await request(app)
      .post('/api/goals/parkruns')
      .send({ kind: 'trelai', date: '2026-03-01', time: '25:57' })
    expect(res.status).toBe(201)
    const list = await request(app).get('/api/goals/parkruns?year=2026')
    expect(list.body.parkruns).toEqual([
      { id: expect.any(Number), date: '2026-03-01', kind: 'trelai', event: 'Trelai Park', time: '25:57' },
    ])
    // one run can be removed by id; unknown ids are a 404
    const id = list.body.parkruns[0].id
    expect((await request(app).delete(`/api/goals/parkruns/${id}`)).status).toBe(200)
    expect((await request(app).get('/api/goals/parkruns?year=2026')).body.parkruns).toEqual([])
    expect((await request(app).delete(`/api/goals/parkruns/${id}`)).status).toBe(404)
    await request(app).post('/api/goals/parkruns').send({ kind: 'trelai', date: '2026-03-01', time: '25:57' })
    const after = await request(app).get('/api/goals/yearly?year=2026')
    const total = (b: any) => b.goals.find((g: any) => g.goal_key === 'trelai_parkrun')?.current ?? 0
    expect(total(after.body)).toBe(total(before.body) + 1)
  })

  it('tourist: needs an event, ignores repeat visits, and can be removed', async () => {
    expect((await request(app).post('/api/goals/parkruns').send({ kind: 'tourist', date: '2026-04-01' })).status).toBe(400)
    const first = await request(app).post('/api/goals/parkruns').send({ kind: 'tourist', date: '2026-04-01', event: 'newport', time: '26:10' })
    expect(first.status).toBe(201)
    expect(first.body.event).toBe('Newport')
    const again = await request(app).post('/api/goals/parkruns').send({ kind: 'tourist', date: '2026-06-01', event: ' newport ' })
    expect(again.status).toBe(409)
    const events = await request(app).get('/api/goals/parkruns/events')
    expect(events.body.events).toContain('Newport')
    expect((await request(app).post('/api/goals/parkruns').send({ kind: 'trelai', time: 'fast' })).status).toBe(400)
    const list = await request(app).get('/api/goals/parkruns?year=2026')
    const id = list.body.parkruns.find((p: any) => p.event === 'Newport').id
    expect((await request(app).delete(`/api/goals/parkruns/${id}`)).status).toBe(200)
    expect((await request(app).delete(`/api/goals/parkruns/${id}`)).status).toBe(404)
  })
})

describe('period totals', () => {
  it('narrows yearly goal totals to a date range, and lists parkruns for that range only', async () => {
    const db = (await import('../db/database')).getDb()
    db.prepare("INSERT INTO drink_entries (date, name, ml, abv, units) VALUES ('2026-02-10', 'TEST', 0, 0, 4), ('2026-05-10', 'TEST', 0, 0, 6)").run()
    try {
      const units = (b: any) => b.goals.find((g: any) => g.goal_key === 'alcohol_units').current
      const q1 = await request(app).get('/api/goals/yearly?year=2026&start=2026-01-01&end=2026-03-31')
      const q2 = await request(app).get('/api/goals/yearly?year=2026&start=2026-04-01&end=2026-06-30')
      expect(units(q1.body) - units(q2.body)).toBe(-2)
      expect(units(q1.body)).toBeGreaterThanOrEqual(4)
      await request(app).post('/api/goals/parkruns').send({ kind: 'trelai', date: '2026-02-07' })
      await request(app).post('/api/goals/parkruns').send({ kind: 'trelai', date: '2026-05-02' })
      const feb = await request(app).get('/api/goals/parkruns?start=2026-02-01&end=2026-02-28')
      expect(feb.body.parkruns.map((p: any) => p.date)).toEqual(['2026-02-07'])
    } finally {
      db.prepare("DELETE FROM drink_entries WHERE name = 'TEST'").run()
    }
  })
})

describe('new year goals', () => {
  const y = new Date().getFullYear()
  afterEach(async () => {
    const db = (await import('../db/database')).getDb()
    db.prepare('DELETE FROM goal_targets WHERE year = ?').run(y + 1)
    db.prepare('DELETE FROM weekly_goal_targets WHERE year = ?').run(y + 1)
  })

  it("starts next year from this year's targets, edits them separately, and never creates past years", async () => {
    const targets = (b: any) => Object.fromEntries(b.goals.map((g: any) => [g.goal_key, g.target]))
    const cur = await request(app).get(`/api/goals/yearly?year=${y}`)
    const next = await request(app).get(`/api/goals/yearly?year=${y + 1}`)
    expect(Object.keys(targets(next.body)).length).toBeGreaterThan(0)
    expect(targets(next.body)).toEqual(targets(cur.body))

    const run = next.body.goals.find((g: any) => g.goal_key === 'running_miles')
    await request(app)
      .put(`/api/goals/yearly/targets/running_miles?year=${y + 1}`)
      .send({ target: 999, q1: 200, q2: 400, q3: 700, q4: 999, label: run.label, unit: run.unit })
    const after = await request(app).get(`/api/goals/yearly?year=${y + 1}`)
    expect(targets(after.body).running_miles).toBe(999)
    const still = await request(app).get(`/api/goals/yearly?year=${y}`)
    expect(targets(still.body).running_miles).toBe(targets(cur.body).running_miles)

    expect((await request(app).get(`/api/goals/yearly?year=${y - 3}`)).body.goals).toEqual([])
    expect((await request(app).get(`/api/goals/yearly?year=${y + 5}`)).body.goals).toEqual([])
  })
})

describe('stop tracking a goal for a year', () => {
  const y = new Date().getFullYear()
  afterEach(async () => {
    const db = (await import('../db/database')).getDb()
    db.prepare('DELETE FROM goal_targets WHERE year = ?').run(y + 1)
    db.prepare('DELETE FROM weekly_goal_targets WHERE year = ?').run(y + 1)
    db.prepare("DELETE FROM goal_entries WHERE note = 'keep me'").run()
  })

  it("removes the goal from that year only, keeps this year's target and the data, and can bring it back", async () => {
    const keys = (b: any) => b.goals.map((g: any) => g.goal_key)
    const db = (await import('../db/database')).getDb()
    db.prepare("INSERT INTO goal_entries (date, year, goal_key, value, note) VALUES (?, ?, 'books', 1, 'keep me')").run(`${y}-02-01`, y)

    expect(keys((await request(app).get(`/api/goals/yearly?year=${y + 1}`)).body)).toContain('books')
    expect((await request(app).delete(`/api/goals/yearly/targets/books?year=${y + 1}`)).status).toBe(200)

    expect(keys((await request(app).get(`/api/goals/yearly?year=${y + 1}`)).body)).not.toContain('books')
    expect(keys((await request(app).get(`/api/goals/yearly?year=${y}`)).body)).toContain('books')
    expect(db.prepare("SELECT COUNT(*) AS n FROM goal_entries WHERE note = 'keep me'").get()).toEqual({ n: 1 })

    const untracked = await request(app).get(`/api/goals/yearly/untracked?year=${y + 1}`)
    expect(untracked.body.goals.map((g: any) => g.goal_key)).toEqual(['books'])

    expect((await request(app).post(`/api/goals/yearly/targets/books/restore?year=${y + 1}`)).status).toBe(201)
    expect(keys((await request(app).get(`/api/goals/yearly?year=${y + 1}`)).body)).toContain('books')
  })

  it("won't change a past year or remove the last goal", async () => {
    expect((await request(app).delete(`/api/goals/yearly/targets/books?year=${y - 1}`)).status).toBe(400)
    const all = (await request(app).get(`/api/goals/yearly?year=${y + 1}`)).body.goals.map((g: any) => g.goal_key)
    for (const k of all.slice(0, -1)) await request(app).delete(`/api/goals/yearly/targets/${k}?year=${y + 1}`)
    expect((await request(app).delete(`/api/goals/yearly/targets/${all[all.length - 1]}?year=${y + 1}`)).status).toBe(400)
  })
})
