import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'
import { crc32, readZipEntry, toCsv } from '../utils/zip'

describe('csv', () => {
  it('quotes commas, quotes and newlines, and keeps text that looks like a formula as text', () => {
    const csv = toCsv(['a', 'b'], [['x, y', 'say "hi"'], ['=1+1', 'line1\nline2'], [null, 5]])
    expect(csv).toBe('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n\'=1+1,"line1\nline2"\r\n,5\r\n')
  })

  it('crc32 matches the standard check value', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926)
  })
})

describe('GET /api/export', () => {
  afterEach(() => {
    const db = getDb()
    db.prepare("DELETE FROM activity_entries WHERE date = '2031-05-01'").run()
    db.prepare("DELETE FROM drink_entries WHERE date = '2031-05-01'").run()
    db.prepare("DELETE FROM goal_entries WHERE date = '2031-05-01'").run()
    db.prepare("DELETE FROM habit_logs WHERE date = '2031-05-01'").run()
  })

  it('returns a zip with one CSV per goal in the standard import format, distances in miles, parkruns split out', async () => {
    const db = getDb()
    db.prepare("INSERT INTO activity_entries (date, type, km, minutes) VALUES ('2031-05-01', 'Run', 8.04672, 40)").run()
    db.prepare("INSERT INTO drink_entries (date, name, ml, abv, units) VALUES ('2031-05-01', 'Wine, red', 0, 0, 2.5)").run()
    db.prepare("INSERT INTO goal_entries (date, year, goal_key, value, note) VALUES ('2031-05-01', 2031, 'tourist_parkrun', 1, 'parkrun | Newport | 26:10')").run()
    db.prepare("INSERT INTO habit_logs (date, habit_key, value) VALUES ('2031-05-01', 'drink_free', 1)").run()

    const res = await request(app).get('/api/export').buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = []
      r.on('data', (c: Buffer) => chunks.push(c))
      r.on('end', () => cb(null, Buffer.concat(chunks)))
    })
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('application/zip')
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="tracker-export-\d{4}-\d{2}-\d{2}\.zip"$/)

    const zip = res.body as Buffer
    const text = (name: string) => readZipEntry(zip, name)?.toString('utf8') ?? null

    expect(text('running_walking.csv')).toBe('\uFEFFdate,type,miles,time\r\n2031-05-01,Run,5,40:00\r\n')
    expect(text('alcohol_drinks.csv')).toBe('\uFEFFdate,units,kcal\r\n2031-05-01,2.5,\r\n')
    expect(text('alcohol_drink_free_days.csv')).toContain('2031-05-01')
    expect(text('parkruns.csv')).toContain('2031-05-01,Tourist,Newport,26:10')
    expect(text('yearly_goal_entries.csv')).not.toContain('Newport')
    expect(text('README.txt')).toContain('parkruns.csv')
    // never includes login tokens
    for (const name of ['settings.csv', 'README.txt']) expect(text(name)).not.toMatch(/token/i)
    expect(text('oauth_tokens.csv')).toBeNull()
  })
})

describe('meals and recipes export', () => {
  afterEach(() => {
    getDb().prepare("DELETE FROM meals WHERE name LIKE 'Test %'").run()
  })

  it('writes one row per ingredient with the meal details repeated, and keeps ingredient-less meals', async () => {
    const db = getDb()
    const m = db.prepare("INSERT INTO meals (kind, name, servings, method, source_url) VALUES ('recipe', 'Test Pancakes', 2, 'Mix, then fry', 'https://example.com/p')").run()
    db.prepare("INSERT INTO meal_ingredients (meal_id, position, name, amount, unit, kcal, protein) VALUES (?, 0, 'Flour', 100, 'g', 364, 10), (?, 1, 'Egg', 2, 'each', 72, 6.3)")
      .run(m.lastInsertRowid, m.lastInsertRowid)
    db.prepare("INSERT INTO meals (kind, name, servings) VALUES ('meal', 'Test Empty', 1)").run()

    const res = await request(app).get('/api/export').buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = []
      r.on('data', (c: Buffer) => chunks.push(c))
      r.on('end', () => cb(null, Buffer.concat(chunks)))
    })
    const csv = readZipEntry(res.body as Buffer, 'meals_and_recipes.csv')?.toString('utf8') ?? ''
    expect(csv).toContain('type,name,servings,ingredient,amount,unit,kcal,protein_g,method,link')
    expect(csv).toContain('recipe,Test Pancakes,2,Flour,100,g,364,10,Mix, then fry'.replace('Mix, then fry', '"Mix, then fry"') + ',https://example.com/p')
    expect(csv).toContain('recipe,Test Pancakes,2,Egg,2,each,72,6.3')
    expect(csv).toContain('meal,Test Empty,1,,,,,,,')
    expect(readZipEntry(res.body as Buffer, 'README.txt')?.toString('utf8')).toContain('meals_and_recipes.csv')
  })
})
