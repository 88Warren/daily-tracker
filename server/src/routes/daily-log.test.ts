import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

const testKey = '2099-12-30'

afterAll(() => {
  getDb().prepare('DELETE FROM daily_log_data WHERE entry_key = ?').run(testKey)
})

describe('/api/daily-log', () => {
  it('stores and returns a daily entry', async () => {
    const value = { food: [{ n: 'Oats', kcal: 250, p: 10 }] }
    const saved = await request(app).put(`/api/daily-log/${testKey}`).send(value)

    expect(saved.status).toBe(200)
    expect(saved.body).toEqual({ key: testKey, value })

    const loaded = await request(app).get('/api/daily-log')
    expect(loaded.status).toBe(200)
    expect(loaded.body.entries[testKey]).toEqual(value)
  })

  it('rejects invalid keys and non-object values', async () => {
    expect((await request(app).put('/api/daily-log/2026-02-30').send({})).status).toBe(400)
    expect((await request(app).put(`/api/daily-log/${testKey}`).send([])).status).toBe(400)
  })
})
