import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

const days = [
  { name: 'Push', exercises: ['Test Bench', '', ''] },
  { name: 'Pull', exercises: ['Test Row'] },
]

afterEach(() => {
  getDb().prepare("DELETE FROM workout_programmes WHERE name LIKE 'Test %'").run()
})

describe('programmes', () => {
  it('creates, pads slots to 8, updates, activates and deletes', async () => {
    const created = await request(app).post('/api/programmes').send({ name: 'Test PPL', days })
    expect(created.status).toBe(201)
    expect(created.body.days[0].exercises).toHaveLength(8)

    const id = created.body.id
    const renamed = await request(app).put(`/api/programmes/${id}`).send({ name: 'Test Renamed' })
    expect(renamed.body.name).toBe('Test Renamed')

    const other = await request(app).post('/api/programmes').send({ name: 'Test Other', days })
    expect((await request(app).post(`/api/programmes/${other.body.id}/activate`)).status).toBe(200)
    const list = await request(app).get('/api/programmes')
    const active = list.body.programmes.filter((p: { active: boolean }) => p.active)
    expect(active).toHaveLength(1)
    expect(active[0].id).toBe(other.body.id)

    expect((await request(app).delete(`/api/programmes/${id}`)).status).toBe(200)
  })

  it('rejects invalid days', async () => {
    expect((await request(app).post('/api/programmes').send({ name: 'Test Bad', days: [] })).status).toBe(400)
    expect((await request(app).post('/api/programmes').send({ name: 'Test Bad', days: [{ name: '', exercises: [] }] })).status).toBe(400)
  })
})
