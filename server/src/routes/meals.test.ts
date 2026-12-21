import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

afterEach(() => {
  const db = getDb()
  db.prepare("DELETE FROM meals WHERE name LIKE 'Test %'").run()
  db.prepare("DELETE FROM ingredient_library WHERE name LIKE 'Test %'").run()
  db.prepare("DELETE FROM food_library WHERE name LIKE 'Test %'").run()
  db.prepare("DELETE FROM food_entries WHERE date LIKE '2034-%'").run()
  db.prepare("DELETE FROM food_days WHERE date LIKE '2034-%'").run()
})

const mac = {
  kind: 'meal',
  name: 'Test Mac and cheese',
  servings: 4,
  method: 'Boil the pasta.',
  source_url: 'https://example.com/mac',
  ingredients: [
    { name: 'Test Pasta', amount: 400, unit: 'g', kcal: 350, protein: 12 },
    { name: 'Test Cheese', amount: 200, unit: 'g', kcal: 400, protein: 25 },
  ],
}

describe('meals and recipes', () => {
  it('creates a meal and works out calories and protein per serving', async () => {
    const res = await request(app).post('/api/meals').send(mac)
    expect(res.status).toBe(201)
    // 400g pasta = 1400 kcal / 48 g, 200g cheese = 800 kcal / 50 g: 2200 kcal / 98 g over 4 servings
    expect(res.body).toMatchObject({ kcal_total: 2200, protein_total: 98, kcal_per_serving: 550, protein_per_serving: 24.5, servings: 4 })
    expect(res.body.ingredients.map((i: { name: string }) => i.name)).toEqual(['Test Pasta', 'Test Cheese'])
  })

  it('lists by kind and returns one meal with its method and link', async () => {
    const meal = await request(app).post('/api/meals').send(mac)
    await request(app).post('/api/meals').send({ ...mac, kind: 'recipe', name: 'Test Recipe' })
    const meals = await request(app).get('/api/meals?kind=meal')
    const names = meals.body.meals.map((m: { name: string }) => m.name)
    expect(names).toContain('Test Mac and cheese')
    expect(names).not.toContain('Test Recipe')
    expect(meals.body.meals.find((m: { name: string }) => m.name === 'Test Mac and cheese')).toMatchObject({ ingredient_count: 2, kcal_per_serving: 550 })

    const one = await request(app).get(`/api/meals/${meal.body.id}`)
    expect(one.body.method).toBe('Boil the pasta.')
    expect(one.body.source_url).toBe('https://example.com/mac')
  })

  it('edits a meal, replacing its ingredients', async () => {
    const meal = await request(app).post('/api/meals').send(mac)
    const edited = await request(app).put(`/api/meals/${meal.body.id}`).send({
      ...mac, servings: 2, ingredients: [{ name: 'Test Pasta', amount: 200, unit: 'g', kcal: 350, protein: 12 }],
    })
    expect(edited.status).toBe(200)
    expect(edited.body).toMatchObject({ servings: 2, kcal_per_serving: 350 })
    expect(edited.body.ingredients).toHaveLength(1)
    expect((await request(app).put('/api/meals/999999').send(mac)).status).toBe(404)
  })

  it('logs portions to a day as one line, and later edits do not change that line', async () => {
    const meal = await request(app).post('/api/meals').send(mac)
    const one = await request(app).post(`/api/meals/${meal.body.id}/log`).send({ date: '2034-01-01' })
    expect(one.status).toBe(201)
    expect(one.body).toMatchObject({ name: 'Test Mac and cheese', kcal: 550, protein_g: 24.5, date: '2034-01-01' })
    const half = await request(app).post(`/api/meals/${meal.body.id}/log`).send({ date: '2034-01-01', portions: 1.5 })
    expect(half.body).toMatchObject({ name: 'Test Mac and cheese ×1.5', kcal: 825, protein_g: 36.8 })

    // Change the recipe afterwards: the day stays as it was
    await request(app).put(`/api/meals/${meal.body.id}`).send({ ...mac, servings: 8 })
    const day = await request(app).get('/api/food?date=2034-01-01')
    expect(day.body.entries.map((e: { kcal: number }) => e.kcal)).toEqual([550, 825])
  })

  it('does not add to a saved day', async () => {
    const meal = await request(app).post('/api/meals').send(mac)
    getDb().prepare("INSERT INTO food_days (date) VALUES ('2034-02-02')").run()
    const res = await request(app).post(`/api/meals/${meal.body.id}/log`).send({ date: '2034-02-02' })
    expect(res.status).toBe(409)
  })

  it('deleting a meal keeps what was already logged', async () => {
    const meal = await request(app).post('/api/meals').send(mac)
    await request(app).post(`/api/meals/${meal.body.id}/log`).send({ date: '2034-03-03' })
    expect((await request(app).delete(`/api/meals/${meal.body.id}`)).status).toBe(200)
    expect((await request(app).get(`/api/meals/${meal.body.id}`)).status).toBe(404)
    expect((await request(app).get('/api/food?date=2034-03-03')).body.entries).toHaveLength(1)
    const left = getDb().prepare('SELECT COUNT(*) AS n FROM meal_ingredients WHERE meal_id = ?').get(meal.body.id) as { n: number }
    expect(left.n).toBe(0)
  })

  it('rejects bad input', async () => {
    expect((await request(app).post('/api/meals').send({ ...mac, name: ' ' })).status).toBe(400)
    expect((await request(app).post('/api/meals').send({ ...mac, servings: 0 })).status).toBe(400)
    expect((await request(app).post('/api/meals').send({ ...mac, ingredients: [{ name: 'Test X', amount: 0 }] })).status).toBe(400)
    expect((await request(app).post('/api/meals').send({ ...mac, ingredients: 'no' })).status).toBe(400)
    const meal = await request(app).post('/api/meals').send(mac)
    expect((await request(app).post(`/api/meals/${meal.body.id}/log`).send({ portions: 0 })).status).toBe(400)
  })

  it('only keeps web links', async () => {
    const bad = await request(app).post('/api/meals').send({ ...mac, source_url: 'javascript:alert(1)' })
    expect(bad.body.source_url).toBeNull()
    const good = await request(app).post('/api/meals').send({ ...mac, source_url: 'http://example.com/a' })
    expect(good.body.source_url).toBe('http://example.com/a')
  })

  it('remembers ingredients, and offers logged foods that have a gram amount', async () => {
    await request(app).post('/api/meals').send(mac)
    getDb().prepare("INSERT INTO food_library (name, grams_qty, kcal, protein_g) VALUES ('Test Rice', 50, 180, 4)").run()
    getDb().prepare("INSERT INTO food_library (name, grams_qty, kcal, protein_g) VALUES ('Test Loose', NULL, 100, 1)").run()
    const res = await request(app).get('/api/meals/ingredients')
    const byName = Object.fromEntries(res.body.ingredients.map((i: { name: string }) => [i.name, i]))
    expect(byName['Test Cheese']).toMatchObject({ kcal: 400, protein: 25 })
    expect(byName['Test Rice']).toMatchObject({ kcal: 360, protein: 8, unit: 'g' })
    expect(byName['Test Loose']).toBeUndefined()
  })

  it('works out ingredients counted in ml and in items, such as 1 egg', async () => {
    const res = await request(app).post('/api/meals').send({
      kind: 'meal', name: 'Test Pancakes', servings: 2,
      ingredients: [
        { name: 'Test Flour', amount: 100, unit: 'g', kcal: 364, protein: 10 },
        { name: 'Test Milk', amount: 250, unit: 'ml', kcal: 46, protein: 3.4 },
        { name: 'Test Egg', amount: 2, unit: 'each', kcal: 72, protein: 6.3 },
      ],
    })
    expect(res.status).toBe(201)
    // 364 + 115 + 144 = 623 kcal; 10 + 8.5 + 12.6 = 31.1 g protein
    expect(res.body).toMatchObject({ kcal_total: 623, protein_total: 31.1, kcal_per_serving: 312 })
    expect(res.body.ingredients.map((i: { unit: string }) => i.unit)).toEqual(['g', 'ml', 'each'])
  })

  it('remembers the unit of an ingredient for next time', async () => {
    await request(app).post('/api/meals').send({
      kind: 'meal', name: 'Test Omelette', servings: 1,
      ingredients: [{ name: 'Test Egg', amount: 3, unit: 'each', kcal: 72, protein: 6.3 }],
    })
    const res = await request(app).get('/api/meals/ingredients')
    const egg = res.body.ingredients.find((i: { name: string }) => i.name === 'Test Egg')
    expect(egg).toMatchObject({ unit: 'each', kcal: 72, protein: 6.3 })
  })

  it('treats an unknown unit as grams', async () => {
    const res = await request(app).post('/api/meals').send({
      kind: 'meal', name: 'Test Odd', servings: 1,
      ingredients: [{ name: 'Test Thing', amount: 100, unit: 'cups', kcal: 100, protein: 1 }],
    })
    expect(res.body.ingredients[0].unit).toBe('g')
  })
})
