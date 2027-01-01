import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'
import { seedTargetsForYear } from './testHelpers'

beforeAll(() => seedTargetsForYear(2026))

const DATE = '2026-03-11' // a Wednesday; its ISO week is 2026-03-09 to 2026-03-15

afterEach(() => {
  const db = getDb()
  db.prepare('DELETE FROM custom_goal_logs').run()
  db.prepare('DELETE FROM custom_goals').run()
  db.prepare("DELETE FROM activity_entries WHERE date LIKE '2026-03-%'").run()
  db.prepare("DELETE FROM books WHERE title LIKE 'TEST %'").run()
})

async function createGoal(body: Record<string, unknown>) {
  const res = await request(app).post('/api/custom-goals').send(body)
  expect(res.status).toBe(201)
  return res.body as { id: number }
}

describe('custom goals: create and validate', () => {
  it('creates a daily goal with defaults', async () => {
    const goal = await createGoal({ period: 'day', label: 'Stretch', unit: 'min', target: 10 })
    const list = await request(app).get(`/api/custom-goals?date=${DATE}`)
    const found = list.body.goals.find((g: any) => g.id === goal.id)
    expect(found).toMatchObject({ label: 'Stretch', input_type: 'counter', display: 'ring', rollup: true, current: 0 })
  })

  it('rejects bad input', async () => {
    expect((await request(app).post('/api/custom-goals').send({ period: 'decade', label: 'x', target: 1 })).status).toBe(400)
    expect((await request(app).post('/api/custom-goals').send({ period: 'day', label: '', target: 1 })).status).toBe(400)
    expect((await request(app).post('/api/custom-goals').send({ period: 'day', label: 'x', target: 0 })).status).toBe(400)
    expect((await request(app).post('/api/custom-goals').send({ period: 'day', label: 'x', target: 1, display: 'pie' })).status).toBe(400)
  })

  it('only lets a goal be fed by one with a shorter period', async () => {
    const daily = await createGoal({ period: 'day', label: 'Read', target: 1 })
    const yearly = await createGoal({ period: 'year', label: 'Pages', target: 100 })
    const bad = await request(app).post('/api/custom-goals').send({ period: 'day', label: 'x', target: 1, fed_by_id: daily.id })
    expect(bad.status).toBe(400)
    const chained = await request(app).post('/api/custom-goals').send({ period: 'year', label: 'y', target: 1, fed_by_id: yearly.id })
    expect(chained.status).toBe(400)
  })
})

describe('custom goals: logging and roll-ups', () => {
  it('adjusts a day total with delta and never goes below zero', async () => {
    const g = await createGoal({ period: 'day', label: 'Stretch', target: 10 })
    await request(app).post(`/api/custom-goals/${g.id}/log`).send({ date: DATE, delta: 5 })
    await request(app).post(`/api/custom-goals/${g.id}/log`).send({ date: DATE, delta: 3 })
    let list = await request(app).get(`/api/custom-goals?date=${DATE}`)
    expect(list.body.goals[0].current).toBe(8)
    await request(app).post(`/api/custom-goals/${g.id}/log`).send({ date: DATE, delta: -20 })
    list = await request(app).get(`/api/custom-goals?date=${DATE}`)
    expect(list.body.goals[0].current).toBe(0)
  })

  it('clamps toggle goals to 0 or 1', async () => {
    const g = await createGoal({ period: 'day', label: 'Vitamins', target: 1, input_type: 'toggle' })
    await request(app).post(`/api/custom-goals/${g.id}/log`).send({ date: DATE, delta: 5 })
    const list = await request(app).get(`/api/custom-goals?date=${DATE}`)
    expect(list.body.goals[0].current).toBe(1)
  })

  it('rolls daily logs up into the week total (Mon-Sun only)', async () => {
    const g = await createGoal({ period: 'day', label: 'Stretch', target: 10 })
    for (const date of ['2026-03-09', '2026-03-11', '2026-03-15', '2026-03-16', '2026-03-08']) {
      await request(app).post(`/api/custom-goals/${g.id}/log`).send({ date, delta: 2 })
    }
    const list = await request(app).get(`/api/custom-goals?date=${DATE}`)
    const goal = list.body.goals[0]
    expect(goal.week_total).toBe(6) // 9th, 11th, 15th; not the 8th or 16th
    expect(goal.week_target).toBe(70)
  })

  it('feeds a yearly goal from a daily goal and reports this month', async () => {
    const daily = await createGoal({ period: 'day', label: 'Steps (k)', target: 10 })
    const yearly = await createGoal({ period: 'year', label: 'Total steps', target: 1000, fed_by_id: daily.id })
    await request(app).post(`/api/custom-goals/${daily.id}/log`).send({ date: '2026-03-11', delta: 4 })
    await request(app).post(`/api/custom-goals/${daily.id}/log`).send({ date: '2026-02-11', delta: 6 })
    const list = await request(app).get(`/api/custom-goals?date=${DATE}`)
    const y = list.body.goals.find((g: any) => g.id === yearly.id)
    expect(y.current).toBe(10)
    expect(y.month_total).toBe(4)
    expect(y.fed_by_label).toBe('Steps (k)')
  })

  it('makes fed goals manual again when the source goal is deleted', async () => {
    const daily = await createGoal({ period: 'day', label: 'Src', target: 1 })
    const yearly = await createGoal({ period: 'year', label: 'Dest', target: 10, fed_by_id: daily.id })
    expect((await request(app).delete(`/api/custom-goals/${daily.id}`)).status).toBe(200)
    const list = await request(app).get(`/api/custom-goals?date=${DATE}`)
    expect(list.body.goals.find((g: any) => g.id === yearly.id).fed_by_id).toBeNull()
  })

  it('updates fields and returns 404 for unknown goals', async () => {
    const g = await createGoal({ period: 'week', label: 'Gym', target: 3 })
    const put = await request(app).put(`/api/custom-goals/${g.id}`).send({ target: 4, display: 'bar' })
    expect(put.body).toMatchObject({ target: 4, display: 'bar' })
    expect((await request(app).put('/api/custom-goals/99999').send({ target: 4 })).status).toBe(404)
    expect((await request(app).post('/api/custom-goals/99999/log').send({ delta: 1 })).status).toBe(404)
  })
})

describe('body weight goals', () => {
  afterEach(() => { getDb().prepare("DELETE FROM body_metrics WHERE date = '2026-03-11'").run() })
  it('can repeat daily, weekly, monthly or yearly, and reads the latest logged weight', async () => {
    getDb().prepare("INSERT INTO body_metrics (date, weight_kg) VALUES ('2026-03-11', 82)").run()
    for (const period of ['day', 'week', 'month', 'year']) {
      const res = await request(app).post('/api/custom-goals').send({ label: `Lose ${period}`, period, input_type: 'weight', unit: 'kg', target: 75, direction: 'below' })
      expect(res.status).toBe(201)
      expect(res.body.period).toBe(period)
      expect(res.body.rollup).toBe(0)
      expect(res.body.start_value).toBe(82)
      await request(app).delete(`/api/custom-goals/${res.body.id}`) // there is only ever one body weight goal
    }
    await request(app).post('/api/custom-goals').send({ label: 'Lose week', period: 'week', input_type: 'weight', target: 75, direction: 'below' })
    const list = await request(app).get(`/api/custom-goals?date=${DATE}`)
    expect(list.body.goals.find((g: any) => g.label === 'Lose week').latest_weight).toBe(82)
  })
  it('allows only one, and starts progress again from the latest weight when it switches between losing and gaining', async () => {
    getDb().prepare("INSERT INTO body_metrics (date, weight_kg) VALUES ('2026-03-11', 60)").run()
    const first = await request(app).post('/api/custom-goals').send({ label: 'Lose', period: 'week', input_type: 'weight', target: 55, direction: 'below' })
    expect(first.status).toBe(201)
    const second = await request(app).post('/api/custom-goals').send({ label: 'Gain', period: 'week', input_type: 'weight', target: 65, direction: 'above' })
    expect(second.status).toBe(409)
    getDb().prepare("INSERT INTO body_metrics (date, weight_kg) VALUES ('2036-01-01', 52)").run()
    try {
      const flipped = await request(app).put(`/api/custom-goals/${first.body.id}`).send({ direction: 'above', target: 58 })
      expect(flipped.body).toMatchObject({ direction: 'above', target: 58, start_value: 52 })
    } finally {
      getDb().prepare("DELETE FROM body_metrics WHERE date = '2036-01-01'").run()
    }
  })
  it('can change how often it repeats later, but other goals cannot', async () => {
    const weight = await request(app).post('/api/custom-goals').send({ label: 'Lose', period: 'day', input_type: 'weight', target: 75, direction: 'below', remind_time: '08:00', remind_days: '1,3' })
    expect(weight.status).toBe(201)
    const moved = await request(app).put(`/api/custom-goals/${weight.body.id}`).send({ period: 'month' })
    expect(moved.status).toBe(200)
    expect(moved.body).toMatchObject({ period: 'month', remind_time: '08:00', remind_days: null })
    expect((await request(app).put(`/api/custom-goals/${weight.body.id}`).send({ period: 'soon' })).status).toBe(400)
    const counter = await createGoal({ period: 'day', label: 'Pages', target: 5 })
    expect((await request(app).put(`/api/custom-goals/${counter.id}`).send({ period: 'week' })).status).toBe(400)
  })
  it('still keeps mood goals daily', async () => {
    const res = await request(app).post('/api/custom-goals').send({ label: 'Mood', period: 'week', input_type: 'mood' })
    expect(res.body.period).toBe('day')
  })
})
describe('built-in roll-ups', () => {
  it('counts logged runs and walks in the weekly goals (km converted to miles)', async () => {
    const db = getDb()
    const insert = db.prepare('INSERT INTO activity_entries (date, type, km, minutes) VALUES (?, ?, ?, 0)')
    insert.run('2026-03-10', 'Run', 1.60934 * 3)
    insert.run('2026-03-12', 'Walk', 1.60934 * 2)
    insert.run('2026-03-20', 'Run', 1.60934 * 9) // another week
    const res = await request(app).get('/api/goals/weekly?week=2026-W11')
    const byKey = Object.fromEntries(res.body.goals.map((g: any) => [g.goal_key, g.current]))
    expect(byKey.run_miles).toBe(3)
    expect(byKey.walk_miles).toBe(2)
  })

  it('counts finished books and audiobooks in the yearly goals', async () => {
    const before = await request(app).get('/api/goals/yearly?year=2026')
    const get = (body: any, key: string) => body.goals.find((g: any) => g.goal_key === key).current
    const db = getDb()
    const insert = db.prepare("INSERT INTO books (title, format, status, finished_at) VALUES (?, ?, 'Finished', ?)")
    insert.run('TEST one', 'Book', '2026-03-01')
    insert.run('TEST two', 'Audiobook', '2026-03-02')
    insert.run('TEST old', 'Book', '2025-12-31')
    const after = await request(app).get('/api/goals/yearly?year=2026')
    expect(get(after.body, 'books')).toBe(get(before.body, 'books') + 1)
    expect(get(after.body, 'audiobooks')).toBe(get(before.body, 'audiobooks') + 1)
  })

  it('counts logged drinks in the yearly alcohol goal', async () => {
    const get = (body: any) => body.goals.find((g: any) => g.goal_key === 'alcohol_units').current
    const before = await request(app).get('/api/goals/yearly?year=2026')
    const db = getDb()
    db.prepare("INSERT INTO drink_entries (date, name, ml, abv, units) VALUES ('2026-03-05', 'TEST wine', 0, 0, 3.5)").run()
    try {
      const after = await request(app).get('/api/goals/yearly?year=2026')
      expect(get(after.body)).toBeCloseTo(get(before.body) + 3.5, 1)
    } finally {
      db.prepare("DELETE FROM drink_entries WHERE name = 'TEST wine'").run()
    }
  })
})

describe('stopping a yearly goal of your own', () => {
  it('records the year it stops being tracked, keeps the goal and its logs, and can be undone', async () => {
    const goal = await createGoal({ period: 'year', label: 'Swims', unit: 'swims', target: 20 })
    const stop = await request(app).put(`/api/custom-goals/${goal.id}`).send({ stopped_year: 2027 })
    expect(stop.status).toBe(200)
    expect(stop.body.stopped_year).toBe(2027)
    const list = await request(app).get(`/api/custom-goals?date=${DATE}`)
    expect(list.body.goals.find((g: any) => g.id === goal.id).stopped_year).toBe(2027)
    expect((await request(app).put(`/api/custom-goals/${goal.id}`).send({ stopped_year: 'soon' })).status).toBe(400)
    const back = await request(app).put(`/api/custom-goals/${goal.id}`).send({ stopped_year: null })
    expect(back.body.stopped_year).toBeNull()
  })
})

