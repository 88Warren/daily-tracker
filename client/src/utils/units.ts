/**
 * Distance and weight units. Data is always stored the same way (distances in km, apart from run and walk
 * goal targets and totals, which the server keeps in miles; weights in kg), and these helpers only change
 * what is shown and what is typed in, so switching units never changes saved data.
 */
export type DistanceUnit = 'mi' | 'km'
/** kg, lb, or stone and pounds. Lifts use kg or lb (stone is shown as lb for lifting). */
export type WeightUnit = 'kg' | 'lb' | 'st'

export const KM_PER_MILE = 1.609344
export const LB_PER_KG = 2.2046226218
const LB_PER_STONE = 14

export const DISTANCE_UNITS: DistanceUnit[] = ['mi', 'km']
export const WEIGHT_UNITS: WeightUnit[] = ['kg', 'lb', 'st']

export const isDistanceUnit = (v: unknown): v is DistanceUnit => v === 'mi' || v === 'km'
export const isWeightUnit = (v: unknown): v is WeightUnit => v === 'kg' || v === 'lb' || v === 'st'

const round = (n: number, dp: number) => {
  const f = 10 ** dp
  return Math.round(n * f) / f
}
/** "5", "5.2" or "5.25": no trailing zeros. */
export const trim = (n: number, dp = 1) => String(round(n, dp))

// ── Distance ─────────────────────────────────────────────────────────────────

/** "miles" or "km" */
export const distanceWord = (u: DistanceUnit) => (u === 'mi' ? 'miles' : 'km')
/** "mi" or "km" */
export const distanceShort = (u: DistanceUnit) => u

/** A distance stored in km, in the chosen unit. */
export const fromKm = (km: number, u: DistanceUnit) => (u === 'km' ? km : km / KM_PER_MILE)
/** A distance typed in the chosen unit, in km (kept to the metre). */
export const toKm = (value: number, u: DistanceUnit) => round(u === 'km' ? value : value * KM_PER_MILE, 3)

/** A distance the server keeps in miles (run and walk goals and totals), in the chosen unit. */
export const fromMiles = (miles: number, u: DistanceUnit) => (u === 'mi' ? miles : miles * KM_PER_MILE)
/** A goal typed in the chosen unit, in miles for the server. */
export const toMiles = (value: number, u: DistanceUnit) => (u === 'mi' ? value : round(value / KM_PER_MILE, 3))

/** Whether a goal's unit is a distance the server keeps in miles. */
export const isMilesUnit = (unit: string | null | undefined) => !!unit && /^(mi|miles?)$/i.test(unit.trim())

/** "Run Miles" becomes "Run km" for someone using km. Labels saved with the goal say miles. */
export const distanceLabel = (label: string, u: DistanceUnit) =>
  u === 'mi' ? label : label.replace(/\bmiles\b/gi, 'km').replace(/\bmi\b/gi, 'km')

/** "3.1 mi" or "5 km" from km. */
export const formatKm = (km: number, u: DistanceUnit, dp = 1) => `${trim(fromKm(km, u), dp)} ${distanceShort(u)}`
/** "3.1 mi" or "5 km" from miles. */
export const formatMiles = (miles: number, u: DistanceUnit, dp = 1) => `${trim(fromMiles(miles, u), dp)} ${distanceShort(u)}`

// ── Weight ───────────────────────────────────────────────────────────────────

/** The unit used for gym lifts: lb for anyone using pounds or stone. */
export const liftUnit = (u: WeightUnit): 'kg' | 'lb' => (u === 'kg' ? 'kg' : 'lb')

/** A weight stored in kg, in kg or lb (stone is shown in pounds here; see formatWeight). */
export const fromKg = (kg: number, u: WeightUnit) => (u === 'kg' ? kg : kg * LB_PER_KG)
/** A weight typed in kg or lb, in kg (kept to the gram). */
export const toKg = (value: number, u: WeightUnit) => round(u === 'kg' ? value : value / LB_PER_KG, 3)

/** Whole stone and the pounds left over, rounded to 0.1 lb. */
export function toStoneLb(kg: number): { st: number; lb: number } {
  const totalLb = round(kg * LB_PER_KG, 1)
  let st = Math.floor(totalLb / LB_PER_STONE)
  let lb = round(totalLb - st * LB_PER_STONE, 1)
  if (lb >= LB_PER_STONE) { st += 1; lb = round(lb - LB_PER_STONE, 1) }
  return { st, lb }
}
export const fromStoneLb = (st: number, lb: number) => toKg(st * LB_PER_STONE + lb, 'lb')

/** "80.5 kg", "177.5 lb" or "12 st 9.5 lb". */
export function formatWeight(kg: number, u: WeightUnit): string {
  if (u === 'st') {
    const { st, lb } = toStoneLb(kg)
    return lb === 0 ? `${st} st` : st === 0 ? `${trim(lb)} lb` : `${st} st ${trim(lb)} lb`
  }
  return `${trim(fromKg(kg, u))} ${u}`
}

/** A difference between two weights ("2.5 kg", "5.5 lb", "1 st 2 lb"), always positive. */
export const formatWeightDiff = (kgDiff: number, u: WeightUnit) => formatWeight(Math.abs(kgDiff), u)

/** A lift in kg as "60 kg" or "132.5 lb". */
export const formatLift = (kg: number, u: WeightUnit) => `${trim(fromKg(kg, liftUnit(u)), 1)} ${liftUnit(u)}`
/** The number to put in a lift input, from kg. */
export const liftInput = (kg: number | null | undefined, u: WeightUnit) =>
  kg == null ? '' : trim(fromKg(kg, liftUnit(u)), 1)
/** A lift typed in kg or lb, in kg. */
export const liftToKg = (value: number, u: WeightUnit) => toKg(value, liftUnit(u))

export const weightUnitName: Record<WeightUnit, string> = { kg: 'kg', lb: 'lb', st: 'st and lb' }
export const distanceUnitName: Record<DistanceUnit, string> = { mi: 'Miles', km: 'Kilometres' }

/** How a weight chart plots and labels values: kg, lb, or stone (plotted as decimal stone, labelled "12 st 9 lb"). */
export function weightScale(u: WeightUnit): { toValue: (kg: number) => number; format: (value: number) => string } {
  if (u === 'st') {
    const kgOf = (stone: number) => (stone * LB_PER_STONE) / LB_PER_KG
    return { toValue: (kg) => (kg * LB_PER_KG) / LB_PER_STONE, format: (v) => formatWeight(kgOf(Math.abs(v)), 'st') }
  }
  return { toValue: (kg) => fromKg(kg, u), format: (v) => `${trim(Math.abs(v))} ${u}` }
}
/** The same for lifts, which use kg or lb. */
export const liftScale = (u: WeightUnit) => weightScale(liftUnit(u))
