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
  input_type: 'counter' | 'toggle' | 'value' | 'mood' | 'both'
  direction: 'above' | 'below'
  target: number
  /** count and amount goals: the amount to reach, its unit, and what was added up (total is then the sessions) */
  amount_target?: number | null
  amount_unit?: string
  amount_total?: number
  amount_points?: Array<{ date: string; value: number }>
  /** count and amount goals: each session with its details, newest first, and how often each option was used */
  sessions?: Array<{ id: number; date: string; amount: number; times: number; note: string | null; choices: Record<string, string> }>
  choice_counts?: Array<{ label: string; options: Array<{ option: string; count: number }> }>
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

/** Count and amount goals: add one session with its own amount. */
export async function addGoalSession(
  id: number,
  payload: { date?: string; amount: number; times?: number; note?: string; choices?: Record<string, string> },
): Promise<void> {
  await api.post(`/custom-goals/${id}/sessions`, payload)
}

/** Take the latest session of that day away again. */
export async function removeLatestGoalSession(id: number, date: string): Promise<void> {
  await api.delete(`/custom-goals/${id}/sessions/latest`, { params: { date } })
}

/** Take one session away. */
export async function removeGoalSession(id: number, sessionId: number): Promise<void> {
  await api.delete(`/custom-goals/${id}/sessions/${sessionId}`)
}

export interface GoalSource { key: string; label: string; unit: string }

/** The data sources an amount goal can be filled in from on this account. */
export async function getGoalSources(): Promise<GoalSource[]> {
  const res = await api.get<{ sources: GoalSource[] }>('/custom-goals/sources')
  return res.data.sources
}
