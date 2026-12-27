import api from './client'
import type { CustomGoalsResponse, CustomGoalInput } from '../types'

export async function getCustomGoals(date?: string): Promise<CustomGoalsResponse> {
  const res = await api.get<CustomGoalsResponse>('/custom-goals', { params: date ? { date } : {} })
  return res.data
}

export async function createCustomGoal(payload: CustomGoalInput & { period: string; label: string; target: number }): Promise<{ id: number }> {
  const res = await api.post<{ id: number }>('/custom-goals', payload)
  return res.data
}

export async function updateCustomGoal(id: number, payload: CustomGoalInput): Promise<void> {
  await api.put(`/custom-goals/${id}`, payload)
}

export async function deleteCustomGoal(id: number): Promise<void> {
  await api.delete(`/custom-goals/${id}`)
}

export async function logCustomGoal(
  id: number,
  payload: { date?: string; delta?: number; value?: number },
): Promise<void> {
  await api.post(`/custom-goals/${id}/log`, payload)
}

export interface CustomGoalHistory {
  id: number
  period: 'day' | 'week' | 'month'
  label: string
  unit: string
  input_type: 'counter' | 'toggle' | 'value' | 'mood'
  direction: 'above' | 'below'
  target: number
  total: number
  days_logged: number
  points: Array<{ date: string; value: number }>
}
export async function getCustomGoalHistory(start: string, end: string): Promise<CustomGoalHistory[]> {
  const res = await api.get<{ goals: CustomGoalHistory[] }>('/custom-goals/history', { params: { start, end } })
  return res.data.goals
}

/** Start a quit goal again: today, or the date given. The longest run is kept. */
export async function resetQuitGoal(id: number, date?: string): Promise<void> {
  await api.post(`/custom-goals/${id}/reset`, date ? { date } : {})
}
