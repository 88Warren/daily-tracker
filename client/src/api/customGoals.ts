import api from './client'
import type { CustomGoalsResponse, CustomGoalInput } from '../types'

export async function getCustomGoals(date?: string): Promise<CustomGoalsResponse> {
  const res = await api.get<CustomGoalsResponse>('/custom-goals', { params: date ? { date } : {} })
  return res.data
}

export async function createCustomGoal(payload: CustomGoalInput & { period: string; label: string; target: number }): Promise<void> {
  await api.post('/custom-goals', payload)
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
