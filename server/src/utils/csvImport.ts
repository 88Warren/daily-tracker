// Standard CSV formats, one per habit. The export writes these same files, so anything exported can be imported.
// Parsers here are pure: they turn CSV text into records plus warnings, with no DB access.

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
] as const
export type ImportKind = (typeof IMPORT_KINDS)[number]

// The header row each kind needs. Optional columns are marked with "?".
export const KIND_COLUMNS: Record<ImportKind, string[]> = {
  running_walking: ['date', 'type', 'miles'],
  books: ['title', 'author?', 'finish_date?', 'format?'],
  drink_free_days: ['date'],
  drinks: ['date', 'units'],
  body_metrics: ['date', 'weight_kg?', 'body_fat_pct?'],
  parkruns: ['date', 'type', 'event', 'time?'],
  weights_sessions: ['date'],
  workout_sets: ['date', 'exercise', 'kg?', 'reps'],
}

// Kinds whose value columns are all optional still need at least one of them
const AT_LEAST_ONE: Partial<Record<ImportKind, string[]>> = {
  body_metrics: ['weight_kg', 'body_fat_pct'],
}

// Header names are matched after lower-casing and dropping spaces, underscores and brackets,
// so "Weight (kg)", "weight_kg" and "Weight" all mean the same column.
const ALIASES: Record<string, string[]> = {
  date: ['date'],
  type: ['type'],
  miles: ['miles', 'distancemiles', 'distance'],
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

/** 2026-06-29, or day first: 29/06/2026, 29/06/26, 29.06.2026, 29-06-2026. */
export function parseDate(raw: string): string | null {
  const s = raw.trim()
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) return validIso(Number(m[1]), Number(m[2]), Number(m[3]))
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/)
  if (m) return validIso(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[2]), Number(m[1]))
  return null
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

export class ColumnError extends Error {}

/** Finds each column of the kind in the header row. Throws ColumnError when a required one is missing. */
function readTable(kind: ImportKind, text: string): { rows: Array<{ line: number; get: (col: string) => string }> } {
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
    throw new ColumnError(`This file needs the columns ${KIND_COLUMNS[kind].map((c) => c.replace('?', '')).join(', ')}. Missing: ${missing.join(', ')}. Found: ${found}.`)
  }
  return {
    rows: table.slice(1).map((cells, i) => ({
      line: i + 2,
      get: (col: string) => (index[col] === undefined ? '' : cleanCell(cells[index[col]])),
    })),
  }
}

/** Collects row problems and reports them as one warning per problem, listing the rows. */
class Problems {
  private byReason = new Map<string, number[]>()
  add(reason: string, line: number) {
    const list = this.byReason.get(reason) ?? []
    list.push(line)
    this.byReason.set(reason, list)
  }
  list(): string[] {
    return [...this.byReason].map(([reason, lines]) => {
      const shown = lines.slice(0, 10).join(', ') + (lines.length > 10 ? ` and ${lines.length - 10} more` : '')
      return `${lines.length} row(s) skipped, ${reason} (row ${shown})`
    })
  }
}

/** Reads the date column; records a problem and returns null when it is missing or unreadable. */
function needDate(get: (c: string) => string, line: number, problems: Problems): string | null {
  const raw = get('date')
  const date = parseDate(raw)
  if (!date) problems.add(raw ? `unreadable date (use YYYY-MM-DD or DD/MM/YYYY)` : 'no date', line)
  return date
}

// ── Kinds ─────────────────────────────────────────────────────────────────────
export interface ActivityRow { date: string; type: string; km: number }
export interface BookRow { title: string; author: string | null; finished_at: string | null; format: 'Book' | 'Audiobook' }
export interface DrinkRow { date: string; units: number }
export interface MetricRow { date: string; weight_kg: number | null; body_fat_pct: number | null }
export interface ParkrunRow { date: string; kind: 'trelai' | 'tourist'; event: string; time: string | null }
export interface SetRow { date: string; exercise: string; kg: number | null; reps: number }

function titleCase(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()
}

export function parseRunningWalking(text: string): Parsed<ActivityRow> {
  const records: ActivityRow[] = []
  const problems = new Problems()
  for (const { line, get } of readTable('running_walking', text).rows) {
    const date = needDate(get, line, problems)
    if (!date) continue
    const rawType = get('type').toLowerCase()
    const type = /^run/.test(rawType) ? 'Run' : /^walk/.test(rawType) ? 'Walk' : rawType ? titleCase(rawType) : ''
    if (!type) { problems.add('no type (use Run or Walk)', line); continue }
    const miles = parseNumber(get('miles'))
    if (miles === null || !Number.isFinite(miles) || miles <= 0) { problems.add('miles is not a number above 0', line); continue }
    records.push({ date, type, km: Math.round(miles * KM_PER_MILE * 1000) / 1000 })
  }
  return { records, warnings: problems.list() }
}

export function parseBooks(text: string): Parsed<BookRow> {
  const records: BookRow[] = []
  const problems = new Problems()
  const seen = new Set<string>()
  for (const { line, get } of readTable('books', text).rows) {
    const title = get('title')
    if (!title) { problems.add('no title', line); continue }
    const rawFormat = get('format').toLowerCase()
    if (rawFormat && !/^(book|audio ?book)s?$/.test(rawFormat)) { problems.add('format must be Book or Audiobook', line); continue }
    const format = rawFormat.startsWith('audio') ? 'Audiobook' : 'Book'
    const rawFinish = get('finish_date')
    const finished_at = rawFinish ? parseDate(rawFinish) : null
    if (rawFinish && !finished_at) { problems.add('unreadable finish date (use YYYY-MM-DD or DD/MM/YYYY)', line); continue }
    const key = `${title.toLowerCase()}|${format}`
    if (seen.has(key)) { problems.add('the same title is in the file twice', line); continue }
    seen.add(key)
    records.push({ title, author: get('author') || null, finished_at, format })
  }
  return { records, warnings: problems.list() }
}

/** Drink-free days and weights sessions: one date per row. */
export function parseDates(kind: 'drink_free_days' | 'weights_sessions', text: string): Parsed<string> {
  const records = new Set<string>()
  const problems = new Problems()
  for (const { line, get } of readTable(kind, text).rows) {
    const date = needDate(get, line, problems)
    if (date) records.add(date)
  }
  return { records: [...records].sort(), warnings: problems.list() }
}

export function parseDrinks(text: string): Parsed<DrinkRow> {
  const records: DrinkRow[] = []
  const problems = new Problems()
  for (const { line, get } of readTable('drinks', text).rows) {
    const date = needDate(get, line, problems)
    if (!date) continue
    const units = parseNumber(get('units'))
    if (units === null || !Number.isFinite(units) || units <= 0) { problems.add('units is not a number above 0', line); continue }
    records.push({ date, units })
  }
  return { records, warnings: problems.list() }
}

export function parseBodyMetrics(text: string): Parsed<MetricRow> {
  const records: MetricRow[] = []
  const problems = new Problems()
  const seen = new Set<string>()
  for (const { line, get } of readTable('body_metrics', text).rows) {
    const date = needDate(get, line, problems)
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
  return { records, warnings: problems.list() }
}

export function parseParkruns(text: string): Parsed<ParkrunRow> {
  const records: ParkrunRow[] = []
  const problems = new Problems()
  for (const { line, get } of readTable('parkruns', text).rows) {
    const date = needDate(get, line, problems)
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
  return { records, warnings: problems.list() }
}

export function parseWorkoutSets(text: string): Parsed<SetRow> {
  const records: SetRow[] = []
  const problems = new Problems()
  for (const { line, get } of readTable('workout_sets', text).rows) {
    const date = needDate(get, line, problems)
    if (!date) continue
    const exercise = get('exercise')
    if (!exercise) { problems.add('no exercise', line); continue }
    const kg = parseNumber(get('kg'))
    if (Number.isNaN(kg) || (kg !== null && kg < 0)) { problems.add('kg is not a number (leave it blank for bodyweight)', line); continue }
    const reps = parseNumber(get('reps'))
    if (reps === null || !Number.isInteger(reps) || reps <= 0) { problems.add('reps is not a whole number above 0', line); continue }
    records.push({ date, exercise, kg, reps })
  }
  return { records, warnings: problems.list() }
}
