import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

afterEach(() => {
  getDb().prepare('DELETE FROM ui_layout').run()
})

describe('/api/layout', () => {
  it('starts empty for every page', async () => {
    const res = await request(app).get('/api/layout')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ orders: { today: [], week: [], month: [], year: [] }, hidden: [] })
  })

  it('saves the card order for one page without touching the others', async () => {
    await request(app).put('/api/layout').send({ page: 'today', order: ['day:water', 'day:run'] })
    await request(app).put('/api/layout').send({ page: 'week', order: ['week:drink_free'] })
    const res = await request(app).get('/api/layout')
    expect(res.body.orders.today).toEqual(['day:water', 'day:run'])
    expect(res.body.orders.week).toEqual(['week:drink_free'])
    expect(res.body.orders.month).toEqual([])
  })

  it('overwrites an earlier order and de-duplicates ids', async () => {
    await request(app).put('/api/layout').send({ page: 'today', order: ['a', 'b'] })
    await request(app).put('/api/layout').send({ page: 'today', order: ['b', 'b', 'a'] })
    const res = await request(app).get('/api/layout')
    expect(res.body.orders.today).toEqual(['b', 'a'])
  })

  it('saves hidden cards, including custom goal ids', async () => {
    const put = await request(app).put('/api/layout').send({ hidden: ['day:water', 'custom:3'] })
    expect(put.status).toBe(200)
    expect(put.body.hidden).toEqual(['day:water', 'custom:3'])
    const res = await request(app).get('/api/layout')
    expect(res.body.hidden).toEqual(['day:water', 'custom:3'])
  })

  it('saves order and hidden together in one request', async () => {
    const res = await request(app).put('/api/layout').send({ page: 'year', order: ['year:books'], hidden: ['year:books'] })
    expect(res.body.orders.year).toEqual(['year:books'])
    expect(res.body.hidden).toEqual(['year:books'])
  })

  it('rejects bad input', async () => {
    const put = (body: unknown) => request(app).put('/api/layout').send(body as object)
    expect((await put({})).status).toBe(400)
    expect((await put({ page: 'decade', order: [] })).status).toBe(400)
    expect((await put({ page: 'today' })).status).toBe(400)
    expect((await put({ page: 'today', order: 'water' })).status).toBe(400)
    expect((await put({ page: 'today', order: ['ok', 5] })).status).toBe(400)
    expect((await put({ hidden: ['has space'] })).status).toBe(400)
    expect((await put({ hidden: ['x'.repeat(65)] })).status).toBe(400)
  })
})
