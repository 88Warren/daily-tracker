import api from './client'

export interface Wellness {
  date: string
  /** Whether any steps or sleep have ever been synced. The cards stay off the dashboard until they have. */
  has_data: boolean
  steps: number | null
  step_goal: number | null
  sleep_minutes: number | null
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
