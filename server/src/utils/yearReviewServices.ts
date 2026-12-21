// What can be typed in from other services' year-in-review pages. Pure: no database.

export type FieldType = 'number' | 'text' | 'lines'

export interface FieldDef {
  key: string
  label: string
  type: FieldType
  /** Shown after a number, e.g. "mi". */
  unit?: string
  /** For lines: the most that can be kept. */
  max?: number
  hint?: string
}

export interface ServiceDef {
  key: string
  label: string
  fields: FieldDef[]
}

export const SERVICES: ServiceDef[] = [
  {
    key: 'spotify',
    label: 'Spotify',
    fields: [
      { key: 'minutes_listened', label: 'Minutes listened', type: 'number', unit: 'min' },
      { key: 'top_genre', label: 'Top genre', type: 'text' },
      { key: 'top_artists', label: 'Top artists', type: 'lines', max: 5, hint: 'One per line, best first' },
      { key: 'top_songs', label: 'Top songs', type: 'lines', max: 5, hint: 'One per line, best first' },
    ],
  },
  {
    key: 'strava',
    label: 'Strava',
    fields: [
      { key: 'days_active', label: 'Days active', type: 'number', unit: 'days' },
      { key: 'distance_mi', label: 'Total distance', type: 'number', unit: 'mi' },
      { key: 'time_hours', label: 'Total time', type: 'number', unit: 'hrs' },
      { key: 'elevation_ft', label: 'Total elevation', type: 'number', unit: 'ft' },
      { key: 'top_sport', label: 'Top sport', type: 'text' },
      { key: 'top_sports', label: 'Top sports', type: 'lines', max: 5, hint: 'One per line, e.g. 605 mi walking' },
    ],
  },
  {
    key: 'duolingo',
    label: 'Duolingo',
    fields: [
      { key: 'rank_percent', label: 'Rank: top', type: 'number', unit: '%' },
      { key: 'longest_streak', label: 'Longest streak', type: 'number', unit: 'days' },
      { key: 'total_xp', label: 'Total XP', type: 'number', unit: 'XP' },
      { key: 'minutes_spent', label: 'Minutes spent', type: 'number', unit: 'min' },
      { key: 'stats_as_of', label: 'Stats as of', type: 'text', hint: 'e.g. 30 Nov 2025' },
    ],
  },
  {
    key: 'other',
    label: 'Other',
    fields: [
      { key: 'highlights', label: 'Highlights', type: 'lines', max: 10, hint: 'One per line, e.g. Netflix: 312 hours' },
    ],
  },
]

export type ServiceValues = Record<string, number | string | string[]>

export function serviceDef(key: string): ServiceDef | undefined {
  return SERVICES.find((s) => s.key === key)
}

/** Keeps only the service's known fields, in the right type. Empty values are dropped. Returns an error message for a value that cannot be used. */
export function cleanValues(def: ServiceDef, raw: unknown): ServiceValues | string {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'values must be an object'
  const input = raw as Record<string, unknown>
  const out: ServiceValues = {}
  for (const f of def.fields) {
    const v = input[f.key]
    if (v === undefined || v === null || v === '') continue
    if (f.type === 'number') {
      const n = typeof v === 'string' ? Number(v.replace(/,/g, '')) : Number(v)
      if (!Number.isFinite(n) || n < 0 || n > 1e9) return `${f.label} must be a number`
      out[f.key] = n
    } else if (f.type === 'text') {
      const t = String(v).trim().replace(/\s+/g, ' ').slice(0, 80)
      if (t) out[f.key] = t
    } else {
      const list = (Array.isArray(v) ? v : String(v).split(/\r?\n/))
        .map((x) => String(x).trim().replace(/\s+/g, ' ').slice(0, 120))
        .filter(Boolean)
      if (list.length > (f.max ?? 10)) return `${f.label}: at most ${f.max ?? 10} lines`
      if (list.length) out[f.key] = list
    }
  }
  return out
}

