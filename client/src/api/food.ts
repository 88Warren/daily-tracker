import api from './client'
import type { FoodEntry, FoodResponse, FoodAllResponse } from '../types'

export async function getFood(date: string): Promise<FoodResponse> {
  const res = await api.get<FoodResponse>('/food', { params: { date } })
  return res.data
}

export async function getAllFood(): Promise<FoodAllResponse> {
  const res = await api.get<FoodAllResponse>('/food/all')
  return res.data
}

export async function addFood(payload: {
  date?: string
  name: string
  kcal: number
  protein_g: number
  grams_qty?: number
}): Promise<FoodEntry> {
  const res = await api.post<FoodEntry>('/food', payload)
  return res.data
}

export async function updateFood(id: number, payload: {
  name?: string
  kcal?: number
  protein_g?: number
  grams_qty?: number
}): Promise<FoodEntry> {
  const res = await api.patch<FoodEntry>(`/food/${id}`, payload)
  return res.data
}

export async function deleteFood(id: number): Promise<void> {
  await api.delete(`/food/${id}`)
}
