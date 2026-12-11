import api from './client'
import type { WorkoutSet, WorkoutsResponse, WorkoutsRangeResponse } from '../types'

export async function getWorkouts(date: string): Promise<WorkoutsResponse> {
  const res = await api.get<WorkoutsResponse>('/workouts', { params: { date } })
  return res.data
}

export async function getWorkoutHistory(exercise: string, limit = 10): Promise<WorkoutsResponse> {
  const res = await api.get<WorkoutsResponse>('/workouts/history', { params: { exercise, limit } })
  return res.data
}

export async function getWorkoutsRange(start: string, end: string): Promise<WorkoutsRangeResponse> {
  const res = await api.get<WorkoutsRangeResponse>('/workouts/range', { params: { start, end } })
  return res.data
}

export async function addWorkoutSet(payload: {
  date?: string
  exercise: string
  kg?: number
  reps: number
}): Promise<WorkoutSet> {
  const res = await api.post<WorkoutSet>('/workouts', payload)
  return res.data
}

export async function deleteWorkoutSet(id: number): Promise<void> {
  await api.delete(`/workouts/${id}`)
}
