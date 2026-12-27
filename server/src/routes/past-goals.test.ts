import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

afterEach(() => {
  const db = getDb()
  db.prepare('DELETE FROM custom_goal_logs').run()
  db.prepare('DELETE FROM custom_goals').run()
})

async function makeGoal(label: string, input_type = 'counter', period = 'day') {
  const res = await request(app).post('/api/custom-goals').send({ period, label, target: 3, input_type })
  return res.body.id as number
}

describe('importing history for your own goals', () => {
  it('adds past entries for goals that exist and reports ones that do not', async () => {
    await makeGoal('Stretch', 'toggle')
    await makeGoal('Pages read')
    const csv = 'date,goal,value\n2026-01-02,Stretch,\n2026-01-02,pages read,30\n2026-01-03,Pages read,12\n2026-01-03,Cold plunge,1\n'
    const dry = await request(app).post('/api/import/custom_goals').send({ text: csv, dryRun: true })
    expect(dry.body.counts).toEqual({ entries: 3, goals: 2, already_in_app: 0 })
    expect(dry.body.saved).toBe(false)
    expect(dry.body.warnings.join(' ')).toContain('Cold plunge')

    const done = await request(app).post('/api/import/custom_goals').send({ text: csv })
    expect(done.body.saved).toBe(true)
    const hist = await request(app).get('/api/custom-goals/history?start=2026-01-01&end=2026-01-31')
    const byLabel = Object.fromEntries(hist.body.goals.map((g: { label: string }) => [g.label, g]))
    expect(byLabel['Pages read'].total).toBe(42)
    expect(byLabel['Pages read'].days_logged).toBe(2)
    expect(byLabel['Stretch'].total).toBe(1)
  })

  it('skips entries already in the app, so importing twice is safe', async () => {
    await makeGoal('Pages read')
    const csv = 'date,goal,value\n2026-02-01,Pages read,5\n'
    await request(app).post('/api/import/custom_goals').send({ text: csv })
    const again = await request(app).post('/api/import/custom_goals').send({ text: csv })
    expect(again.body.counts).toEqual({ entries: 0, goals: 0, already_in_app: 1 })
    expect(again.body.saved).toBe(false)
  })

  it('reads the file the export writes (date, goal, period, value)', async () => {
    await makeGoal('Pages read')
    const csv = 'date,goal,period,value\n2026-03-01,Pages read,day,8\n'
    const res = await request(app).post('/api/import/custom_goals').send({ text: csv })
    expect(res.body.counts.entries).toBe(1)
  })

  it('explains a file with the wrong columns', async () => {
    const res = await request(app).post('/api/import/custom_goals').send({ text: 'when,what\n1,2\n' })
    expect(res.status).toBe(400)
    expect(res.body.error).toContain('date, goal')
  })
})

describe('GET /api/custom-goals/history', () => {
  it('needs a date range', async () => {
    expect((await request(app).get('/api/custom-goals/history')).status).toBe(400)
  })

  it('leaves out entries outside the range and yearly goals', async () => {
    const id = await makeGoal('Pages read')
    await makeGoal('Big year', 'counter', 'year')
    await request(app).post(`/api/custom-goals/${id}/log`).send({ date: '2026-04-02', value: 4 })
    await request(app).post(`/api/custom-goals/${id}/log`).send({ date: '2026-05-02', value: 9 })
    const res = await request(app).get('/api/custom-goals/history?start=2026-04-01&end=2026-04-30')
    expect(res.body.goals.map((g: { label: string }) => g.label)).toEqual(['Pages read'])
    expect(res.body.goals[0].total).toBe(4)
  })
})

describe('optional trackers and goals', () => {
  afterEach(async () => {
    getDb().prepare("DELETE FROM app_settings WHERE key IN ('track_food','track_water','track_workouts')").run()
    await request(app).put('/api/settings').send({ water_target: 2500 })
  })

  it('saves tracker switches and lets a goal be cleared again', async () => {
    const on = await request(app).put('/api/settings').send({ track_water: 1, track_food: 0, water_target: null })
    expect(on.body.settings.track_water).toBe(1)
    expect(on.body.settings.track_food).toBe(0)
    expect(on.body.settings.water_target).toBeUndefined()
  })

  it('does not clear a setting that must always have a value', async () => {
    const res = await request(app).put('/api/settings').send({ theme: null })
    expect(res.body.settings.theme).toBeTruthy()
  })
})

describe('trends.has', () => {
  it('says what the account has ever logged', async () => {
    const res = await request(app).get('/api/trends?start=2026-01-01&end=2026-01-31')
    expect(res.body.has).toEqual(expect.objectContaining({ workouts: expect.any(Boolean), weight: expect.any(Boolean), five_k: expect.any(Boolean) }))
  })
})
