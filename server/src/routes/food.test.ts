import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

const D1 = '2031-01-01'
const D2 = '2031-01-02'

afterEach(() => {
  const db = getDb()
  db.prepare("DELETE FROM food_entries WHERE name LIKE 'Test %'").run()
  db.prepare("DELETE FROM food_library WHERE name LIKE 'Test %'").run()
  db.prepare('DELETE FROM food_days WHERE date IN (?, ?)').run(D1, D2)
})

async function add(date: string, body: Record<string, unknown>) {
  const res = await request(app).post('/api/food').send({ date, name: 'test chicken', kcal: 200, protein_g: 40, ...body })
  expect(res.status).toBe(201)
  return res.body as { id: number; name: string }
}

describe('food library', () => {
  it('capitalises names and remembers the latest values', async () => {
    const e = await add(D1, { kcal: 200 })
    expect(e.name).toBe('Test chicken')
    await add(D2, { kcal: 300 })
    const lib = await request(app).get('/api/food/library')
    const item = lib.body.entries.filter((f: { name: string }) => f.name === 'Test chicken')
    expect(item).toHaveLength(1)
    expect(item[0].kcal).toBe(300)
  })

  it('editing an entry updates the library but not other days', async () => {
    const day1 = await add(D1, { kcal: 200 })
    const day2 = await add(D2, { kcal: 200 })
    await request(app).patch(`/api/food/${day2.id}`).send({ kcal: 350 })
    const d1 = await request(app).get('/api/food').query({ date: D1 })
    expect(d1.body.entries.find((x: { id: number }) => x.id === day1.id).kcal).toBe(200)
    const lib = await request(app).get('/api/food/library')
    expect(lib.body.entries.find((f: { name: string }) => f.name === 'Test chicken').kcal).toBe(350)
  })
})

describe('saving a day', () => {
  it('blocks add, edit and delete until reopened', async () => {
    const e = await add(D1, {})
    await request(app).post(`/api/food/days/${D1}/confirm`)
    expect((await request(app).get('/api/food').query({ date: D1 })).body.confirmed).toBe(true)
    expect((await request(app).post('/api/food').send({ date: D1, name: 'Test x', kcal: 1, protein_g: 1 })).status).toBe(409)
    expect((await request(app).patch(`/api/food/${e.id}`).send({ kcal: 5 })).status).toBe(409)
    expect((await request(app).delete(`/api/food/${e.id}`)).status).toBe(409)
    await request(app).delete(`/api/food/days/${D1}/confirm`)
    expect((await request(app).patch(`/api/food/${e.id}`).send({ kcal: 5 })).status).toBe(200)
  })
})

describe('fat and carbs', () => {
  const day = '2039-04-01'
  const cleanUp = () => {
    getDb().prepare('DELETE FROM food_entries WHERE date = ?').run(day)
    getDb().prepare("DELETE FROM food_library WHERE name LIKE 'Fatcarb%'").run()
  }
  beforeEach(cleanUp)
  afterAll(cleanUp)

  it('saves them with the entry and remembers them for next time', async () => {
    const res = await request(app).post('/api/food').send({ date: day, name: 'fatcarb toast', kcal: 120, protein_g: 4, fat_g: 1.55, carbs_g: 23 })
    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({ fat_g: 1.6, carbs_g: 23 })
    const lib = (await request(app).get('/api/food/library')).body.entries.find((e: { name: string }) => e.name === 'Fatcarb toast')
    expect(lib).toMatchObject({ fat_g: 1.6, carbs_g: 23 })
  })
  it('leaves them empty when not given, rather than zero', async () => {
    const res = await request(app).post('/api/food').send({ date: day, name: 'fatcarb plain', kcal: 50, protein_g: 1 })
    expect(res.body).toMatchObject({ fat_g: null, carbs_g: null })
  })
  it('keeps them on an edit that does not send them, and clears them when sent empty', async () => {
    const { body } = await request(app).post('/api/food').send({ date: day, name: 'fatcarb edit', kcal: 50, protein_g: 1, fat_g: 2, carbs_g: 8 })
    expect((await request(app).patch(`/api/food/${body.id}`).send({ kcal: 60 })).body).toMatchObject({ kcal: 60, fat_g: 2, carbs_g: 8 })
    expect((await request(app).patch(`/api/food/${body.id}`).send({ fat_g: null, carbs_g: '' })).body).toMatchObject({ fat_g: null, carbs_g: null })
  })
  it('refuses amounts that are not sensible', async () => {
    for (const bad of [{ fat_g: -1 }, { carbs_g: 'lots' }, { fat_g: 5000 }]) {
      expect((await request(app).post('/api/food').send({ date: day, name: 'fatcarb bad', kcal: 50, protein_g: 1, ...bad })).status).toBe(400)
    }
  })
})
