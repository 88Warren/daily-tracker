import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

afterEach(() => {
  getDb().prepare("DELETE FROM activity_entries WHERE date LIKE '2031-%'").run()
})

describe('GET /api/trends 5K times', () => {
  it('lists timed runs close to 5 km, scaled to exactly 5 km', async () => {
    getDb().prepare(`
      INSERT INTO activity_entries (date, type, km, minutes) VALUES
        ('2031-03-01', 'Run', 5.08, 25.4),
        ('2031-03-02', 'Run', 4.83, 0),
        ('2031-03-03', 'Run', 10.1, 55),
        ('2031-03-04', 'Walk', 5, 60),
        ('2031-03-05', 'Run', 4.9, 24.5)
    `).run()
    const res = await request(app).get('/api/trends?start=2031-03-01&end=2031-03-31')
    expect(res.status).toBe(200)
    expect(res.body.run_5k_points.map((p: { date: string; value: number }) => [p.date, Math.round(p.value * 100) / 100])).toEqual([
      ['2031-03-01', 25],
      ['2031-03-05', 25],
    ])
  })
})
