import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

afterEach(() => {
  getDb().prepare("DELETE FROM custom_exercises WHERE name LIKE 'Test %'").run()
})

describe('custom exercises', () => {
  it('creates, lists, rejects duplicates (any case) and deletes', async () => {
    const created = await request(app).post('/api/exercises').send({ name: '  Test  Cable Fly ', sets: 4, reps: 12, kg: 15 })
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({ name: 'Test Cable Fly', sets: 4, reps: 12, kg: 15 })

    expect((await request(app).post('/api/exercises').send({ name: 'test cable fly' })).status).toBe(409)

    const list = await request(app).get('/api/exercises')
    expect(list.body.exercises.some((e: { name: string }) => e.name === 'Test Cable Fly')).toBe(true)

    expect((await request(app).delete(`/api/exercises/${created.body.id}`)).status).toBe(200)
    expect((await request(app).delete(`/api/exercises/${created.body.id}`)).status).toBe(404)
  })

  it('requires a name and defaults sets/reps', async () => {
    expect((await request(app).post('/api/exercises').send({ name: ' ' })).status).toBe(400)
    const res = await request(app).post('/api/exercises').send({ name: 'Test Plain' })
    expect(res.body).toMatchObject({ sets: 3, reps: 10, kg: null })
  })
})
