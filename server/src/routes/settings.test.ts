import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

const KEYS = ['distance_unit', 'weight_unit']
const clean = () => { for (const k of KEYS) getDb().prepare('DELETE FROM app_settings WHERE key = ?').run(k) }
let theme: string | undefined
beforeAll(() => { theme = (getDb().prepare("SELECT value FROM app_settings WHERE key = 'theme'").get() as { value: string } | undefined)?.value })
beforeEach(clean)
afterAll(() => {
  clean()
  if (theme) getDb().prepare("UPDATE app_settings SET value = ? WHERE key = 'theme'").run(theme)
})

describe('units settings', () => {
  it('saves the distance and weight units and returns them as words', async () => {
    const res = await request(app).put('/api/settings').send({ distance_unit: 'km', weight_unit: 'st' })
    expect(res.status).toBe(200)
    expect(res.body.settings).toMatchObject({ distance_unit: 'km', weight_unit: 'st' })
    expect((await request(app).get('/api/settings')).body.settings).toMatchObject({ distance_unit: 'km', weight_unit: 'st' })
  })
  it('leaves them unset for the original account until chosen (miles and kg)', async () => {
    const s = (await request(app).get('/api/settings')).body.settings
    expect(s.distance_unit).toBeUndefined()
    expect(s.weight_unit).toBeUndefined()
  })
  it('refuses a unit it does not know, and changes nothing', async () => {
    await request(app).put('/api/settings').send({ weight_unit: 'kg' })
    for (const body of [{ distance_unit: 'furlongs' }, { weight_unit: 'stone' }, { distance_unit: 5 }]) {
      expect((await request(app).put('/api/settings').send(body)).status).toBe(400)
    }
    expect((await request(app).get('/api/settings')).body.settings.weight_unit).toBe('kg')
  })
  it('still accepts the theme, and refuses an unknown one', async () => {
    expect((await request(app).put('/api/settings').send({ theme: 'dark' })).body.settings.theme).toBe('dark')
    expect((await request(app).put('/api/settings').send({ theme: 'neon' })).status).toBe(400)
  })
})
