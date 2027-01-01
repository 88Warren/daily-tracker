import api from './client'
import type { SessionKind, WorkoutSession, WorkoutSessionInput, WorkoutWeek } from '../types'

export async function getSessionsForDay(date: string): Promise<{ sessions: WorkoutSession[]; week: WorkoutWeek }> {
  const res = await api.get<{ sessions: WorkoutSession[]; week: WorkoutWeek }>('/workout-sessions', { params: { date } })
  return res.data
}
export async function getSessionsInRange(start: string, end: string): Promise<WorkoutSession[]> {
  const res = await api.get<{ sessions: WorkoutSession[] }>('/workout-sessions/range', { params: { start, end } })
  return res.data.sessions
}
/** Names used before (a DVD, a class), most recent first */
export async function getSessionNames(): Promise<Array<{ kind: SessionKind; name: string }>> {
  const res = await api.get<{ names: Array<{ kind: SessionKind; name: string }> }>('/workout-sessions/names')
  return res.data.names
}
export async function createSession(payload: WorkoutSessionInput): Promise<WorkoutSession> {
  const res = await api.post<WorkoutSession>('/workout-sessions', payload)
  return res.data
}
export async function updateSession(id: number, payload: WorkoutSessionInput): Promise<WorkoutSession> {
  const res = await api.put<WorkoutSession>(`/workout-sessions/${id}`, payload)
  return res.data
}
export async function deleteSession(id: number): Promise<void> {
  await api.delete(`/workout-sessions/${id}`)
}
