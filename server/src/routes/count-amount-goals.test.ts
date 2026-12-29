import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

const DATE = '2026-03-11' // a Wednesday; its week is 2026-03-09 to 2026-03-15

afterEach(() => {
  getDb().prepare('DELETE FROM custom_goals').run()
})

const yoga = { period: 'week', label: 'Yoga', input_type: 'both', target: 3, unit: 'sessions', amount_target: 90, amount_unit: 'minutes' }

async function create(body: Record<string, unknown> = yoga) {
  const res = await request(app).post('/api/custom-goals').send(body)
  expect(res.status).toBe(201)
  return res.body as { id: number }
}
async function find(id: number, date = DATE) {
  const res = await request(app).get(`/api/custom-goals?date=${date}`)
  return res.body.goals.find((g: { id: number }) => g.id === id)
}
const session = (id: number, amount: number, date = DATE) => request(app).post(`/api/custom-goals/${id}/sessions`).send({ date, amount })

describe('count and amount goals: create and validate', () => {
  it('creates one with a sessions target and an amount target', async () => {
    const g = await create()
    expect(await find(g.id)).toMatchObject({ input_type: 'both', target: 3, amount_target: 90, amount_unit: 'minutes', current: 0, amount_current: 0 })
  })

  it('needs an amount target, whole sessions, and nothing to stay under or be fed by', async () => {
    const post = (b: Record<string, unknown>) => request(app).post('/api/custom-goals').send({ ...yoga, ...b })
    const { amount_target, ...noAmount } = yoga
    expect((await request(app).post('/api/custom-goals').send(noAmount)).status).toBe(400)
    expect((await post({ amount_target: 0 })).status).toBe(400)
    expect((await post({ target: 2.5 })).status).toBe(400)
    expect((await post({ direction: 'below' })).status).toBe(400)
    const daily = await create({ period: 'day', label: 'Read', target: 1 })
    expect((await post({ period: 'year', fed_by_id: daily.id })).status).toBe(400)
  })

  it('keeps amount fields off other kinds of goal', async () => {
    const res = await request(app).post('/api/custom-goals').send({ period: 'day', label: 'Water', target: 3, amount_target: 5 })
    expect(res.status).toBe(400)
  })

  it('cannot be switched to or from another type', async () => {
    const g = await create()
    const other = await create({ period: 'day', label: 'Stretch', target: 1 })
    expect((await request(app).put(`/api/custom-goals/${g.id}`).send({ input_type: 'counter' })).status).toBe(400)
    expect((await request(app).put(`/api/custom-goals/${other.id}`).send({ input_type: 'both' })).status).toBe(400)
    expect((await request(app).put(`/api/custom-goals/${other.id}`).send({ amount_target: 10 })).status).toBe(400)
  })

  it('can have its targets edited', async () => {
    const g = await create()
    expect((await request(app).put(`/api/custom-goals/${g.id}`).send({ target: 4, amount_target: 120 })).status).toBe(200)
    expect(await find(g.id)).toMatchObject({ target: 4, amount_target: 120 })
  })
})

describe('count and amount goals: sessions', () => {
  it('counts each session and adds up their different amounts', async () => {
    const g = await create()
    await session(g.id, 30)
    await session(g.id, 45, '2026-03-10')
    await session(g.id, 20, '2026-03-02') // last week
    const found = await find(g.id)
    expect(found.current).toBe(2)
    expect(found.amount_current).toBe(75)
    expect(found.today_value).toBe(1)
    expect(found.today_amount).toBe(30)
  })

  it('counts a session logged without an amount', async () => {
    const g = await create()
    expect((await request(app).post(`/api/custom-goals/${g.id}/sessions`).send({ date: DATE })).status).toBe(201)
    expect(await find(g.id)).toMatchObject({ current: 1, amount_current: 0 })
  })

  it('takes the latest session of a day away again', async () => {
    const g = await create()
    await session(g.id, 30)
    await session(g.id, 50)
    expect((await request(app).delete(`/api/custom-goals/${g.id}/sessions/latest?date=${DATE}`)).status).toBe(200)
    expect(await find(g.id)).toMatchObject({ current: 1, amount_current: 30 })
    await request(app).delete(`/api/custom-goals/${g.id}/sessions/latest?date=${DATE}`)
    expect((await request(app).delete(`/api/custom-goals/${g.id}/sessions/latest?date=${DATE}`)).status).toBe(404)
  })

  it('refuses a bad amount, a plain log, and sessions on other goals', async () => {
    const g = await create()
    expect((await session(g.id, -5)).status).toBe(400)
    expect((await request(app).post(`/api/custom-goals/${g.id}/sessions`).send({ amount: 'lots' })).status).toBe(400)
    expect((await request(app).post(`/api/custom-goals/${g.id}/log`).send({ value: 1 })).status).toBe(400)
    const plain = await create({ period: 'day', label: 'Water', target: 3 })
    expect((await session(plain.id, 5)).status).toBe(400)
  })

  it('deletes its sessions with the goal', async () => {
    const g = await create()
    await session(g.id, 30)
    await request(app).delete(`/api/custom-goals/${g.id}`)
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM custom_goal_sessions').get()).toEqual({ n: 0 })
  })
})

describe('count and amount goals: periods', () => {
  it('works for daily goals, with a week total for the Week page', async () => {
    const g = await create({ period: 'day', label: 'Walk', input_type: 'both', target: 2, unit: 'walks', amount_target: 40, amount_unit: 'minutes' })
    await session(g.id, 20)
    await session(g.id, 25, '2026-03-10')
    const found = await find(g.id)
    expect(found).toMatchObject({ current: 1, amount_current: 20, week_total: 2, week_target: 14, week_amount: 45, week_amount_target: 280 })
  })

  it('works for monthly and yearly goals', async () => {
    const m = await create({ period: 'month', label: 'Swim', input_type: 'both', target: 4, amount_target: 100, amount_unit: 'min' })
    const y = await create({ period: 'year', label: 'Hikes', input_type: 'both', target: 20, amount_target: 500, amount_unit: 'km' })
    await session(m.id, 30)
    await session(m.id, 30, '2026-02-20')
    await session(y.id, 12)
    await session(y.id, 8, '2026-01-05')
    expect(await find(m.id)).toMatchObject({ current: 1, amount_current: 30 })
    expect(await find(y.id)).toMatchObject({ current: 2, amount_current: 20, month_total: 1, month_amount: 12 })
  })
})

describe('count and amount goals: history and export', () => {
  it('reports sessions and amount for each day', async () => {
    const g = await create()
    await session(g.id, 30)
    await session(g.id, 20)
    await session(g.id, 45, '2026-03-10')
    const res = await request(app).get('/api/custom-goals/history?start=2026-03-01&end=2026-03-31')
    const h = res.body.goals.find((x: { id: number }) => x.id === g.id)
    expect(h).toMatchObject({ total: 3, amount_total: 95, days_logged: 2, amount_target: 90 })
    expect(h.points).toEqual([{ date: '2026-03-10', value: 1 }, { date: '2026-03-11', value: 2 }])
    expect(h.amount_points).toEqual([{ date: '2026-03-10', value: 45 }, { date: '2026-03-11', value: 50 }])
  })
})
