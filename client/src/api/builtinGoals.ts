import api from './client'

export interface BuiltInTarget {
  id: string
  label: string
  unit: string
  default: number | null
  optional: boolean
  /** What this account has now. null means no goal. */
  value: number | null
}

/** A feature that is already built out as its own cards (runs, books, alcohol, water, calories...). */
export interface BuiltInFeature {
  key: string
  label: string
  blurb: string
  enabled: boolean
  targets: BuiltInTarget[]
  /** A reminder time (18:30) and weekdays 0 to 6 (null means every day). time is null when there is no reminder. */
  reminder: { time: string | null; days: string | null }
}

export const getBuiltInGoals = () => api.get<{ features: BuiltInFeature[] }>('/builtin-goals').then((r) => r.data.features)

/** Turns a feature on and sets the targets given (null clears an optional one). */
export const enableBuiltInGoal = (
  key: string,
  targets: Record<string, number | null> = {},
  reminder?: { time: string | null; days?: string | null },
) => api.put<{ features: BuiltInFeature[] }>(`/builtin-goals/${key}`, { targets, ...(reminder ? { reminder } : {}) }).then((r) => r.data.features)

export const disableBuiltInGoal = (key: string) =>
  api.delete<{ features: BuiltInFeature[] }>(`/builtin-goals/${key}`).then((r) => r.data.features)
