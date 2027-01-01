import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'
import { customGoalsYear } from '../utils/customGoalsReview'

const DATE = '2026-03-11' // a Wednesday; its week is 2026-03-09 to 2026-03-15

afterEach(() => {
  const db = getDb()
  db.prepare('DELETE FROM custom_goals').run()
  db.prepare("DELETE FROM daily_wellness WHERE date LIKE '2026-%'").run()
  db.prepare('DELETE FROM garmin_connection').run()
})

const steps = { period: 'day', label: 'Steps', input_type: 'value', target: 10000, unit: 'steps', source: 'garmin_steps' }

async function create(body: Record<string, unknown> = steps) {
  const res = await request(app).post('/api/custom-goals').send(body)
  expect(res.status).toBe(201)
  return res.body as { id: number }
}
async function find(id: number, date = DATE) {
  const res = await request(app).get(`/api/custom-goals?date=${date}`)
  return res.body.goals.find((g: { id: number }) => g.id === id)
}
const watch = (date: string, steps: number | null, sleepMinutes: number | null = null) =>
  getDb().prepare('INSERT INTO daily_wellness (date, steps, sleep_minutes) VALUES (?, ?, ?)').run(date, steps, sleepMinutes)
const typed = (id: number, date: string, value: number) => request(app).post(`/api/custom-goals/${id}/log`).send({ date, value })

describe('goals fed by a data source', () => {
  it('uses the watch steps for the day', async () => {
    const g = await create()
    watch(DATE, 8200)
    expect(await find(g.id)).toMatchObject({ today_value: 8200, current: 8200, source: 'garmin_steps', source_label: 'Garmin steps', source_today: true })
  })

  it('lets the watch win for a day it has synced, ignoring what was typed in', async () => {
    const g = await create()
    await typed(g.id, DATE, 3000)
    watch(DATE, 8200)
    expect((await find(g.id)).today_value).toBe(8200)
  })

  it('falls back to what was typed in on days the watch has not synced', async () => {
    const g = await create()
    await typed(g.id, DATE, 3000)
    const found = await find(g.id)
    expect(found).toMatchObject({ today_value: 3000, source_today: false })
  })

  it('adds the days up for weekly goals, mixing watch days and typed days', async () => {
    const g = await create({ ...steps, period: 'week', target: 50000 })
    watch('2026-03-09', 9000)
    watch('2026-03-10', 11000)
    await typed(g.id, '2026-03-11', 4000)
    await typed(g.id, '2026-03-09', 500) // the watch has this day, so this is ignored
    expect((await find(g.id)).current).toBe(24000)
  })

  it('turns sleep minutes into hours', async () => {
    const g = await create({ period: 'day', label: 'Sleep', input_type: 'value', target: 8, unit: 'hours', source: 'garmin_sleep' })
    watch(DATE, null, 450)
    expect((await find(g.id)).today_value).toBe(7.5)
  })

  it('ignores a day where the watch has no figure for this measure', async () => {
    const g = await create({ period: 'day', label: 'Sleep', input_type: 'value', target: 8, unit: 'hours', source: 'garmin_sleep' })
    watch(DATE, 5000, null) // steps but no sleep
    await typed(g.id, DATE, 6)
    expect((await find(g.id)).today_value).toBe(6)
  })

  it('goes back to typed entry when unlinked', async () => {
    const g = await create()
    await typed(g.id, DATE, 3000)
    watch(DATE, 8200)
    expect((await request(app).put(`/api/custom-goals/${g.id}`).send({ source: null })).status).toBe(200)
    expect(await find(g.id)).toMatchObject({ today_value: 3000, source: null, source_today: false })
  })

  it('only suits amount goals and known sources', async () => {
    const post = (b: Record<string, unknown>) => request(app).post('/api/custom-goals').send({ ...steps, ...b })
    expect((await post({ input_type: 'counter' })).status).toBe(400)
    expect((await post({ input_type: 'both', amount_target: 5 })).status).toBe(400)
    expect((await post({ source: 'fitbit' })).status).toBe(400)
    const plain = await create({ period: 'day', label: 'Water', target: 3 })
    expect((await request(app).put(`/api/custom-goals/${plain.id}`).send({ source: 'garmin_steps' })).status).toBe(400)
    const g = await create()
    expect((await request(app).put(`/api/custom-goals/${g.id}`).send({ input_type: 'counter' })).status).toBe(400)
  })

  it('shows the watch days in History and the Year in review', async () => {
    const g = await create()
    getDb().prepare("UPDATE custom_goals SET created_at = '2026-01-01 09:00:00' WHERE id = ?").run(g.id)
    watch('2026-03-09', 12000)
    watch('2026-03-10', 8000)
    const res = await request(app).get('/api/custom-goals/history?start=2026-03-01&end=2026-03-31')
    const h = res.body.goals.find((x: { id: number }) => x.id === g.id)
    expect(h.points).toEqual([{ date: '2026-03-09', value: 12000 }, { date: '2026-03-10', value: 8000 }])
    const review = customGoalsYear(2026, '2026-03-11').find((x) => x.id === g.id)
    expect(review).toMatchObject({ total: 20000, met_periods: 1 }) // only 9 March reached 10,000
  })

  it('offers watch sources once the watch is connected or has synced, and workouts always', async () => {
    const keys = async () => ((await request(app).get('/api/custom-goals/sources')).body.sources as Array<{ key: string }>).map((s) => s.key)
    const watchOnly = async () => (await keys()).filter((k) => !k.startsWith('sessions:'))
    expect(await watchOnly()).toEqual([])
    expect(await keys()).toEqual(expect.arrayContaining(['sessions:any', 'sessions:yoga', 'sessions:hiit']))
    watch(DATE, 5000, null)
    expect(await watchOnly()).toEqual(['garmin_steps'])
    getDb().prepare("INSERT INTO garmin_connection (id, api_key) VALUES (1, 'x')").run()
    expect(await watchOnly()).toEqual(['garmin_steps', 'garmin_sleep'])
  })
})
