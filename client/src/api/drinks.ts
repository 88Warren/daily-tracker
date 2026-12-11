import api from './client'
import type { DrinkEntry, DrinksResponse } from '../types'

export async function getDrinks(date: string): Promise<DrinksResponse> {
  const res = await api.get<DrinksResponse>('/drinks', { params: { date } })
  return res.data
}

export async function addDrink(payload: {
  date?: string
  name: string
  ml: number
  abv: number
  units: number
}): Promise<DrinkEntry> {
  const res = await api.post<DrinkEntry>('/drinks', payload)
  return res.data
}

export async function deleteDrink(id: number): Promise<void> {
  await api.delete(`/drinks/${id}`)
}
