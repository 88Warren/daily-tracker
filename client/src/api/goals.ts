import api from './client'
import type { YearlyGoalsResponse, WeeklyGoalsResponse, ParkrunsResponse } from '../types'

// start/end (YYYY-MM-DD) narrow the totals to a month or quarter; targets stay those of `year`
export async function getYearlyGoals(year?: number, range?: { start: string; end: string }): Promise<YearlyGoalsResponse> {
  const res = await api.get<YearlyGoalsResponse>('/goals/yearly', {
    params: { ...(year ? { year } : {}), ...(range ?? {}) },
  })
  return res.data
}

export async function getParkruns(range: { start: string; end: string }): Promise<ParkrunsResponse> {
  const res = await api.get<ParkrunsResponse>('/goals/parkruns', { params: range })
  return res.data
}
export type ParkrunKind = 'trelai' | 'tourist'

export async function addParkrun(payload: {
  kind: ParkrunKind
  date: string
  event?: string
  time?: string
}): Promise<void> {
  await api.post('/goals/parkruns', payload)
}

export async function removeParkrun(id: number): Promise<void> {
  await api.delete(`/goals/parkruns/${id}`)
}

export async function getParkrunEvents(): Promise<string[]> {
  const res = await api.get<{ events: string[] }>('/goals/parkruns/events')
  return res.data.events
}

export async function getWeeklyGoals(week?: string): Promise<WeeklyGoalsResponse> {
  const res = await api.get<WeeklyGoalsResponse>('/goals/weekly', {
    params: week ? { week } : {},
  })
  return res.data
}

export async function updateYearlyTarget(
  goalKey: string,
  payload: { target: number; q1?: number; q2?: number; q3?: number; q4?: number; label?: string; unit?: string },
  year?: number
): Promise<void> {
  await api.put(`/goals/yearly/targets/${goalKey}`, payload, {
    params: year ? { year } : {},
  })
}

export async function updateWeeklyTarget(
  goalKey: string,
  target: number,
  year?: number
): Promise<void> {
  await api.put(`/goals/weekly/targets/${goalKey}`, { target }, {
    params: year ? { year } : {},
  })
}

export interface UntrackedGoal {
  goal_key: string
  label: string
  unit: string
  target: number
}

/** Stop tracking a goal from `year` on. Its logged data and earlier years' targets are kept. */
export async function stopTrackingGoal(goalKey: string, year: number): Promise<void> {
  await api.delete(`/goals/yearly/targets/${goalKey}`, { params: { year } })
}

export async function getUntrackedGoals(year: number): Promise<UntrackedGoal[]> {
  const res = await api.get<{ goals: UntrackedGoal[] }>('/goals/yearly/untracked', { params: { year } })
  return res.data.goals
}

export async function trackGoalAgain(goalKey: string, year: number): Promise<void> {
  await api.post(`/goals/yearly/targets/${goalKey}/restore`, null, { params: { year } })
}
