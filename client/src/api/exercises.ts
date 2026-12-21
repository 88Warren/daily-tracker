import api from './client'
import type { CustomExercise, ExerciseUnit, UsedExercise } from '../types'

export async function getCustomExercises(): Promise<CustomExercise[]> {
  return (await getExerciseLists()).exercises
}

/** Custom exercises, plus built-in names that were renamed away and should no longer be listed. */
export async function getExerciseLists(): Promise<{ exercises: CustomExercise[]; hidden: string[] }> {
  const res = await api.get<{ exercises: CustomExercise[]; hidden?: string[] }>('/exercises')
  return { exercises: res.data.exercises, hidden: res.data.hidden ?? [] }
}

export async function getUsedExercises(): Promise<UsedExercise[]> {
  const res = await api.get<{ exercises: UsedExercise[] }>('/exercises/used')
  return res.data.exercises
}

export async function createCustomExercise(payload: {
  name: string
  sets?: number
  reps?: number
  kg?: number | null
  unit?: ExerciseUnit
}): Promise<CustomExercise> {
  const res = await api.post<CustomExercise>('/exercises', payload)
  return res.data
}

/** Edit any exercise. A new name is applied to logged sets and programmes too. */
export async function editExercise(payload: {
  name: string
  new_name?: string
  sets?: number
  reps?: number
  kg?: number | null
  unit?: ExerciseUnit
  builtin?: boolean
}): Promise<CustomExercise> {
  const res = await api.put<CustomExercise>('/exercises/edit', payload)
  return res.data
}

export async function deleteCustomExercise(id: number): Promise<void> {
  await api.delete(`/exercises/${id}`)
}
