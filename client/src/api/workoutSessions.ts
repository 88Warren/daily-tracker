import api from './client'
import type { SessionKind, WorkoutSession, WorkoutSessionInput, WorkoutWeek } from '../types'

export async function getSessionsForDay(date: string): Promise<{ sessions: WorkoutSession[]; week: WorkoutWeek }> {
  const res = await api.get<{ sessions: WorkoutSession[]; week: WorkoutWeek }>('/workout-sessions', { params: { date } })
  return res.data
}
/** Sessions in a period (newest first), and the days a weights session was done */
export async function getSessionsInRange(start: string, end: string): Promise<{ sessions: WorkoutSession[]; weightsDays: string[] }> {
  const res = await api.get<{ sessions: WorkoutSession[]; weights_days: string[] }>('/workout-sessions/range', { params: { start, end } })
  return { sessions: res.data.sessions, weightsDays: res.data.weights_days }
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
