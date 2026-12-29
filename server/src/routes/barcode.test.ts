import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

const CODE = '5000000000017'

afterEach(() => {
  jest.restoreAllMocks()
  getDb().prepare("DELETE FROM scanned_products WHERE barcode LIKE '500000000%'").run()
})

function mockOff(response: { status?: number; json?: unknown } | Error) {
  return jest.spyOn(global, 'fetch').mockImplementation(async () => {
    if (response instanceof Error) throw response
    return {
      ok: (response.status ?? 200) < 400,
      status: response.status ?? 200,
      json: async () => response.json,
    } as Response
  })
}

describe('GET /api/barcode/:code', () => {
  it('looks a product up in Open Food Facts and returns values per 100 g', async () => {
    const fetchMock = mockOff({
      json: {
        status: 1,
        product: {
          product_name: 'Plain Flour',
          brands: 'Test Mill,Other',
          serving_quantity: '30',
          nutriments: { 'energy-kcal_100g': 364, proteins_100g: 10.2, fat_100g: 1.4, carbohydrates_100g: '76' },
        },
      },
    })
    const res = await request(app).get(`/api/barcode/${CODE}`)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      found: true, source: 'openfoodfacts', barcode: CODE, name: 'Plain Flour', brand: 'Test Mill',
      kcal_per_100g: 364, protein_per_100g: 10.2, fat_per_100g: 1.4, carbs_per_100g: 76, serving_g: 30,
    })
    expect(String(fetchMock.mock.calls[0][0])).toContain(`/product/${CODE}.json`)
  })

  it('converts kilojoules when there is no kcal value', async () => {
    mockOff({ json: { status: 1, product: { product_name: 'Oil', nutriments: { energy_100g: 3700, proteins_100g: 0 } } } })
    const res = await request(app).get(`/api/barcode/${CODE}`)
    expect(res.body.kcal_per_100g).toBe(884.3)
  })

  it('reports a product with no nutrition data as found, with empty values', async () => {
    mockOff({ json: { status: 1, product: { product_name: 'Mystery', nutriments: {} } } })
    const res = await request(app).get(`/api/barcode/${CODE}`)
    expect(res.body).toMatchObject({ found: true, name: 'Mystery', kcal_per_100g: null, protein_per_100g: null })
  })

  it('says not found when the database has never heard of the barcode', async () => {
    mockOff({ status: 404, json: { status: 0 } })
    expect((await request(app).get(`/api/barcode/${CODE}`)).body).toEqual({ found: false, barcode: CODE })
    mockOff({ json: { status: 0 } })
    expect((await request(app).get(`/api/barcode/${CODE}`)).body.found).toBe(false)
  })

  it('returns 502 when the product database cannot be reached', async () => {
    mockOff(new Error('network down'))
    jest.spyOn(console, 'error').mockImplementation(() => {})
    const res = await request(app).get(`/api/barcode/${CODE}`)
    expect(res.status).toBe(502)
  })

  it('rejects anything that is not a barcode, without calling out', async () => {
    const fetchMock = mockOff({ json: {} })
    expect((await request(app).get('/api/barcode/abc')).status).toBe(400)
    expect((await request(app).get('/api/barcode/123')).status).toBe(400)
    expect((await request(app).get('/api/barcode/5000000000017..%2f..')).status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('saving products', () => {
  it('a saved product is found without asking Open Food Facts, and your values win', async () => {
    const save = await request(app).post('/api/barcode').send({
      barcode: CODE, name: 'My Flour', kcal_per_100g: 350, protein_per_100g: 11, fat_per_100g: 1.5, carbs_per_100g: 75, serving_g: 40,
    })
    expect(save.status).toBe(201)
    const fetchMock = mockOff({ json: {} })
    const res = await request(app).get(`/api/barcode/${CODE}`)
    expect(res.body).toMatchObject({ found: true, source: 'saved', name: 'My Flour', kcal_per_100g: 350, fat_per_100g: 1.5, carbs_per_100g: 75, serving_g: 40 })
    expect(fetchMock).not.toHaveBeenCalled()

    await request(app).post('/api/barcode').send({ barcode: CODE, name: 'My Flour', kcal_per_100g: 360, protein_per_100g: 11 })
    // Saving again without fat and carbs (or with nonsense) leaves them unknown
    expect((await request(app).get(`/api/barcode/${CODE}`)).body).toMatchObject({ kcal_per_100g: 360, serving_g: null, fat_per_100g: null, carbs_per_100g: null })
  })

  it('rejects incomplete or impossible products', async () => {
    const bad = [
      { barcode: 'x', name: 'A', kcal_per_100g: 1, protein_per_100g: 1 },
      { barcode: CODE, name: ' ', kcal_per_100g: 1, protein_per_100g: 1 },
      { barcode: CODE, name: 'A', kcal_per_100g: 5000, protein_per_100g: 1 },
      { barcode: CODE, name: 'A', kcal_per_100g: 1 },
    ]
    for (const body of bad) expect((await request(app).post('/api/barcode').send(body)).status).toBe(400)
  })
})
