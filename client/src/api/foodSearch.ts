import api from './client'

export interface FoodSearchResult {
  /** saved: a product you scanned or picked before, with your values. */
  source: 'saved' | 'openfoodfacts'
  barcode: string | null
  name: string
  brand: string | null
  kcal_per_100g: number
  protein_per_100g: number
  /** Null when the product does not say */
  fat_per_100g: number | null
  carbs_per_100g: number | null
  serving_g: number | null
  /** e.g. "Per average slice (50g)" */
  serving_label: string | null
}

export interface FoodSearchResponse {
  query: string
  /** busy: too many searches this minute; unavailable: Open Food Facts did not answer. Saved products still come back. */
  online: 'ok' | 'busy' | 'unavailable'
  results: FoodSearchResult[]
}

export async function searchFoods(q: string): Promise<FoodSearchResponse> {
  const res = await api.get<FoodSearchResponse>('/food-search', { params: { q } })
  return res.data
}
