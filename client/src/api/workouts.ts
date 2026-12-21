import api from './client'
import type { WorkoutSet, WorkoutsResponse, WorkoutDaysResponse } from '../types'

export async function getWorkouts(date: string): Promise<WorkoutsResponse> {
  const res = await api.get<WorkoutsResponse>('/workouts', { params: { date } })
  return res.data
}

export async function getWorkoutHistory(exercise: string, limit = 10): Promise<WorkoutsResponse> {
  const res = await api.get<WorkoutsResponse>('/workouts/history', { params: { exercise, limit } })
  return res.data
}

export interface BestSet {
  date: string
  kg: number | null
  reps: number
  /** Assisted exercise: the weight is help given, so lighter is better and BW is the goal. */
  assisted: boolean
}

/** Each exercise's best set logged before `before`. */
export async function getBestSets(before: string): Promise<Record<string, BestSet>> {
  const res = await api.get<{ best: Record<string, BestSet> }>('/workouts/best', { params: { before } })
  return res.data.best
}

export async function addWorkoutSet(payload: {
  date?: string
  exercise: string
  kg?: number
  reps: number
  superset_with?: string
  superset_kg?: number
  superset_reps?: number
  single_leg?: boolean
}): Promise<WorkoutSet> {
  const res = await api.post<WorkoutSet>('/workouts', payload)
  return res.data
}

export async function deleteWorkoutSet(id: number): Promise<void> {
  await api.delete(`/workouts/${id}`)
}

export async function getWorkoutDays(start: string, end: string): Promise<WorkoutDaysResponse> {
  const res = await api.get<WorkoutDaysResponse>('/workouts/days', { params: { start, end } })
  return res.data
}

export async function saveWorkoutNote(date: string, note: string): Promise<void> {
  await api.put(`/workouts/days/${date}/note`, { note })
}

export async function setWorkoutDayConfirmed(date: string, confirmed: boolean, note?: string): Promise<void> {
  if (confirmed) await api.post(`/workouts/days/${date}/confirm`, { note })
  else await api.delete(`/workouts/days/${date}/confirm`)
}
