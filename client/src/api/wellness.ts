import api from './client'

export interface Wellness {
  date: string
  /** Whether any steps or sleep have ever been synced. The cards stay off the dashboard until they have. */
  has_data: boolean
  steps: number | null
  /** Your steps goal, or Garmin's for the day when you have not set one */
  step_goal: number | null
  sleep_minutes: number | null
  /** Your sleep goal in minutes, or null when not set */
  sleep_goal_minutes: number | null
  sleep_score: number | null
  deep_minutes: number | null
  light_minutes: number | null
  rem_minutes: number | null
  awake_minutes: number | null
}

export async function getWellness(date: string): Promise<Wellness> {
  const res = await api.get<Wellness>('/wellness', { params: { date } })
  return res.data
}

export interface WellnessWeek {
  start: string
  end: string
  has_data: boolean
  days: Array<{ date: string; steps: number | null; sleep_minutes: number | null }>
  steps_total: number
  steps_days: number
  steps_average: number | null
  /** Your goal; null means each day is measured against Garmin's goal for it */
  step_goal: number | null
  steps_goal_met: number
  sleep_nights: number
  sleep_average_minutes: number | null
  sleep_goal_minutes: number | null
  sleep_goal_met: number
}

export async function getWellnessWeek(): Promise<WellnessWeek> {
  const res = await api.get<WellnessWeek>('/wellness/week')
  return res.data
}
