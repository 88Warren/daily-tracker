import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

/**
 * GET /api/food-search?q=banana — find a food by name, for when there is no barcode to scan.
 *
 * Products you have saved before (from a scan or an earlier search) come first, then Open Food Facts.
 * Open Food Facts' full-text search is search-a-licious (search.openfoodfacts.org); its older search.pl
 * is heavily rate limited and often down. UK products are asked for first, and the whole world only if
 * that finds too few. Open Food Facts allows about 10 searches a minute from one address, so results are
 * cached for 10 minutes and the server makes at most 8 online searches a minute.
 */
const router = Router()

const SEARCH_URL = 'https://search.openfoodfacts.org/search'
const TIMEOUT_MS = 8000
const PAGE_SIZE = 20
const MAX_RESULTS = 12
/** Fewer usable UK results than this, and the whole world is searched too. */
const ENOUGH = 4
const CACHE_MS = 10 * 60 * 1000
const CACHE_MAX = 200
const ONLINE_PER_MINUTE = 8

export interface SearchResult {
  source: 'saved' | 'openfoodfacts'
  barcode: string | null
  name: string
  brand: string | null
  kcal_per_100g: number
  protein_per_100g: number
  /** Fat and carbohydrate per 100 g. Null when the product does not say (the result is still shown). */
  fat_per_100g: number | null
  carbs_per_100g: number | null
  /** One serving in grams, when the product says so. */
  serving_g: number | null
  /** How the product describes a serving, e.g. "Per average slice (50g)". */
  serving_label: string | null
}

type Online = 'ok' | 'unavailable' | 'busy'

const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp
function num(v: unknown): number | null {
  if (v === '' || v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** Plain words only: search-a-licious reads Lucene syntax, so quotes, colons and brackets are dropped. */
export function cleanQuery(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.normalize('NFKC').replace(/[^\p{L}\p{N}\s'&-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
}

/** Brands arrive as a list, sometimes as tags ("xx:warburtons"). The first one, as a name. */
function brandOf(v: unknown): string | null {
  const first = Array.isArray(v) ? v[0] : typeof v === 'string' ? v.split(',')[0] : null
  if (typeof first !== 'string') return null
  // "xx:sainsbury-s" is Sainsbury's: a tag's trailing "-s" was an apostrophe s
  const b = first.replace(/^[a-z]{2}:/, '').replace(/-s\b/g, "'s").replace(/-/g, ' ').trim()
  if (!b) return null
  // Tags are lower case: give them capitals back ("sainsbury s" stays readable)
  return (b === b.toLowerCase() ? b.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()) : b).slice(0, 60)
}

/** One Open Food Facts hit as a result, or null if it has no name or no calories and protein (it could not be used). */
export function fromHit(h: Record<string, unknown>): SearchResult | null {
  const name = typeof h.product_name === 'string' ? h.product_name.trim().replace(/\s+/g, ' ') : ''
  const n = (h.nutriments ?? {}) as Record<string, unknown>
  let kcal = num(n['energy-kcal_100g'])
  if (kcal === null) {
    const kj = num(n['energy_100g'])
    if (kj !== null) kcal = kj / 4.184
  }
  const protein = num(n['proteins_100g'])
  const per100 = (v: unknown) => { const x = num(v); return x !== null && x >= 0 && x <= 100 ? round(x, 1) : null }
  if (!name || kcal === null || protein === null || kcal < 0 || kcal > 1000 || protein < 0 || protein > 100) return null
  const serving = num(h.serving_quantity)
  const label = typeof h.serving_size === 'string' && h.serving_size.trim() ? h.serving_size.trim().slice(0, 60) : null
  const code = typeof h.code === 'string' && /^\d{8,14}$/.test(h.code) ? h.code : null
  return {
    source: 'openfoodfacts',
    barcode: code,
    name: name.slice(0, 80),
    brand: brandOf(h.brands),
    kcal_per_100g: round(kcal, 1),
    protein_per_100g: round(protein, 1),
    fat_per_100g: per100(n['fat_100g']),
    carbs_per_100g: per100(n['carbohydrates_100g']),
    serving_g: serving !== null && serving > 0 && serving <= 5000 ? round(serving, 1) : null,
    serving_label: label,
  }
}

// ── Cache and limit ───────────────────────────────────────────────────────────

const cache = new Map<string, { at: number; results: SearchResult[] }>()
let recent: number[] = []

/** For tests: forget cached searches and the request count. */
export function resetFoodSearch(): void {
  cache.clear()
  recent = []
}

function allowOnline(): boolean {
  const now = Date.now()
  recent = recent.filter((t) => now - t < 60_000)
  if (recent.length >= ONLINE_PER_MINUTE) return false
  recent.push(now)
  return true
}

async function searchOnline(q: string, ukOnly: boolean): Promise<SearchResult[]> {
  const params = new URLSearchParams({
    q: ukOnly ? `${q} countries:"en:united-kingdom"` : q,
    page_size: String(PAGE_SIZE),
    langs: 'en',
    fields: 'code,product_name,brands,nutriments,serving_quantity,serving_size',
  })
  const r = await fetch(`${SEARCH_URL}?${params}`, {
    headers: { 'User-Agent': 'Tracker/1.0 (personal health tracker)' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!r.ok) throw new Error(`Open Food Facts search returned ${r.status}`)
  const body = (await r.json()) as { hits?: unknown }
  if (!Array.isArray(body.hits)) throw new Error('Open Food Facts search sent no hits')
  return body.hits
    .map((h) => (h && typeof h === 'object' ? fromHit(h as Record<string, unknown>) : null))
    .filter((x): x is SearchResult => x !== null)
}

/** The same product can be listed more than once: keep the first of each barcode, or of each name and brand. */
function dedupe(list: SearchResult[]): SearchResult[] {
  const seen = new Set<string>()
  return list.filter((r) => {
    const key = r.barcode ?? `${r.name.toLowerCase()}|${(r.brand ?? '').toLowerCase()}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

router.get('/', async (req: Request, res: Response) => {
  const q = cleanQuery(req.query.q)
  if (q.length < 2) {
    res.status(400).json({ error: 'Type at least 2 letters to search' })
    return
  }

  // Products you have saved, by any word of the search
  const words = q.toLowerCase().split(' ').filter((w) => w.length > 1).slice(0, 5)
  const where = words.map(() => '(LOWER(name) LIKE ? OR LOWER(COALESCE(brand, \'\')) LIKE ?)').join(' AND ')
  const savedRows = getDb()
    .prepare(`SELECT barcode, name, brand, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g, serving_g FROM scanned_products WHERE ${where} ORDER BY updated_at DESC LIMIT 5`)
    .all(...words.flatMap((w) => [`%${w}%`, `%${w}%`])) as Array<Omit<SearchResult, 'source' | 'serving_label'>>
  const saved: SearchResult[] = savedRows.map((r) => ({ ...r, source: 'saved', serving_label: null }))

  let online: Online = 'ok'
  let found: SearchResult[] = []
  const key = q.toLowerCase()
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_MS) {
    found = hit.results
  } else if (!allowOnline()) {
    online = 'busy'
  } else {
    try {
      found = await searchOnline(q, true)
      if (found.length < ENOUGH && allowOnline()) found = dedupe([...found, ...(await searchOnline(q, false))])
      found = found.slice(0, MAX_RESULTS)
      if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string)
      cache.set(key, { at: Date.now(), results: found })
    } catch (e) {
      console.error('Food search failed:', e instanceof Error ? e.message : e)
      online = 'unavailable'
    }
  }

  // A saved product wins over the same one online, because it has your values
  const savedCodes = new Set(saved.map((s) => s.barcode))
  const results = [...saved, ...found.filter((r) => !r.barcode || !savedCodes.has(r.barcode))]
  res.json({ query: q, online, results })
})

export default router
