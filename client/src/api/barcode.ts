import api from './client'
import type { ScannedProduct } from '../types'

export type BarcodeLookup =
  | { found: true; source: 'saved' | 'openfoodfacts'; product: ScannedProduct }
  | { found: false }

/** Looks a barcode up: products you saved before first, then Open Food Facts. */
export async function lookupBarcode(code: string): Promise<BarcodeLookup> {
  const res = await api.get<{ found: boolean; source?: 'saved' | 'openfoodfacts' } & ScannedProduct>(`/barcode/${encodeURIComponent(code)}`)
  if (!res.data.found) return { found: false }
  const { found: _found, source, ...product } = res.data
  return { found: true, source: source ?? 'openfoodfacts', product }
}

/** Remembers a product so the next scan of the same barcode finds it, with your values. */
export async function saveProduct(p: {
  barcode: string
  name: string
  kcal_per_100g: number
  protein_per_100g: number
  fat_per_100g?: number | null
  carbs_per_100g?: number | null
  serving_g?: number | null
}): Promise<void> {
  await api.post('/barcode', p)
}
