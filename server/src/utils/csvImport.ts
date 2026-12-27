// Standard CSV formats, one per habit. The export writes these same files, so anything exported can be imported.
// Parsers here are pure: they turn CSV text into records plus warnings, with no DB access.

import { SERVICES, cleanValues } from './yearReviewServices'
import type { ServiceValues } from './yearReviewServices'

export const KM_PER_MILE = 1.609344

export const IMPORT_KINDS = [
  'running_walking',
  'books',
  'drink_free_days',
  'drinks',
  'body_metrics',
  'parkruns',
  'weights_sessions',
  'workout_sets',
  'meals_and_recipes',
  'year_in_review',
  'custom_goals',
] as const
export type ImportKind = (typeof IMPORT_KINDS)[number]

// The header row each kind needs. Optional columns are marked with "?".
export const KIND_COLUMNS: Record<ImportKind, string[]> = {
  running_walking: ['date', 'type', 'miles?', 'km?', 'time?'],
  books: ['title', 'author?', 'finish_date?', 'format?'],
  drink_free_days: ['date'],
  drinks: ['date', 'units', 'kcal?'],
  body_metrics: ['date', 'weight_kg?', 'body_fat_pct?'],
  parkruns: ['date', 'type', 'event', 'time?'],
  weights_sessions: ['date'],
  workout_sets: ['date', 'exercise', 'kg?', 'reps'],
  meals_and_recipes: ['type?', 'name', 'servings?', 'ingredient?', 'amount?', 'unit?', 'kcal?', 'protein_g?', 'method?', 'link?'],
  year_in_review: ['year', 'service', 'field', 'value'],
  custom_goals: ['date', 'goal', 'value?'],
}

// Kinds whose value columns are all optional still need at least one of them
const AT_LEAST_ONE: Partial<Record<ImportKind, string[]>> = {
  running_walking: ['miles', 'km'],
  body_metrics: ['weight_kg', 'body_fat_pct'],
}

// Header names are matched after lower-casing and dropping spaces, underscores and brackets,
// so "Weight (kg)", "weight_kg" and "Weight" all mean the same column.
const ALIASES: Record<string, string[]> = {
  date: ['date', 'activitydate'],
  type: ['type', 'activitytype'],
  // A plain "Distance" header is not accepted: Strava writes km there, other apps miles
  miles: ['miles', 'distancemiles', 'distancemi', 'mi'],
  km: ['km', 'distancekm'],
  title: ['title'],
  author: ['author'],
  finish_date: ['finishdate', 'finisheddate', 'finished', 'finishedat', 'finishdata', 'datefinished'],
  format: ['format'],
  units: ['units'],
  weight_kg: ['weightkg', 'weight'],
  body_fat_pct: ['bodyfatpct', 'bodyfat', 'bodyfat%', 'bf%', 'bf', 'bfpct'],
  event: ['event'],
  time: ['time'],
  exercise: ['exercise'],
  kg: ['kg', 'weightkg', 'weight'],
  reps: ['reps'],
  name: ['name', 'mealname', 'recipename'],
  servings: ['servings', 'serves'],
  ingredient: ['ingredient', 'ingredients'],
  amount: ['amount', 'quantity', 'qty'],
  unit: ['unit'],
  kcal: ['kcal', 'calories', 'cal'],
  protein_g: ['proteing', 'protein'],
  method: ['method', 'directions', 'instructions'],
  link: ['link', 'url', 'source'],
  year: ['year'],
  service: ['service', 'app'],
  field: ['field', 'stat'],
  value: ['value'],
  goal: ['goal', 'goalname', 'label'],
}

const normHeader = (h: string) => h.toLowerCase().replace(/[\s_()\-.]/g, '')

// ── CSV ───────────────────────────────────────────────────────────────────────
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const src = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some((x) => x.trim() !== '')) rows.push(row)
      row = []
    } else cell += c
  }
  row.push(cell)
  if (row.some((x) => x.trim() !== '')) rows.push(row)
  return rows
}

/** Undo the export's formula guard: a text cell written as '=x is read back as =x. */
function cleanCell(v: string | undefined): string {
  const s = (v ?? '').trim()
  return /^'[=+@\t\r]/.test(s) ? s.slice(1) : s
}

// ── Values ────────────────────────────────────────────────────────────────────
function validIso(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return dt.toISOString().slice(0, 10)
}

export type DateOrder = 'day-first' | 'month-first'

const SHORT_DATE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/

/**
 * 2026-06-29, or a short date: day first (29/06/2026, 29/06/26, 29.06.2026, 29-06-2026) by default,
 * or month first (06/29/26) when the file was saved that way by a US-format spreadsheet.
 */
export function parseDate(raw: string, order: DateOrder = 'day-first'): string | null {
  const s = raw.trim()
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) return validIso(Number(m[1]), Number(m[2]), Number(m[3]))
  m = s.match(SHORT_DATE)
  if (!m) return null
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])
  const [day, month] = order === 'day-first' ? [m[1], m[2]] : [m[2], m[1]]
  return validIso(year, Number(month), Number(day))
}

/**
 * Works out whether a file's short dates are day first or month first. Spreadsheet apps set to US English
 * save dates as 12/31/25, so the order is decided for the whole file: a first number above 12 means day
 * first, a second number above 12 means month first. Files using only YYYY-MM-DD need neither.
 */
export function detectDateOrder(raws: string[]): { order: DateOrder; ambiguous: boolean } {
  let dayFirst = false
  let monthFirst = false
  let short = false
  for (const raw of raws) {
    const m = raw.trim().match(SHORT_DATE)
    if (!m) continue
    short = true
    if (Number(m[1]) > 12) dayFirst = true
    if (Number(m[2]) > 12) monthFirst = true
  }
  if (dayFirst && monthFirst) {
    throw new ColumnError('This file mixes day-first (31/12/2025) and month-first (12/31/2025) dates, so it cannot be read safely. Use one style throughout, ideally YYYY-MM-DD.')
  }
  return { order: monthFirst ? 'month-first' : 'day-first', ambiguous: short && !dayFirst && !monthFirst }
}

/** A number, ignoring a trailing unit ("62.1kg", "13.9%", "3.1 mi"). Blank gives null. */
function parseNumber(raw: string): number | null {
  const s = raw.trim()
  if (!s) return null
  const m = s.match(/^(-?\d+(?:\.\d+)?)\s*[a-z%]*$/i)
  return m ? parseFloat(m[1]) : NaN
}

// ── Shared reading ────────────────────────────────────────────────────────────
export interface Parsed<T> {
  records: T[]
  warnings: string[]
}

/** The file cannot be read as this kind: wrong columns, or dates that could mean two things. */
export class ColumnError extends Error {}

interface Row {
  line: number
  get: (col: string) => string
  /** A date column read with the file's date order. Blank or unreadable gives null. */
  dateOf: (col: string) => string | null
}

/**
 * Finds each column of the kind in the header row and works out the file's date order.
 * Throws ColumnError when a required column is missing or the dates mix both orders.
 */
function readTable(kind: ImportKind, text: string): { rows: Row[]; notes: string[] } {
  const table = parseCsv(text)
  const header = (table[0] ?? []).map((h) => normHeader(cleanCell(h)))
  const index: Record<string, number> = {}
  const missing: string[] = []
  for (const spec of KIND_COLUMNS[kind]) {
    const name = spec.replace('?', '')
    const i = header.findIndex((h) => ALIASES[name].includes(h))
    if (i >= 0) index[name] = i
    else if (!spec.endsWith('?')) missing.push(name)
  }
  const oneOf = AT_LEAST_ONE[kind]
  if (oneOf && !oneOf.some((c) => c in index)) missing.push(oneOf.join(' or '))
  if (missing.length) {
    const found = (table[0] ?? []).map((h) => cleanCell(h)).filter(Boolean).join(', ') || 'nothing'
    throw new ColumnError(`This file needs the columns ${describeColumns(kind)}. Missing: ${missing.join(', ')}. Found: ${found}.`)
  }
  const cellOf = (cells: string[], col: string) => (index[col] === undefined ? '' : cleanCell(cells[index[col]]))
  const body = table.slice(1)
  const dateCols = ['date', 'finish_date'].filter((c) => c in index)
  const { order, ambiguous } = detectDateOrder(body.flatMap((cells) => dateCols.map((c) => cellOf(cells, c))))
  const notes: string[] = []
  if (order === 'month-first') notes.push('Dates were read as month first (MM/DD/YYYY), the way a US-format spreadsheet saves them.')
  else if (ambiguous) notes.push('Dates like 01/02/2026 could be day or month first; they were read as day first (DD/MM/YYYY). Check the date range before importing.')
  return {
    rows: body.map((cells, i) => ({
      line: i + 2,
      get: (col: string) => cellOf(cells, col),
      dateOf: (col: string) => parseDate(cellOf(cells, col), order),
    })),
    notes,
  }
}

/** "date, type, miles or km, time (optional)" */
export function describeColumns(kind: ImportKind): string {
  const oneOf = AT_LEAST_ONE[kind] ?? []
  const parts: string[] = []
  for (const spec of KIND_COLUMNS[kind]) {
    const name = spec.replace('?', '')
    if (oneOf.includes(name)) {
      if (name === oneOf[0]) parts.push(oneOf.join(' or '))
    } else parts.push(spec.endsWith('?') ? `${name} (optional)` : name)
  }
  return parts.join(', ')
}

/** Collects row problems and reports them as one warning per problem, listing the rows. */
class Problems {
  private byReason = new Map<string, number[]>()
  add(reason: string, line: number) {
    const list = this.byReason.get(reason) ?? []
    list.push(line)
    this.byReason.set(reason, list)
  }
  list(notes: string[] = []): string[] {
    return [...notes, ...[...this.byReason].map(([reason, lines]) => {
      const shown = lines.slice(0, 10).join(', ') + (lines.length > 10 ? ` and ${lines.length - 10} more` : '')
      return `${lines.length} row(s) skipped, ${reason} (row ${shown})`
    })]
  }
}

/** Reads the date column; records a problem and returns null when it is missing or unreadable. */
function needDate(row: Row, problems: Problems): string | null {
  const date = row.dateOf('date')
  if (!date) problems.add(row.get('date') ? `unreadable date (use YYYY-MM-DD or DD/MM/YYYY)` : 'no date', row.line)
  return date
}

// ── Kinds ─────────────────────────────────────────────────────────────────────
export interface ActivityRow { date: string; type: string; km: number; minutes: number }

/** "25:57" or "1:02:30" to minutes. Blank gives 0; anything else gives null. */
export function parseDuration(raw: string): number | null {
  const s = raw.trim()
  if (!s) return 0
  const m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/)
  if (!m) return null
  const [h, min, sec] = [Number(m[1] ?? 0), Number(m[2]), Number(m[3])]
  if (sec > 59 || (m[1] !== undefined && min > 59)) return null
  return Math.round((h * 60 + min + sec / 60) * 10000) / 10000
}

/** Minutes back to "25:57" or "1:02:30" (whole seconds). */
export function formatDuration(minutes: number): string {
  const total = Math.round(minutes * 60)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const sec = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}
export interface BookRow { title: string; author: string | null; finished_at: string | null; format: 'Book' | 'Audiobook' }
export interface DrinkRow { date: string; units: number; kcal: number | null }
export interface MetricRow { date: string; weight_kg: number | null; body_fat_pct: number | null }
export interface ParkrunRow { date: string; kind: 'trelai' | 'tourist'; event: string; time: string | null }
export interface SetRow { date: string; exercise: string; kg: number | null; reps: number }

function titleCase(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()
}

export function parseRunningWalking(text: string): Parsed<ActivityRow> {
  const records: ActivityRow[] = []
  const problems = new Problems()
  const table = readTable('running_walking', text)
  for (const row of table.rows) {
    const { line, get } = row
    const date = needDate(row, problems)
    if (!date) continue
    const rawType = get('type').toLowerCase()
    const type = /^run/.test(rawType) ? 'Run' : /^walk/.test(rawType) ? 'Walk' : rawType ? titleCase(rawType) : ''
    if (!type) { problems.add('no type (use Run or Walk)', line); continue }
    // km is used when the file has both, as it is the more precise of the two
    const useKm = get('km') !== ''
    const dist = parseNumber(useKm ? get('km') : get('miles'))
    if (dist === null || !Number.isFinite(dist) || dist <= 0) { problems.add(`${useKm ? 'km' : 'miles'} is not a number above 0`, line); continue }
    const minutes = parseDuration(get('time'))
    if (minutes === null) { problems.add('time must look like 25:57 or 1:02:30', line); continue }
    records.push({ date, type, km: Math.round((useKm ? dist : dist * KM_PER_MILE) * 1000) / 1000, minutes })
  }
  return { records, warnings: problems.list(table.notes) }
}

export function parseBooks(text: string): Parsed<BookRow> {
  const records: BookRow[] = []
  const problems = new Problems()
  const seen = new Set<string>()
  const table = readTable('books', text)
  for (const row of table.rows) {
    const { line, get } = row
    const title = get('title')
    if (!title) { problems.add('no title', line); continue }
    const rawFormat = get('format').toLowerCase()
    if (rawFormat && !/^(book|audio ?book)s?$/.test(rawFormat)) { problems.add('format must be Book or Audiobook', line); continue }
    const format = rawFormat.startsWith('audio') ? 'Audiobook' : 'Book'
    const rawFinish = get('finish_date')
    const finished_at = rawFinish ? row.dateOf('finish_date') : null
    if (rawFinish && !finished_at) { problems.add('unreadable finish date (use YYYY-MM-DD or DD/MM/YYYY)', line); continue }
    const key = `${title.toLowerCase()}|${format}`
    if (seen.has(key)) { problems.add('the same title is in the file twice', line); continue }
    seen.add(key)
    records.push({ title, author: get('author') || null, finished_at, format })
  }
  return { records, warnings: problems.list(table.notes) }
}

/** Drink-free days and weights sessions: one date per row. */
export function parseDates(kind: 'drink_free_days' | 'weights_sessions', text: string): Parsed<string> {
  const records = new Set<string>()
  const problems = new Problems()
  const table = readTable(kind, text)
  for (const row of table.rows) {
    const date = needDate(row, problems)
    if (date) records.add(date)
  }
  return { records: [...records].sort(), warnings: problems.list(table.notes) }
}

export interface CustomGoalLogRow { date: string; goal: string; value: number }
/** Your own goals: one row per goal per day. A blank value means done once (1). The export's custom_goal_logs.csv reads back as is. */
export function parseCustomGoals(text: string): Parsed<CustomGoalLogRow> {
  const byKey = new Map<string, CustomGoalLogRow>()
  const problems = new Problems()
  const table = readTable('custom_goals', text)
  for (const row of table.rows) {
    const { line, get } = row
    const date = needDate(row, problems)
    if (!date) continue
    const goal = get('goal')
    if (!goal) { problems.add('no goal name', line); continue }
    const parsed = parseNumber(get('value'))
    if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0)) { problems.add('value is not a number of 0 or more', line); continue }
    // The same goal twice on one day: the later row wins
    byKey.set(`${goal.toLowerCase()}|${date}`, { date, goal, value: parsed ?? 1 })
  }
  return { records: [...byKey.values()], warnings: problems.list(table.notes) }
}
export function parseDrinks(text: string): Parsed<DrinkRow> {
  const records: DrinkRow[] = []
  const problems = new Problems()
  const table = readTable('drinks', text)
  for (const row of table.rows) {
    const { line, get } = row
    const date = needDate(row, problems)
    if (!date) continue
    const units = parseNumber(get('units'))
    if (units === null || !Number.isFinite(units) || units <= 0) { problems.add('units is not a number above 0', line); continue }
    const kcal = parseNumber(get('kcal'))
    if (Number.isNaN(kcal) || (kcal !== null && (kcal < 0 || kcal > 5000))) { problems.add('kcal is not a number from 0 to 5000', line); continue }
    records.push({ date, units, kcal })
  }
  return { records, warnings: problems.list(table.notes) }
}

export function parseBodyMetrics(text: string): Parsed<MetricRow> {
  const records: MetricRow[] = []
  const problems = new Problems()
  const seen = new Set<string>()
  const table = readTable('body_metrics', text)
  for (const row of table.rows) {
    const { line, get } = row
    const date = needDate(row, problems)
    if (!date) continue
    const weight = parseNumber(get('weight_kg'))
    const bf = parseNumber(get('body_fat_pct'))
    if (Number.isNaN(weight) || Number.isNaN(bf)) { problems.add('weight or body fat is not a number', line); continue }
    if (weight === null && bf === null) { problems.add('no weight or body fat', line); continue }
    if (weight !== null && (weight < 20 || weight > 400)) { problems.add('weight is not between 20 and 400 kg', line); continue }
    if (bf !== null && (bf < 2 || bf > 70)) { problems.add('body fat is not between 2 and 70%', line); continue }
    if (seen.has(date)) { problems.add('the same date is in the file twice', line); continue }
    seen.add(date)
    records.push({ date, weight_kg: weight, body_fat_pct: bf })
  }
  return { records, warnings: problems.list(table.notes) }
}

export function parseParkruns(text: string): Parsed<ParkrunRow> {
  const records: ParkrunRow[] = []
  const problems = new Problems()
  const table = readTable('parkruns', text)
  for (const row of table.rows) {
    const { line, get } = row
    const date = needDate(row, problems)
    if (!date) continue
    const rawType = get('type').toLowerCase()
    const kind = rawType.startsWith('trelai') ? 'trelai' : rawType.startsWith('tourist') ? 'tourist' : null
    if (!kind) { problems.add('type must be Trelai or Tourist', line); continue }
    const event = get('event').replace(/\s*#\d+$/, '').replace(/\|/g, '/')
    if (!event) { problems.add('no event', line); continue }
    const time = get('time') || null
    if (time && !/^\d{1,2}:\d{2}(:\d{2})?$/.test(time)) { problems.add('time must look like 25:57', line); continue }
    records.push({ date, kind, event, time })
  }
  return { records, warnings: problems.list(table.notes) }
}

export function parseWorkoutSets(text: string): Parsed<SetRow> {
  const records: SetRow[] = []
  const problems = new Problems()
  const table = readTable('workout_sets', text)
  for (const row of table.rows) {
    const { line, get } = row
    const date = needDate(row, problems)
    if (!date) continue
    const exercise = get('exercise')
    if (!exercise) { problems.add('no exercise', line); continue }
    const kg = parseNumber(get('kg'))
    if (Number.isNaN(kg) || (kg !== null && kg < 0)) { problems.add('kg is not a number (leave it blank for bodyweight)', line); continue }
    const reps = parseNumber(get('reps'))
    if (reps === null || !Number.isInteger(reps) || reps <= 0) { problems.add('reps is not a whole number above 0', line); continue }
    records.push({ date, exercise, kg, reps })
  }
  return { records, warnings: problems.list(table.notes) }
}

// ── Meals and recipes ─────────────────────────────────────────────────────────
// One row per ingredient, with the meal's details repeated. Calories and protein are per 100 g or
// 100 ml, or per single item when the unit is "each". Meals with no ingredient have a single row.

export interface MealIngredientRow { name: string; amount: number; unit: 'g' | 'ml' | 'each'; kcal: number; protein: number }
export interface MealRecord {
  kind: 'meal' | 'recipe'
  name: string
  servings: number
  method: string
  link: string | null
  ingredients: MealIngredientRow[]
}

const MAX_MEAL_INGREDIENTS = 60

const UNIT_WORDS: Record<string, MealIngredientRow['unit']> = {
  '': 'g', g: 'g', gram: 'g', grams: 'g', gm: 'g',
  ml: 'ml', millilitre: 'ml', millilitres: 'ml', milliliter: 'ml', milliliters: 'ml',
  each: 'each', item: 'each', items: 'each', piece: 'each', pieces: 'each', whole: 'each',
}

function webLink(raw: string): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}

export function parseMeals(text: string): Parsed<MealRecord> {
  const problems = new Problems()
  const table = readTable('meals_and_recipes', text)
  const byKey = new Map<string, MealRecord>()
  for (const { line, get } of table.rows) {
    const typeWord = get('type').toLowerCase()
    const kind = ['', 'meal', 'meals'].includes(typeWord) ? 'meal' : ['recipe', 'recipes'].includes(typeWord) ? 'recipe' : null
    if (!kind) { problems.add('type is not meal or recipe', line); continue }
    const name = get('name').replace(/\s+/g, ' ').slice(0, 80)
    if (!name) { problems.add('no name', line); continue }
    const servings = parseNumber(get('servings'))
    if (servings !== null && (Number.isNaN(servings) || servings <= 0 || servings > 100)) { problems.add('servings must be more than 0 and at most 100', line); continue }

    const ingredient = get('ingredient').replace(/\s+/g, ' ').slice(0, 80)
    let row: MealIngredientRow | null = null
    if (ingredient) {
      const amount = parseNumber(get('amount'))
      const unit = UNIT_WORDS[get('unit').toLowerCase()]
      if (!unit) { problems.add('unit is not g, ml or each', line); continue }
      if (amount === null || Number.isNaN(amount) || amount <= 0 || amount > (unit === 'each' ? 1000 : 100000)) { problems.add('amount is not a number above 0', line); continue }
      const kcal = parseNumber(get('kcal')) ?? 0
      const protein = parseNumber(get('protein_g')) ?? 0
      const maxKcal = unit === 'each' ? 5000 : 1000
      const maxProtein = unit === 'each' ? 500 : 100
      if (Number.isNaN(kcal) || Number.isNaN(protein) || kcal < 0 || kcal > maxKcal || protein < 0 || protein > maxProtein) {
        problems.add('calories or protein is not a sensible number', line)
        continue
      }
      row = { name: ingredient, amount, unit, kcal, protein }
    } else if (get('amount')) {
      problems.add('an amount with no ingredient', line)
      continue
    }

    const key = `${kind}|${name.toLowerCase()}`
    let meal = byKey.get(key)
    if (!meal) {
      meal = { kind, name, servings: servings ?? 1, method: '', link: null, ingredients: [] }
      byKey.set(key, meal)
    }
    // Details repeat on every row; the first one that has them is used
    if (!meal.method && get('method')) meal.method = get('method').slice(0, 10000)
    if (!meal.link) meal.link = webLink(get('link').slice(0, 500))
    if (row) {
      if (meal.ingredients.length >= MAX_MEAL_INGREDIENTS) { problems.add(`more than ${MAX_MEAL_INGREDIENTS} ingredients in one meal`, line); continue }
      meal.ingredients.push(row)
    }
  }
  return { records: [...byKey.values()], warnings: problems.list(table.notes) }
}

// ── Year in review from other services ────────────────────────────────────────
// One row per value: year, service, field, value. A field of lines (top artists) holds one per line in its cell.

export interface ReviewRecord { year: number; service: string; values: ServiceValues }

export function parseYearReview(text: string): Parsed<ReviewRecord> {
  const problems = new Problems()
  const table = readTable('year_in_review', text)
  const groups = new Map<string, { year: number; service: string; input: Record<string, string>; line: number }>()
  for (const { line, get } of table.rows) {
    const year = Number(get('year'))
    if (!Number.isInteger(year) || year < 2000 || year > 2100) { problems.add('year is not a year such as 2025', line); continue }
    const service = SERVICES.find((s) => s.key === get('service').toLowerCase() || s.label.toLowerCase() === get('service').toLowerCase())
    if (!service) { problems.add(`service is not one of ${SERVICES.map((s) => s.key).join(', ')}`, line); continue }
    const field = service.fields.find((f) => f.key === get('field').toLowerCase() || f.label.toLowerCase() === get('field').toLowerCase())
    if (!field) { problems.add(`field is not one of this service's fields`, line); continue }
    const key = `${year}|${service.key}`
    const g = groups.get(key) ?? { year, service: service.key, input: {}, line }
    g.input[field.key] = get('value')
    groups.set(key, g)
  }
  const records: ReviewRecord[] = []
  const warnings = problems.list(table.notes)
  for (const g of groups.values()) {
    const def = SERVICES.find((s) => s.key === g.service)!
    const values = cleanValues(def, g.input)
    if (typeof values === 'string') { warnings.push(`${def.label} ${g.year} skipped: ${values} (row ${g.line})`); continue }
    if (Object.keys(values).length) records.push({ year: g.year, service: g.service, values })
  }
  return { records, warnings }
}
