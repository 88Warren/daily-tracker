import api from './client'
import type { FoodEntry, IngredientSuggestion, Meal, MealInput, MealKind, MealSummary } from '../types'

export async function getMeals(kind: MealKind): Promise<MealSummary[]> {
  const res = await api.get<{ meals: MealSummary[] }>('/meals', { params: { kind } })
  return res.data.meals
}

export async function getMeal(id: number): Promise<Meal> {
  const res = await api.get<Meal>(`/meals/${id}`)
  return res.data
}

export async function createMeal(payload: MealInput): Promise<Meal> {
  const res = await api.post<Meal>('/meals', payload)
  return res.data
}

export async function updateMeal(id: number, payload: MealInput): Promise<Meal> {
  const res = await api.put<Meal>(`/meals/${id}`, payload)
  return res.data
}

export async function deleteMeal(id: number): Promise<void> {
  await api.delete(`/meals/${id}`)
}

export async function getIngredientSuggestions(): Promise<IngredientSuggestion[]> {
  const res = await api.get<{ ingredients: IngredientSuggestion[] }>('/meals/ingredients')
  return res.data.ingredients
}

/** Adds the portions to the day's food log as one line. */
export async function logMeal(id: number, date: string, portions: number): Promise<FoodEntry> {
  const res = await api.post<FoodEntry>(`/meals/${id}/log`, { date, portions })
  return res.data
}
