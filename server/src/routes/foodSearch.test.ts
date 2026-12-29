import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'
import { cleanQuery, fromHit, resetFoodSearch } from './foodSearch'

const hit = (name: string, extra: Record<string, unknown> = {}) => ({
  code: '5010044008370', product_name: name, brands: ['xx:warburtons'],
  nutriments: { 'energy-kcal_100g': 242, proteins_100g: 9.2, fat_100g: 1.6, carbohydrates_100g: 46 }, serving_quantity: 50, serving_size: 'Per average slice (50g)', ...extra,
})
function mockSearch(handler: (url: string) => { status?: number; hits?: unknown[] } | Error) {
  return jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    const out = handler(String(input))
    if (out instanceof Error) throw out
    return { ok: (out.status ?? 200) < 400, status: out.status ?? 200, json: async () => ({ hits: out.hits }) } as Response
  })
}
const clean = () => getDb().prepare("DELETE FROM scanned_products WHERE barcode LIKE '99999%'").run()
beforeEach(() => { resetFoodSearch(); clean(); jest.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { jest.restoreAllMocks(); clean() })

describe('cleanQuery and fromHit', () => {
  it('keeps plain words only', () => {
    expect(cleanQuery('  Greek   "yogurt" (0%) brand:Fage ')).toBe('Greek yogurt 0 brand Fage')
    expect(cleanQuery("M&S Shepherd's pie")).toBe("M&S Shepherd's pie")
    expect(cleanQuery(42)).toBe('')
  })
  it('reads calories, protein, serving and brand, and drops hits it cannot use', () => {
    expect(fromHit(hit('Toastie'))).toEqual({
      source: 'openfoodfacts', barcode: '5010044008370', name: 'Toastie', brand: 'Warburtons',
      kcal_per_100g: 242, protein_per_100g: 9.2, fat_per_100g: 1.6, carbs_per_100g: 46, serving_g: 50, serving_label: 'Per average slice (50g)',
    })
    // A product without fat or carbs is still shown, with them unknown
    expect(fromHit(hit('Plain', { nutriments: { 'energy-kcal_100g': 50, proteins_100g: 3 } }))).toMatchObject({ fat_per_100g: null, carbs_per_100g: null })
    // kJ only is converted to kcal
    expect(fromHit(hit('Toastie', { nutriments: { energy_100g: 1000, proteins_100g: '5' } }))).toMatchObject({ kcal_per_100g: 239, protein_per_100g: 5 })
    expect(fromHit(hit('No data', { nutriments: {} }))).toBeNull()
    expect(fromHit(hit('', {}))).toBeNull()
    expect(fromHit(hit('Odd', { nutriments: { 'energy-kcal_100g': 5000, proteins_100g: 1 } }))).toBeNull()
    expect(fromHit(hit('Bread', { brands: ['xx:sainsbury-s'] }))?.brand).toBe("Sainsbury's")
    expect(fromHit(hit('Bread', { brands: ['xx:ashfield-farm'] }))?.brand).toBe('Ashfield Farm')
    expect(fromHit(hit('Bread', { brands: ['Marks & Spencer'] }))?.brand).toBe('Marks & Spencer')
    expect(fromHit(hit('Bad serving', { serving_quantity: '0', code: 'abc' }))).toMatchObject({ serving_g: null, barcode: null })
  })
})

describe('GET /api/food-search', () => {
  it('needs at least 2 letters', async () => {
    expect((await request(app).get('/api/food-search').query({ q: 'a' })).status).toBe(400)
    expect((await request(app).get('/api/food-search')).status).toBe(400)
  })
  it('asks for UK products first, with the words as plain text', async () => {
    const spy = mockSearch(() => ({ hits: [hit('A'), hit('B', { code: '1111111111111' }), hit('C', { code: '2222222222222' }), hit('D', { code: '3333333333333' })] }))
    const res = await request(app).get('/api/food-search').query({ q: 'toastie (white)' })
    expect(res.body.online).toBe('ok')
    expect(res.body.results.map((r: { name: string }) => r.name)).toEqual(['A', 'B', 'C', 'D'])
    expect(spy).toHaveBeenCalledTimes(1)
    const url = new URL(String(spy.mock.calls[0][0]))
    expect(url.searchParams.get('q')).toBe('toastie white countries:"en:united-kingdom"')
  })
  it('searches the whole world too when the UK has too few, without repeating a product', async () => {
    const spy = mockSearch((url) => (url.includes('united-kingdom') ? { hits: [hit('UK one')] } : { hits: [hit('UK one'), hit('World', { code: '4444444444444' })] }))
    const res = await request(app).get('/api/food-search').query({ q: 'skyr' })
    expect(spy).toHaveBeenCalledTimes(2)
    expect(res.body.results.map((r: { name: string }) => r.name)).toEqual(['UK one', 'World'])
  })
  it('puts your saved products first, and prefers them over the same product online', async () => {
    getDb().prepare("INSERT INTO scanned_products (barcode, name, brand, kcal_per_100g, protein_per_100g, serving_g) VALUES ('9999900000001', 'My toastie bread', 'Warburtons', 250, 10, 40)").run()
    mockSearch(() => ({ hits: [hit('Toastie', { code: '9999900000001' }), hit('Other', { code: '5555555555555' })] }))
    const res = await request(app).get('/api/food-search').query({ q: 'toastie' })
    expect(res.body.results[0]).toMatchObject({ source: 'saved', name: 'My toastie bread', kcal_per_100g: 250 })
    expect(res.body.results.filter((r: { barcode: string }) => r.barcode === '9999900000001')).toHaveLength(1)
  })
  it('uses the cache for the same search', async () => {
    const spy = mockSearch(() => ({ hits: [hit('A'), hit('B', { code: '1' }), hit('C', { code: '2' }), hit('D', { code: '3' })] }))
    await request(app).get('/api/food-search').query({ q: 'Banana' })
    await request(app).get('/api/food-search').query({ q: 'banana ' })
    expect(spy).toHaveBeenCalledTimes(1)
  })
  it('says when Open Food Facts is down, and still returns saved products', async () => {
    getDb().prepare("INSERT INTO scanned_products (barcode, name, kcal_per_100g, protein_per_100g) VALUES ('9999900000002', 'Oat milk', 46, 1)").run()
    mockSearch(() => new Error('offline'))
    const res = await request(app).get('/api/food-search').query({ q: 'oat milk' })
    expect(res.status).toBe(200)
    expect(res.body.online).toBe('unavailable')
    expect(res.body.results).toEqual([expect.objectContaining({ name: 'Oat milk', source: 'saved' })])
  })
  it('stops asking Open Food Facts after 8 searches a minute', async () => {
    mockSearch(() => ({ hits: [hit('A'), hit('B', { code: '1' }), hit('C', { code: '2' }), hit('D', { code: '3' })] }))
    for (let i = 0; i < 8; i++) expect((await request(app).get('/api/food-search').query({ q: `food ${i}` })).body.online).toBe('ok')
    expect((await request(app).get('/api/food-search').query({ q: 'one more' })).body.online).toBe('busy')
  })
})
