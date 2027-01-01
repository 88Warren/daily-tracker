import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'
import { seedTargetsForYear } from './testHelpers'

beforeAll(() => seedTargetsForYear(2026))
afterEach(() => {
  const db = getDb()
  db.prepare('DELETE FROM workout_sessions').run()
  db.prepare("DELETE FROM habit_logs WHERE habit_key = 'weights_session'").run()
})

const circuit = {
  date: '2026-03-11', kind: 'circuit', name: 'Tuesday circuit', minutes: 45, avg_hr: 142, max_hr: 171, feeling: 4, note: 'Tough but good',
  parts: [
    { label: 'Round 1', seconds: 272, detail: '10 burpees, 20 squats' },
    { label: 'Round 2', seconds: 281 },
  ],
}

describe('workout sessions', () => {
  it('saves a circuit with its rounds and times, and a DVD with how it felt', async () => {
    const made = await request(app).post('/api/workout-sessions').send(circuit)
    expect(made.status).toBe(201)
    expect(made.body).toMatchObject({ kind: 'circuit', name: 'Tuesday circuit', minutes: 45, avg_hr: 142, max_hr: 171, feeling: 4 })
    expect(made.body.parts).toEqual([
      { label: 'Round 1', seconds: 272, detail: '10 burpees, 20 squats' },
      { label: 'Round 2', seconds: 281, detail: '' },
    ])
    const dvd = await request(app).post('/api/workout-sessions').send({ date: '2026-03-11', kind: 'home', name: 'Insanity: Cardio Challenge', feeling: 2, avg_hr: 150 })
    expect(dvd.status).toBe(201)
    const day = await request(app).get('/api/workout-sessions?date=2026-03-11')
    expect(day.body.sessions.map((s: { name: string }) => s.name)).toEqual(['Tuesday circuit', 'Insanity: Cardio Challenge'])
  })

  it('updates a session and replaces its rounds, and deletes it with them', async () => {
    const made = await request(app).post('/api/workout-sessions').send(circuit)
    const updated = await request(app).put(`/api/workout-sessions/${made.body.id}`).send({ ...circuit, feeling: 5, parts: [{ label: 'Only round', seconds: 600 }] })
    expect(updated.status).toBe(200)
    expect(updated.body.feeling).toBe(5)
    expect(updated.body.parts).toEqual([{ label: 'Only round', seconds: 600, detail: '' }])
    expect((await request(app).delete(`/api/workout-sessions/${made.body.id}`)).status).toBe(200)
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM workout_session_parts').get()).toEqual({ n: 0 })
    expect((await request(app).delete(`/api/workout-sessions/${made.body.id}`)).status).toBe(404)
  })

  it('rejects bad input', async () => {
    const send = (body: object) => request(app).post('/api/workout-sessions').send({ date: '2026-03-11', kind: 'class', ...body })
    expect((await send({ kind: 'pogo' })).status).toBe(400)
    expect((await send({ feeling: 6 })).status).toBe(400)
    expect((await send({ avg_hr: 20 })).status).toBe(400)
    expect((await send({ avg_hr: 160, max_hr: 150 })).status).toBe(400)
    expect((await send({ minutes: -5 })).status).toBe(400)
    expect((await send({ parts: [{ label: '', seconds: 5 }] })).status).toBe(400)
    expect((await send({ parts: [{ label: 'Round', seconds: 1.5 }] })).status).toBe(400)
    expect((await send({ date: 'yesterday' })).status).toBe(400)
  })

  it('lists sessions in a range, and remembers names to pick again', async () => {
    await request(app).post('/api/workout-sessions').send({ date: '2026-03-02', kind: 'home', name: 'Insanity: Max Interval' })
    await request(app).post('/api/workout-sessions').send({ date: '2026-03-11', kind: 'class', name: 'Spin with Sam' })
    getDb().prepare("INSERT INTO habit_logs (date, habit_key, value) VALUES ('2026-03-05', 'weights_session', 1), ('2026-03-06', 'weights_session', 0), ('2026-04-01', 'weights_session', 1)").run()
    const range = await request(app).get('/api/workout-sessions/range?start=2026-03-01&end=2026-03-31')
    expect(range.body.sessions.map((s: { name: string }) => s.name)).toEqual(['Spin with Sam', 'Insanity: Max Interval'])
    expect(range.body.weights_days).toEqual(['2026-03-05'])
    const names = await request(app).get('/api/workout-sessions/names')
    expect(names.body.names).toEqual([{ kind: 'class', name: 'Spin with Sam' }, { kind: 'home', name: 'Insanity: Max Interval' }])
  })
})

describe('workouts in the week', () => {
  it('counts weights days and sessions together, in the weekly Workouts goal and on the workout page', async () => {
    getDb().prepare("INSERT INTO habit_logs (date, habit_key, value) VALUES ('2026-03-09', 'weights_session', 1)").run()
    await request(app).post('/api/workout-sessions').send({ date: '2026-03-11', kind: 'class', name: 'Spin' })
    await request(app).post('/api/workout-sessions').send({ date: '2026-03-13', kind: 'hyrox' })
    await request(app).post('/api/workout-sessions').send({ date: '2026-03-16', kind: 'yoga' }) // the next week
    const goals = await request(app).get('/api/goals/weekly?week=2026-W11')
    const workouts = goals.body.goals.find((g: { goal_key: string }) => g.goal_key === 'weights_sessions')
    expect(workouts).toMatchObject({ label: 'Workouts', current: 3 })
    const day = await request(app).get('/api/workout-sessions?date=2026-03-11')
    expect(day.body.week).toMatchObject({ start: '2026-03-09', end: '2026-03-15', weights: 1, sessions: 2, total: 3 })
  })
})

describe('weights training setting', () => {
  it('can be switched off and on, and is on when never set', async () => {
    expect((await request(app).get('/api/settings')).body.settings.track_weights).toBeUndefined()
    expect((await request(app).put('/api/settings').send({ track_weights: 0 })).status).toBe(200)
    expect((await request(app).get('/api/settings')).body.settings.track_weights).toBe(0)
    expect((await request(app).put('/api/settings').send({ track_weights: 1 })).status).toBe(200)
    expect((await request(app).get('/api/settings')).body.settings.track_weights).toBe(1)
    getDb().prepare("DELETE FROM app_settings WHERE key = 'track_weights'").run()
  })
})
