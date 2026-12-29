import api from './client'
import type { FitnessGoal, FitnessGoalHistory, FitnessGoalInput } from '../types'

export async function getFitnessGoals(date?: string): Promise<FitnessGoal[]> {
  const res = await api.get<{ goals: FitnessGoal[] }>('/fitness-goals', { params: date ? { date } : {} })
  return res.data.goals
}

export async function createFitnessGoal(payload: FitnessGoalInput): Promise<void> {
  await api.post('/fitness-goals', payload)
}

export async function updateFitnessGoal(id: number, payload: Partial<FitnessGoalInput>): Promise<void> {
  await api.put(`/fitness-goals/${id}`, payload)
}

export async function deleteFitnessGoal(id: number): Promise<void> {
  await api.delete(`/fitness-goals/${id}`)
}

export async function getFitnessHistory(start: string, end: string): Promise<FitnessGoalHistory[]> {
  const res = await api.get<{ goals: FitnessGoalHistory[] }>('/fitness-goals/history', { params: { start, end } })
  return res.data.goals
}
