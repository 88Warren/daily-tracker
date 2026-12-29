import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'
import { customGoalsYear } from '../utils/customGoalsReview'

const TODAY = '2026-03-11' // a Wednesday

afterEach(() => {
  const db = getDb()
  db.prepare('DELETE FROM custom_goals').run()
  db.prepare('DELETE FROM body_metrics').run()
})

async function make(body: Record<string, unknown>, madeOn = '2025-01-01') {
  const res = await request(app).post('/api/custom-goals').send(body)
  expect(res.status).toBe(201)
  getDb().prepare('UPDATE custom_goals SET created_at = ? WHERE id = ?').run(`${madeOn} 09:00:00`, res.body.id)
  return res.body.id as number
}
const log = (id: number, date: string, value: number) => request(app).post(`/api/custom-goals/${id}/log`).send({ date, value })
const year = (y = 2025) => customGoalsYear(y, TODAY)
const find = (id: number, y = 2025) => year(y).find((g) => g.id === id) as Record<string, unknown>

describe('year in review: your own goals', () => {
  it('counts the weeks a weekly goal was met', async () => {
    const id = await make({ period: 'week', label: 'Read', target: 3, unit: 'times' })
    await log(id, '2025-02-04', 3) // week of 3 Feb: met
    await log(id, '2025-02-12', 1) // week of 10 Feb: not met
    await log(id, '2025-02-13', 2) // same week, now 3: met
    await log(id, '2025-02-20', 1) // week of 17 Feb: not met
    const g = find(id)
    expect(g).toMatchObject({ total: 7, met_periods: 2 })
    expect(g.total_periods).toBeGreaterThan(50) // every week of 2025 from the day it was made
  })

  it('counts days under the limit for a stay-under goal', async () => {
    const id = await make({ period: 'day', label: 'Coffee', target: 2, direction: 'below', unit: 'cups' }, '2025-12-29')
    await log(id, '2025-12-29', 1)
    await log(id, '2025-12-30', 4)
    const g = find(id)
    expect(g).toMatchObject({ total: 5, total_periods: 3, met_periods: 2 }) // 29th and 31st under, 30th over
  })

  it('does not count the weeks before a goal was made', async () => {
    const id = await make({ period: 'week', label: 'Clean', target: 1 }, '2025-12-15')
    const g = find(id)
    expect(g.total_periods).toBe(3) // weeks of 15, 22 and 29 December
  })

  it('reports a yearly goal as one total', async () => {
    const id = await make({ period: 'year', label: 'Pages', target: 100 })
    await log(id, '2025-03-01', 60)
    await log(id, '2025-09-01', 50)
    expect(find(id)).toMatchObject({ total: 110, met: true })
  })

  it('includes what shorter goals add to a weekly goal', async () => {
    const daily = await make({ period: 'day', label: 'Walk', target: 1, rollup: false })
    const weekly = await make({ period: 'week', label: 'Walk week', target: 2, fed_by_id: daily })
    await log(daily, '2025-06-03', 1)
    await log(daily, '2025-06-04', 1)
    expect(find(weekly)).toMatchObject({ total: 2 })
  })

  it('counts count and amount goals only when both are reached', async () => {
    const id = await make({ period: 'week', label: 'Yoga', input_type: 'both', target: 2, unit: 'sessions', amount_target: 60, amount_unit: 'minutes' })
    const add = (date: string, amount: number) => request(app).post(`/api/custom-goals/${id}/sessions`).send({ date, amount })
    await add('2025-05-05', 30); await add('2025-05-06', 40) // week of 5 May: 2 sessions, 70 min: met
    await add('2025-05-12', 20); await add('2025-05-13', 20) // week of 12 May: 2 sessions, 40 min: not met
    await add('2025-05-20', 90) // week of 19 May: 1 session: not met
    const g = find(id)
    expect(g).toMatchObject({ total: 5, amount_total: 200, met_periods: 1 })
  })

  it('summarises quit, mood and body weight goals', async () => {
    const quit = await make({ period: 'day', label: 'No smoking', input_type: 'quit', target: 30, quit_since: '2025-12-01' })
    const mood = await make({ period: 'day', label: 'Mood', input_type: 'mood' })
    const weight = await make({ period: 'day', label: 'Lose', input_type: 'weight', target: 70, direction: 'below' })
    await log(mood, '2025-03-01', 4); await log(mood, '2025-03-02', 3)
    getDb().prepare("INSERT INTO body_metrics (date, weight_kg) VALUES ('2025-01-05', 80), ('2025-11-05', 74)").run()
    expect(find(quit)).toMatchObject({ quit_days: 30 }) // 1 Dec to 31 Dec
    expect(find(mood)).toMatchObject({ average: 3.5, days_logged: 2 })
    expect(find(weight)).toMatchObject({ weight_start: 80, weight_end: 74 })
  })

  it('leaves out goals made after the year and goals stopped before it', async () => {
    const later = await make({ period: 'day', label: 'Later', target: 1 }, '2026-02-01')
    const stopped = await make({ period: 'year', label: 'Old', target: 5, stopped_year: 2025 })
    expect(year(2025).map((g) => g.id)).not.toContain(later)
    expect(year(2025).map((g) => g.id)).not.toContain(stopped)
  })

  it('is part of the year summary', async () => {
    const id = await make({ period: 'year', label: 'Pages', target: 100 })
    await log(id, '2025-03-01', 60)
    const res = await request(app).get('/api/review/summary?year=2025')
    expect(res.body.custom_goals.find((g: { id: number }) => g.id === id)).toMatchObject({ total: 60, met: false })
  })
})
