import api from './client'
import type { DrinkEntry, DrinksResponse, DrinkWeekResponse, DrinkMonthResponse } from '../types'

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

export async function getDrinkWeek(date: string): Promise<DrinkWeekResponse> {
  const res = await api.get<DrinkWeekResponse>('/drinks/week', { params: { date } })
  return res.data
}

export async function getDrinkMonth(month: string): Promise<DrinkMonthResponse> {
  const res = await api.get<DrinkMonthResponse>('/drinks/month', { params: { month } })
  return res.data
}
