import api from './client'

export interface FieldDef {
  key: string
  label: string
  type: 'number' | 'text' | 'lines'
  unit?: string
  max?: number
  hint?: string
}

export interface ServiceDef {
  key: string
  label: string
  fields: FieldDef[]
}

export type ServiceValues = Record<string, number | string | string[]>
export type ExternalYear = Record<string, { values: ServiceValues; updated_at: string } | null>

export interface YearSummary {
  year: number
  movement: {
    active_days: number
    miles_run: number
    miles_walked: number
    miles_total: number
    runs: number
    walks: number
    hours: number
    longest_run_miles: number
    best_month: { month: string; miles: number } | null
    fastest_5k: { date: string; seconds: number } | null
  }
  weights: {
    sessions: number
    sets: number
    volume_kg: number
    top_exercises: Array<{ exercise: string; sets: number }>
    heaviest: { exercise: string; kg: number; reps: number; date: string } | null
  }
  habits: { pressups_total: number; pressups_days: number; water_litres: number; water_days: number }
  alcohol: {
    units: number
    drinks: number
    drink_free_days: number
    longest_drink_free_streak: number
    target: number | null
    units_by_month: number[]
  }
  food: { days_logged: number; avg_kcal: number; avg_protein: number; top_foods: Array<{ name: string; times: number }> }
  books: { finished: number; audiobooks: number; list: Array<{ title: string; author: string | null; format: string }> }
  parkruns: {
    trelai: number
    tourist: number
    events: string[]
    fastest: { time: string; event: string | null; date: string } | null
  }
  body: { weight_start: number | null; weight_end: number | null; body_fat_start: number | null; body_fat_end: number | null }
  previous: {
    year: number
    active_days: number
    miles_total: number
    weights_sessions: number
    alcohol_units: number
    drink_free_days: number
    books: number
  } | null
}

export async function getYearSummary(year: number): Promise<YearSummary> {
  const res = await api.get<YearSummary>('/review/summary', { params: { year } })
  return res.data
}

export async function getReviewServices(): Promise<ServiceDef[]> {
  const res = await api.get<{ services: ServiceDef[] }>('/review/services')
  return res.data.services
}

export async function getExternalReview(year: number): Promise<{ services: ExternalYear; previous: ExternalYear }> {
  const res = await api.get<{ services: ExternalYear; previous: ExternalYear }>('/review/external', { params: { year } })
  return res.data
}

export async function saveExternalReview(year: number, service: string, values: ServiceValues): Promise<void> {
  await api.put(`/review/external/${service}`, { values }, { params: { year } })
}
