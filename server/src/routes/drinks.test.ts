import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

afterEach(() => {
  getDb().prepare("DELETE FROM saved_drinks WHERE name LIKE 'Test %'").run()
  getDb().prepare("DELETE FROM drink_entries WHERE date LIKE '2031-%'").run()
  getDb().prepare("DELETE FROM habit_logs WHERE date LIKE '2031-%'").run()
})

describe('GET /api/drinks/week', () => {
  it('returns the Monday to Sunday week with per-day drinks, units and drink-free days', async () => {
    const db = getDb()
    db.prepare(`
      INSERT INTO drink_entries (date, name, ml, abv, units) VALUES
        ('2031-03-03', 'Pint of beer', 568, 4, 2.27),
        ('2031-03-03', 'Spirit', 25, 40, 1),
        ('2031-03-09', 'Glass of wine', 175, 13, 2.28),
        ('2031-03-10', 'Next week', 175, 13, 2.28),
        ('2031-03-02', 'Last week', 175, 13, 2.28)
    `).run()
    db.prepare(`
      INSERT INTO habit_logs (date, habit_key, value) VALUES
        ('2031-03-04', 'drink_free', 1),
        ('2031-03-05', 'alcohol_units', 3)
    `).run()

    // Any day in the week gives the same week
    const res = await request(app).get('/api/drinks/week?date=2031-03-06')
    expect(res.status).toBe(200)
    expect(res.body.week_start).toBe('2031-03-03')
    expect(res.body.week_end).toBe('2031-03-09')
    expect(res.body.days.map((d: { date: string }) => d.date)).toEqual([
      '2031-03-03', '2031-03-04', '2031-03-05', '2031-03-06', '2031-03-07', '2031-03-08', '2031-03-09',
    ])
    const [mon, tue, wed] = res.body.days
    expect(mon.drinks).toBe(2)
    expect(mon.units).toBe(3.27)
    expect(tue.drink_free).toBe(true)
    expect(wed.units).toBe(3)
    expect(wed.drinks).toBe(0)
    expect(res.body.total_drinks).toBe(3)
    expect(res.body.total_units).toBe(8.55)
    expect(res.body.drink_free_days).toBe(1)
    expect(res.body.weekly_target).toBeGreaterThan(0)
  })

  it('rejects a bad date', async () => {
    const res = await request(app).get('/api/drinks/week?date=nope')
    expect(res.status).toBe(400)
  })
})

describe('GET /api/drinks/month', () => {
  it('totals the month, compares weeks and the previous month, and tracks the year so far', async () => {
    const db = getDb()
    // March 2031 starts on a Saturday. Weeks (Mon-Sun): Feb 24, Mar 3, Mar 10, Mar 17, Mar 24, Mar 31.
    db.prepare(`
      INSERT INTO drink_entries (date, name, ml, abv, units) VALUES
        ('2031-02-26', 'Feb drink', 568, 4, 2),
        ('2031-03-03', 'Pint', 568, 4, 2),
        ('2031-03-04', 'Pint', 568, 4, 2),
        ('2031-03-12', 'Wine', 175, 13, 2.5),
        ('2031-01-10', 'Jan drink', 568, 4, 5),
        ('2031-04-02', 'April drink', 568, 4, 9)
    `).run()
    db.prepare(`
      INSERT INTO habit_logs (date, habit_key, value) VALUES
        ('2031-03-05', 'drink_free', 1),
        ('2031-03-06', 'drink_free', 1),
        ('2031-03-07', 'alcohol_units', 1)
    `).run()

    const res = await request(app).get('/api/drinks/month?month=2031-03')
    expect(res.status).toBe(200)
    expect(res.body.days).toHaveLength(31)
    expect(res.body.days[2]).toMatchObject({ date: '2031-03-03', drinks: 1, units: 2 })
    expect(res.body.days[6]).toMatchObject({ date: '2031-03-07', drinks: 0, units: 1 })
    expect(res.body.drinks).toBe(3)
    expect(res.body.units).toBe(7.5)
    expect(res.body.drink_free_days).toBe(2)
    expect(res.body.previous).toMatchObject({ month: '2031-02', drinks: 1, units: 2 })

    const starts = res.body.weeks.map((w: { week_start: string }) => w.week_start)
    expect(starts).toEqual(['2031-02-24', '2031-03-03', '2031-03-10', '2031-03-17', '2031-03-24', '2031-03-31'])
    // Week of 24 Feb holds the 26 Feb drink (2 units); 3 Mar week has 2 + 2 + 1 = 5 units
    expect(res.body.weeks[0]).toMatchObject({ units: 2, drinks: 1, change: 'up' })
    expect(res.body.weeks[1]).toMatchObject({ units: 5, drinks: 2, drink_free_days: 2, change: 'up' })
    expect(res.body.weeks[2]).toMatchObject({ units: 2.5, change: 'down' })
    expect(res.body.weeks[3]).toMatchObject({ units: 0, change: 'down' })
    expect(res.body.weeks[4]).toMatchObject({ units: 0, change: 'same' })

    // Year so far runs to the end of March: 5 (Jan) + 2 (Feb) + 7.5 (Mar); April is excluded
    expect(res.body.year.units).toBe(14.5)
    expect(res.body.year.target).toBeGreaterThan(0)
    expect(res.body.weekly_target).toBeGreaterThan(0)
  })

  it('rejects a bad month', async () => {
    const res = await request(app).get('/api/drinks/month?month=2031-13')
    expect(res.status).toBe(400)
  })
})

describe('logging several of a drink', () => {
  const pint = { date: '2031-04-01', name: 'Test Pint', ml: 568, abv: 4, units: 2.27 }

  it('adds one separate drink for each in the quantity', async () => {
    const res = await request(app).post('/api/drinks').send({ ...pint, quantity: 2 })
    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({ name: 'Test Pint', units: 2.27, quantity: 2 })
    const day = await request(app).get('/api/drinks?date=2031-04-01')
    expect(day.body.entries).toHaveLength(2)
    const week = await request(app).get('/api/drinks/week?date=2031-04-01')
    expect(week.body.total_drinks).toBe(2)
    expect(week.body.total_units).toBe(4.54)
  })

  it('defaults to one, and rejects a quantity that is not 1 to 20', async () => {
    expect((await request(app).post('/api/drinks').send(pint)).body.quantity).toBe(1)
    for (const quantity of [0, 21, 1.5, 'lots']) {
      expect((await request(app).post('/api/drinks').send({ ...pint, quantity })).status).toBe(400)
    }
    expect((await request(app).get('/api/drinks?date=2031-04-01')).body.entries).toHaveLength(1)
  })
})

describe('saved drinks', () => {
  it('remembers a logged drink, updates its values and orders by most recent use', async () => {
    await request(app).post('/api/drinks').send({ date: '2031-04-02', name: 'Test Cider', ml: 500, abv: 4.5, units: 2.25 })
    await request(app).post('/api/drinks').send({ date: '2031-04-02', name: 'Test Gin', ml: 25, abv: 40, units: 1 })
    const first = await request(app).get('/api/drinks/saved')
    const names = first.body.drinks.map((d: { name: string }) => d.name)
    expect(names.indexOf('Test Gin')).toBeLessThan(names.indexOf('Test Cider'))

    // Logging the same name with different values replaces the saved ones
    getDb().prepare("UPDATE saved_drinks SET last_used = datetime('now', '-1 day') WHERE name = 'Test Gin'").run()
    await request(app).post('/api/drinks').send({ date: '2031-04-02', name: 'test gin', ml: 35, abv: 37.5, units: 1.3 })
    const again = (await request(app).get('/api/drinks/saved')).body.drinks
    expect(again.filter((d: { name: string }) => d.name.toLowerCase() === 'test gin')).toHaveLength(1)
    expect(again.find((d: { name: string }) => d.name === 'Test Gin')).toMatchObject({ ml: 35, abv: 37.5 })
  })

  it('does not remember a drink with no size or strength', async () => {
    await request(app).post('/api/drinks').send({ date: '2031-04-03', name: 'Test Mystery', ml: 0, abv: 0, units: 2 })
    const saved = (await request(app).get('/api/drinks/saved')).body.drinks
    expect(saved.some((d: { name: string }) => d.name === 'Test Mystery')).toBe(false)
  })

  it('forgets a saved drink without touching logged drinks', async () => {
    await request(app).post('/api/drinks').send({ date: '2031-04-04', name: 'Test Stout', ml: 440, abv: 4.2, units: 1.85 })
    const saved = (await request(app).get('/api/drinks/saved')).body.drinks.find((d: { name: string }) => d.name === 'Test Stout')
    expect((await request(app).delete(`/api/drinks/saved/${saved.id}`)).status).toBe(200)
    expect((await request(app).delete(`/api/drinks/saved/${saved.id}`)).status).toBe(404)
    expect((await request(app).get('/api/drinks?date=2031-04-04')).body.entries).toHaveLength(1)
  })
})

describe('calories in drinks', () => {
  const pint = { date: '2031-05-01', name: 'Test Pint', ml: 568, abv: 4, units: 2.27 }

  it('stores calories on each drink and totals them for the day', async () => {
    const res = await request(app).post('/api/drinks').send({ ...pint, kcal: 180, quantity: 2 })
    expect(res.status).toBe(201)
    expect(res.body.kcal).toBe(180)
    const day = await request(app).get('/api/drinks?date=2031-05-01')
    expect(day.body.entries.map((e: { kcal: number }) => e.kcal)).toEqual([180, 180])
    expect(day.body.kcal_total).toBe(360)
  })

  it('counts a drink with no calories recorded as 0, and rejects impossible values', async () => {
    await request(app).post('/api/drinks').send(pint)
    await request(app).post('/api/drinks').send({ ...pint, kcal: 100 })
    const day = await request(app).get('/api/drinks?date=2031-05-01')
    expect(day.body.entries[0].kcal).toBeNull()
    expect(day.body.kcal_total).toBe(100)
    for (const kcal of [-5, 99999, 'lots']) {
      expect((await request(app).post('/api/drinks').send({ ...pint, kcal })).status).toBe(400)
    }
  })

  it('remembers calories with a saved drink and keeps them when a later log has none', async () => {
    await request(app).post('/api/drinks').send({ ...pint, kcal: 175 })
    const saved = () => request(app).get('/api/drinks/saved').then((r) => r.body.drinks.find((d: { name: string }) => d.name === 'Test Pint'))
    expect((await saved()).kcal).toBe(175)
    await request(app).post('/api/drinks').send(pint)
    expect((await saved()).kcal).toBe(175)
    await request(app).post('/api/drinks').send({ ...pint, kcal: 190 })
    expect((await saved()).kcal).toBe(190)
  })
})

