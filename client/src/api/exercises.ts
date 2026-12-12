import api from './client'
import type { CustomExercise } from '../types'

export async function getCustomExercises(): Promise<CustomExercise[]> {
  const res = await api.get<{ exercises: CustomExercise[] }>('/exercises')
  return res.data.exercises
}

export async function createCustomExercise(payload: {
  name: string
  sets?: number
  reps?: number
  kg?: number | null
}): Promise<CustomExercise> {
  const res = await api.post<CustomExercise>('/exercises', payload)
  return res.data
}

export async function deleteCustomExercise(id: number): Promise<void> {
  await api.delete(`/exercises/${id}`)
}
