import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

const D1 = '2031-02-01'

afterEach(() => {
  const db = getDb()
  db.prepare('DELETE FROM workout_sets WHERE date = ?').run(D1)
  db.prepare('DELETE FROM workout_days WHERE date = ?').run(D1)
  db.prepare('DELETE FROM habit_logs WHERE date = ?').run(D1)
})

async function addSet(body: Record<string, unknown> = {}) {
  return request(app).post('/api/workouts').send({ date: D1, exercise: 'Test Squat', kg: 50, reps: 8, ...body })
}

describe('workout days', () => {
  it('stores the superset partner on a set', async () => {
    const res = await addSet({ superset_with: 'Test Curl', superset_kg: 12.5, superset_reps: 12 })
    expect(res.status).toBe(201)
    expect(res.body.superset_with).toBe('Test Curl')
    expect(res.body.superset_kg).toBe(12.5)
    expect(res.body.superset_reps).toBe(12)
    expect(res.body.single_leg).toBe(0)
    const single = await addSet({ single_leg: true })
    expect(single.body.single_leg).toBe(1)
  })

  it('saving a day locks sets and marks weights_session done', async () => {
    await addSet()
    const save = await request(app).post(`/api/workouts/days/${D1}/confirm`).send({ note: 'Felt tired' })
    expect(save.status).toBe(200)

    const day = await request(app).get('/api/workouts').query({ date: D1 })
    expect(day.body.confirmed).toBe(true)
    expect(day.body.note).toBe('Felt tired')

    const habit = getDb()
      .prepare("SELECT value FROM habit_logs WHERE date = ? AND habit_key = 'weights_session'")
      .get(D1) as { value: number }
    expect(habit.value).toBe(1)

    expect((await addSet()).status).toBe(409)
    expect((await request(app).delete(`/api/workouts/${day.body.sets[0].id}`)).status).toBe(409)
    expect((await request(app).put(`/api/workouts/days/${D1}/note`).send({ note: 'x' })).status).toBe(409)
  })

  it('reopening unlocks the day and clears the weights session', async () => {
    await addSet()
    await request(app).post(`/api/workouts/days/${D1}/confirm`).send({})
    await request(app).delete(`/api/workouts/days/${D1}/confirm`)

    const habit = getDb()
      .prepare("SELECT value FROM habit_logs WHERE date = ? AND habit_key = 'weights_session'")
      .get(D1) as { value: number }
    expect(habit.value).toBe(0)
    expect((await addSet()).status).toBe(201)
  })

  it('rejects saving an empty day, but allows a note-only day without marking weights done', async () => {
    expect((await request(app).post(`/api/workouts/days/${D1}/confirm`).send({})).status).toBe(400)
    expect((await request(app).post(`/api/workouts/days/${D1}/confirm`).send({ note: 'Ill, skipped' })).status).toBe(200)
    const habit = getDb()
      .prepare("SELECT value FROM habit_logs WHERE date = ? AND habit_key = 'weights_session'")
      .get(D1)
    expect(habit).toBeUndefined()
  })

  it('lists saved days with sets and notes', async () => {
    await addSet()
    await request(app).post(`/api/workouts/days/${D1}/confirm`).send({ note: 'Good' })
    const res = await request(app).get('/api/workouts/days').query({ start: D1, end: D1 })
    expect(res.body.days).toHaveLength(1)
    expect(res.body.days[0].note).toBe('Good')
    expect(res.body.days[0].sets).toHaveLength(1)
  })
})
