import api from './client'
import type { CustomExercise, ExerciseUnit, UsedExercise } from '../types'
import type { BodyPart } from '../utils/bodyParts'

export async function getCustomExercises(): Promise<CustomExercise[]> {
  return (await getExerciseLists()).exercises
}

/** Custom exercises, plus built-in names that were renamed away and should no longer be listed. */
export async function getExerciseLists(): Promise<{
  exercises: CustomExercise[]
  hidden: string[]
  /** Muscle groups you have chosen, by exercise name. Exercises not listed here are guessed from their name. */
  bodyParts: Record<string, BodyPart[]>
}> {
  const res = await api.get<{ exercises: CustomExercise[]; hidden?: string[]; body_parts?: Record<string, BodyPart[]> }>('/exercises')
  return { exercises: res.data.exercises, hidden: res.data.hidden ?? [], bodyParts: res.data.body_parts ?? {} }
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
  body_parts?: BodyPart[]
}): Promise<CustomExercise> {
  const res = await api.put<CustomExercise>('/exercises/edit', payload)
  return res.data
}

export async function deleteCustomExercise(id: number): Promise<void> {
  await api.delete(`/exercises/${id}`)
}

/** Removes an exercise that has never been logged or put in a programme. Refused (409) if it has been. */
export async function removeExercise(name: string, builtin: boolean): Promise<void> {
  await api.post('/exercises/remove', { name, builtin })
}

/** For duplicates: everything logged under `from` moves to `into`, and `from` leaves the list. */
export async function mergeExercises(from: string, into: string, builtin: boolean): Promise<{ sets_moved: number }> {
  const res = await api.post<{ sets_moved: number }>('/exercises/merge', { from, into, builtin })
  return res.data
}
