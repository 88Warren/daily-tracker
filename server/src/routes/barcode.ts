import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

const router = Router()

const OFF_URL = 'https://world.openfoodfacts.org/api/v2/product'
const OFF_TIMEOUT_MS = 8000
const BARCODE = /^\d{8,14}$/

const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp

function num(v: unknown): number | null {
  if (v === '' || v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

interface Product {
  barcode: string
  name: string
  brand: string | null
  /** Per 100 g (or 100 ml for drinks). Null when the product has no nutrition data. */
  kcal_per_100g: number | null
  protein_per_100g: number | null
  /** Fat and carbohydrate per 100 g, when the product has them. */
  fat_per_100g: number | null
  carbs_per_100g: number | null
  /** One serving in grams, when the product says so. */
  serving_g: number | null
}

interface SavedRow {
  barcode: string
  name: string
  brand: string | null
  kcal_per_100g: number
  protein_per_100g: number
  fat_per_100g: number | null
  carbs_per_100g: number | null
  serving_g: number | null
}

/** Pulls what the app uses out of an Open Food Facts product. */
function fromOpenFoodFacts(barcode: string, p: Record<string, unknown>): Product {
  const n = (p.nutriments ?? {}) as Record<string, unknown>
  let kcal = num(n['energy-kcal_100g'])
  if (kcal === null) {
    const kj = num(n['energy_100g'])
    if (kj !== null) kcal = kj / 4.184
  }
  const protein = num(n['proteins_100g'])
  const fat = num(n['fat_100g'])
  const carbs = num(n['carbohydrates_100g'])
  const name = typeof p.product_name === 'string' && p.product_name.trim()
    ? p.product_name.trim()
    : typeof p.brands === 'string' ? p.brands.split(',')[0].trim() : ''
  const brand = typeof p.brands === 'string' && p.brands.trim() ? p.brands.split(',')[0].trim() : null
  const serving = num(p.serving_quantity)
  return {
    barcode,
    name: name.slice(0, 80),
    brand: brand ? brand.slice(0, 60) : null,
    kcal_per_100g: kcal === null ? null : round(kcal, 1),
    protein_per_100g: protein === null ? null : round(protein, 1),
    fat_per_100g: fat === null || fat < 0 || fat > 100 ? null : round(fat, 1),
    carbs_per_100g: carbs === null || carbs < 0 || carbs > 100 ? null : round(carbs, 1),
    serving_g: serving !== null && serving > 0 && serving <= 5000 ? round(serving, 1) : null,
  }
}

// GET /api/barcode/:code — a product by barcode. Products you have used before come first,
// then Open Food Facts. { found: false } means neither knows it: enter it by hand and save it.
router.get('/:code', async (req: Request, res: Response) => {
  const code = String(req.params.code)
  if (!BARCODE.test(code)) {
    res.status(400).json({ error: 'A barcode is 8 to 14 digits' })
    return
  }
  const db = getDb()
  const saved = db.prepare('SELECT * FROM scanned_products WHERE barcode = ?').get(code) as SavedRow | undefined
  if (saved) {
    res.json({ found: true, source: 'saved', ...saved })
    return
  }

  let body: { status?: number; product?: Record<string, unknown> }
  try {
    const r = await fetch(`${OFF_URL}/${code}.json?fields=product_name,brands,nutriments,serving_quantity`, {
      headers: { 'User-Agent': 'Tracker/1.0 (personal health tracker)' },
      signal: AbortSignal.timeout(OFF_TIMEOUT_MS),
    })
    // 404 is how the service says it has never heard of this barcode
    if (r.status === 404) {
      res.json({ found: false, barcode: code })
      return
    }
    if (!r.ok) throw new Error(`Open Food Facts returned ${r.status}`)
    body = (await r.json()) as typeof body
  } catch (e) {
    console.error('Barcode lookup failed:', e)
    res.status(502).json({ error: 'Could not reach the product database' })
    return
  }

  if (body.status !== 1 || !body.product) {
    res.json({ found: false, barcode: code })
    return
  }
  const product = fromOpenFoodFacts(code, body.product)
  if (!product.name) {
    res.json({ found: false, barcode: code })
    return
  }
  res.json({ found: true, source: 'openfoodfacts', ...product })
})

// POST /api/barcode — remember a product so the next scan finds it, with your own values winning.
// Body: { barcode, name, kcal_per_100g, protein_per_100g, brand?, serving_g? }
router.post('/', (req: Request, res: Response) => {
  const db = getDb()
  const barcode = String(req.body?.barcode ?? '')
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ').slice(0, 80) : ''
  const kcal = num(req.body?.kcal_per_100g)
  const protein = num(req.body?.protein_per_100g)
  const serving = num(req.body?.serving_g)
  // Optional: fat and carbs per 100 g. Anything that is not a sensible amount is left out.
  const per100 = (v: unknown) => { const x = num(v); return x !== null && x >= 0 && x <= 100 ? x : null }
  const fat = per100(req.body?.fat_per_100g)
  const carbs = per100(req.body?.carbs_per_100g)
  if (!BARCODE.test(barcode) || !name || kcal === null || protein === null
    || kcal < 0 || kcal > 1000 || protein < 0 || protein > 100) {
    res.status(400).json({ error: 'barcode, name, and calories and protein per 100 g are required' })
    return
  }
  const brand = typeof req.body?.brand === 'string' && req.body.brand.trim() ? req.body.brand.trim().slice(0, 60) : null
  db.prepare(`
    INSERT INTO scanned_products (barcode, name, brand, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g, serving_g, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(barcode) DO UPDATE SET
      name = excluded.name, brand = excluded.brand, kcal_per_100g = excluded.kcal_per_100g,
      protein_per_100g = excluded.protein_per_100g, fat_per_100g = excluded.fat_per_100g, carbs_per_100g = excluded.carbs_per_100g,
      serving_g = excluded.serving_g, updated_at = excluded.updated_at
  `).run(barcode, name, brand, kcal, protein, fat, carbs, serving !== null && serving > 0 && serving <= 5000 ? serving : null)
  res.status(201).json(db.prepare('SELECT * FROM scanned_products WHERE barcode = ?').get(barcode))
})

export default router
