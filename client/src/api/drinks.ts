import api from './client'
import type { DrinkEntry, DrinksResponse, DrinkWeekResponse, DrinkMonthResponse, SavedDrink } from '../types'

export async function getDrinks(date: string): Promise<DrinksResponse> {
  const res = await api.get<DrinksResponse>('/drinks', { params: { date } })
  return res.data
}

export async function addDrink(payload: {
  date?: string
  name: string
  ml: number
  abv: number
  /** Units in one drink. */
  units: number
  /** Calories in one drink. */
  kcal?: number
  /** How many of this drink to add (default 1). Each is a separate drink. */
  quantity?: number
}): Promise<DrinkEntry> {
  const res = await api.post<DrinkEntry>('/drinks', payload)
  return res.data
}

export async function deleteDrink(id: number): Promise<void> {
  await api.delete(`/drinks/${id}`)
}

export async function getDrinkWeek(date: string): Promise<DrinkWeekResponse> {
  const res = await api.get<DrinkWeekResponse>('/drinks/week', { params: { date } })
  return res.data
}

export async function getDrinkMonth(month: string): Promise<DrinkMonthResponse> {
  const res = await api.get<DrinkMonthResponse>('/drinks/month', { params: { month } })
  return res.data
}

export async function getSavedDrinks(): Promise<SavedDrink[]> {
  const res = await api.get<{ drinks: SavedDrink[] }>('/drinks/saved')
  return res.data.drinks
}

export async function deleteSavedDrink(id: number): Promise<void> {
  await api.delete(`/drinks/saved/${id}`)
}
