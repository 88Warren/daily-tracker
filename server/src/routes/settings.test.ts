import request from 'supertest'
import app from '../index'
import fs from 'fs'
import path from 'path'
import { getDb } from '../db/database'

const KEYS = ['distance_unit', 'weight_unit', 'accent', 'accent_custom']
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

describe('accent colour', () => {
  const accents = ['rose', 'coral', 'green', 'teal', 'blue', 'purple']
  it('is not set until chosen, which means gold', async () => {
    expect((await request(app).get('/api/settings')).body.settings.accent).toBeUndefined()
  })
  it('saves each colour on offer, gold included, and refuses any other', async () => {
    for (const accent of ['gold', ...accents]) {
      expect((await request(app).put('/api/settings').send({ accent })).body.settings.accent).toBe(accent)
    }
    expect((await request(app).put('/api/settings').send({ accent: 'neon' })).status).toBe(400)
    expect((await request(app).put('/api/settings').send({ accent: '#ff0000' })).status).toBe(400)
    expect((await request(app).get('/api/settings')).body.settings.accent).toBe('purple')
  })
  it('saves a colour of your own and refuses anything that is not a six-digit colour', async () => {
    const saved = await request(app).put('/api/settings').send({ accent: 'custom', accent_custom: '#3A7BD5' })
    expect(saved.body.settings).toMatchObject({ accent: 'custom', accent_custom: '#3A7BD5' })
    for (const accent_custom of ['3A7BD5', '#3A7BD', '#GGGGGG', 'blue', '#3A7BD5; color: red', 12345]) {
      expect((await request(app).put('/api/settings').send({ accent_custom })).status).toBe(400)
    }
    expect((await request(app).get('/api/settings')).body.settings.accent_custom).toBe('#3A7BD5')
  })
  it('has styles for every colour the server accepts, in light and dark', () => {
    const css = fs.readFileSync(path.join(__dirname, '../../../client/src/styles/tokens.css'), 'utf8')
    expect(css).toContain(':root[data-accent="custom"] {')
    expect(css).toContain(':root[data-accent="custom"][data-theme="dark"] {')
    expect(css).toContain(':root[data-accent="custom"]:not([data-theme="light"]) {')
    for (const a of accents) {
      expect(css).toContain(`:root[data-accent="${a}"] {`)
      expect(css).toContain(`:root[data-accent="${a}"][data-theme="dark"] {`)
      expect(css).toContain(`:root[data-accent="${a}"]:not([data-theme="light"]) {`)
    }
  })
})
