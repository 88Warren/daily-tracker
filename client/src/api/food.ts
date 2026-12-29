import api from './client'
import type { FoodEntry, FoodResponse, FoodLibraryResponse } from '../types'

export async function getFood(date: string): Promise<FoodResponse> {
  const res = await api.get<FoodResponse>('/food', { params: { date } })
  return res.data
}

export async function getFoodLibrary(): Promise<FoodLibraryResponse> {
  const res = await api.get<FoodLibraryResponse>('/food/library')
  return res.data
}

export async function setFoodDayConfirmed(date: string, confirmed: boolean): Promise<void> {
  if (confirmed) await api.post(`/food/days/${date}/confirm`)
  else await api.delete(`/food/days/${date}/confirm`)
}

export async function addFood(payload: {
  date?: string
  name: string
  kcal: number
  protein_g: number
  grams_qty?: number
  fat_g?: number | null
  carbs_g?: number | null
}): Promise<FoodEntry> {
  const res = await api.post<FoodEntry>('/food', payload)
  return res.data
}

export async function updateFood(id: number, payload: {
  name?: string
  kcal?: number
  protein_g?: number
  grams_qty?: number
  /** null clears them */
  fat_g?: number | null
  carbs_g?: number | null
}): Promise<FoodEntry> {
  const res = await api.patch<FoodEntry>(`/food/${id}`, payload)
  return res.data
}

export async function deleteFood(id: number): Promise<void> {
  await api.delete(`/food/${id}`)
}
