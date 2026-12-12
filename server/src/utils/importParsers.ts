// Parsers for past-data files. Each returns plain records plus warnings, with no DB access.

export interface ParseResult<T> {
  records: T[]
  warnings: string[]
}

const KM_PER_MILE = 1.609344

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

function validIso(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return dt.toISOString().slice(0, 10)
}

/** 08/12/2026 (day first) */
export function parseDayFirst(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/)
  if (!m) return null
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])
  return validIso(year, Number(m[2]), Number(m[1]))
}

/** 12/8/26 0:00 or 12/8/2026 (month first, 2- or 4-digit year) */
export function parseMonthFirst(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/)
  if (!m) return null
  let y = Number(m[3])
  if (y < 100) y += 2000
  return validIso(y, Number(m[1]), Number(m[2]))
}

function col(header: string[], test: RegExp): number {
  return header.findIndex((h) => test.test(h.trim()))
}

function num(v: string | undefined): number {
  const n = parseFloat((v ?? '').trim())
  return Number.isFinite(n) ? n : 0
}

// ── Hello Habit ───────────────────────────────────────────────────────────────

export interface HelloHabitData {
  activities: Array<{ date: string; type: 'Run' | 'Walk'; km: number }>
  weightsDays: string[]
}

export function parseHelloHabit(text: string): { data: HelloHabitData; warnings: string[] } {
  const rows = parseCsv(text)
  const warnings: string[] = []
  const data: HelloHabitData = { activities: [], weightsDays: [] }
  if (rows.length < 2) return { warnings: ['No rows found'], data }
  const header = rows[0]
  const iDate = col(header, /^date$/i)
  const iWalk = col(header, /walk/i)
  const iRun = col(header, /run/i)
  const iLift = col(header, /lift|weights/i)
  if (iDate < 0) return { warnings: ['No "Date" column found. Is this the Hello Habit export?'], data }
  if (iWalk < 0 && iRun < 0 && iLift < 0) warnings.push('No walking, run or lift columns found')
  let badDates = 0
  for (const r of rows.slice(1)) {
    const date = parseDayFirst(r[iDate] ?? '')
    if (!date) { badDates++; continue }
    const walk = iWalk >= 0 ? num(r[iWalk]) : 0
    const run = iRun >= 0 ? num(r[iRun]) : 0
    if (walk > 0) data.activities.push({ date, type: 'Walk', km: Math.round(walk * KM_PER_MILE * 1000) / 1000 })
    if (run > 0) data.activities.push({ date, type: 'Run', km: Math.round(run * KM_PER_MILE * 1000) / 1000 })
    if (iLift >= 0 && num(r[iLift]) >= 1) data.weightsDays.push(date)
  }
  if (badDates) warnings.push(`${badDates} row(s) skipped: unreadable date`)
  return { warnings, data }
}

// ── Drinkaware daily summary ─────────────────────────────────────────────────

export interface DrinkawareData {
  units: Array<{ date: string; units: number }>
  drinkFreeDays: string[]
}

export function parseDrinkaware(text: string): { data: DrinkawareData; warnings: string[] } {
  const rows = parseCsv(text)
  const warnings: string[] = []
  const data: DrinkawareData = { units: [], drinkFreeDays: [] }
  // The export has several tables; find the row that looks like the daily summary header
  const hIdx = rows.findIndex((r) => r.some((c) => /^SummaryDate$/i.test(c.trim())))
  if (hIdx < 0) {
    return { warnings: ['No "SummaryDate" column found. Use the DrinkSummary file.'], data }
  }
  const header = rows[hIdx]
  const iDate = col(header, /^SummaryDate$/i)
  const iUnits = col(header, /^Units$/i)
  const iFree = col(header, /^DrinkFreeDay$/i)
  if (iUnits < 0) warnings.push('No "Units" column found')
  const seen = new Set<string>()
  let badDates = 0
  for (const r of rows.slice(hIdx + 1)) {
    if (r.length < header.length - 1) break // reached the next table
    const date = parseMonthFirst(r[iDate] ?? '')
    if (!date) { badDates++; continue }
    if (seen.has(date)) continue
    seen.add(date)
    const units = iUnits >= 0 ? num(r[iUnits]) : 0
    const free = iFree >= 0 ? /^true$/i.test((r[iFree] ?? '').trim()) : units === 0
    if (units > 0) data.units.push({ date, units: Math.round(units * 1000) / 1000 })
    if (free) data.drinkFreeDays.push(date)
  }
  if (badDates) warnings.push(`${badDates} row(s) skipped: unreadable date`)
  return { warnings, data }
}

// ── Reading list (Microsoft Notes) ───────────────────────────────────────────

export interface ImportedBook {
  title: string
  author: string | null
  format: 'Book' | 'Audiobook'
  finished_at: string
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
}

/**
 * A CSV with the columns Year, Month, Title, Author (one file per format). Month may be Jan, January or 1-12.
 * The format (Book or Audiobook) comes from which file it is, since the CSV does not say.
 */
export function parseBooksCsv(text: string, format: 'Book' | 'Audiobook'): ParseResult<ImportedBook> {
  const records: ImportedBook[] = []
  const warnings: string[] = []
  const rows = parseCsv(text)
  const hIdx = rows.findIndex((r) => r.some((c) => /^title$/i.test(c.trim())) && r.some((c) => /^year$/i.test(c.trim())))
  if (hIdx < 0) return { records, warnings: ['No "Year" and "Title" columns found. Is this the books CSV?'] }
  const header = rows[hIdx]
  const iYear = col(header, /^year$/i)
  const iMonth = col(header, /^month$/i)
  const iTitle = col(header, /^title$/i)
  const iAuthor = col(header, /^author$/i)
  const seen = new Set<string>()
  rows.slice(hIdx + 1).forEach((r, n) => {
    const line = hIdx + n + 2
    const title = (r[iTitle] ?? '').trim()
    const year = Number((r[iYear] ?? '').trim())
    if (!title) return
    if (!Number.isInteger(year) || year < 1900 || year > 2100) { warnings.push(`Row ${line}: no usable year for "${title.slice(0, 40)}", skipped`); return }
    const rawMonth = (iMonth >= 0 ? r[iMonth] ?? '' : '').trim()
    const month = /^\d{1,2}$/.test(rawMonth) ? Number(rawMonth) : MONTHS[rawMonth.slice(0, 3).toLowerCase()]
    if (!month || month < 1 || month > 12) { warnings.push(`Row ${line}: unknown month "${rawMonth}" for "${title.slice(0, 40)}", skipped`); return }
    const key = `${title.toLowerCase()}|${format}`
    if (seen.has(key)) warnings.push(`"${title.slice(0, 40)}" is listed more than once`)
    seen.add(key)
    const author = (iAuthor >= 0 ? r[iAuthor] ?? '' : '').trim()
    records.push({
      title: title.slice(0, 200),
      author: author ? author.slice(0, 200) : null,
      format,
      finished_at: `${year}-${String(month).padStart(2, '0')}-01`,
    })
  })
  return { records, warnings }
}

export function parseBooks(text: string): ParseResult<ImportedBook> {
  const records: ImportedBook[] = []
  const warnings: string[] = []
  let format: 'Book' | 'Audiobook' | null = null
  let year: number | null = null
  // Under a bare year heading ("2019") books have no month: they are dated 1 January of that year
  let monthless = false
  const push = (rest: string, finished_at: string) => {
    const cut = rest.lastIndexOf(' by ')
    const title = (cut > 0 ? rest.slice(0, cut) : rest).trim()
    const author = cut > 0 ? rest.slice(cut + 4).trim() : null
    records.push({
      title: title.slice(0, 200),
      author: author ? author.slice(0, 200) : null,
      format: format ?? 'Book',
      finished_at,
    })
  }
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const heading = line.match(/^(audio\s*books?|books?)\s+(\d{4})\b/i)
    if (heading) {
      format = /audio/i.test(heading[1]) ? 'Audiobook' : 'Book'
      year = Number(heading[2])
      monthless = false
      continue
    }
    const bareYear = line.match(/^(\d{4})$/)
    if (bareYear) {
      format = 'Book'
      year = Number(bareYear[1])
      monthless = true
      continue
    }
    if (monthless && year) {
      const rest = line.replace(/^\d+\.\s*/, '').trim()
      if (rest) push(rest, `${year}-01-01`)
      continue
    }
    const item = line.match(/^\d+\.\s*([A-Za-z]+)\.?\s*:\s*(.*)$/)
    if (!item) { warnings.push(`Not understood: "${line.slice(0, 60)}"`); continue }
    if (!format || !year) { warnings.push(`No "Books 2026"-style heading above: "${line.slice(0, 60)}"`); continue }
    const month = MONTHS[item[1].slice(0, 3).toLowerCase()]
    if (!month) { warnings.push(`Unknown month "${item[1]}": "${line.slice(0, 60)}"`); continue }
    const rest = item[2].trim()
    if (!rest) { warnings.push(`No title for ${item[1]} ${year}, skipped`); continue }
    push(rest, `${year}-${String(month).padStart(2, '0')}-01`)
  }
  return { records, warnings }
}

// ── Parkrun results (spreadsheet) ────────────────────────────────────────────

export interface ParkrunResult {
  date: string
  event: string
  run: string
  time: string // m:ss
  key: 'trelai_parkrun' | 'tourist_parkrun'
}

/** Excel day-serial (44136) to ISO date */
function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 80000) return null
  return new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000).toISOString().slice(0, 10)
}

function parkrunDate(raw: string): string | null {
  const t = raw.trim()
  if (/^\d+(\.\d+)?$/.test(t)) return excelSerialToIso(Number(t))
  return parseDayFirst(t)
}

/**
 * Times like 25:57 are stored by Excel as 25h57m (a fraction of a day), so
 * days * 1440 gives total seconds. Text times ("25:57" or "1:02:03") are also accepted.
 */
function parkrunTime(raw: string): string {
  const t = raw.trim()
  let seconds: number | null = null
  if (/^\d+(\.\d+)?$/.test(t)) seconds = Math.round(Number(t) * 1440)
  else {
    const parts = t.split(':').map(Number)
    if (parts.length === 2 && parts.every(Number.isFinite)) seconds = parts[0] * 60 + parts[1]
    else if (parts.length === 3 && parts.every(Number.isFinite)) seconds = parts[0] * 3600 + parts[1] * 60 + parts[2]
  }
  if (seconds === null) return ''
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function parseParkrun(rows: string[][]): { results: ParkrunResult[]; warnings: string[] } {
  const warnings: string[] = []
  const results: ParkrunResult[] = []
  const hIdx = rows.findIndex((r) => r.some((c) => /^event$/i.test(c.trim())) && r.some((c) => /^date$/i.test(c.trim())))
  if (hIdx < 0) return { results, warnings: ['No "Event" and "Date" columns found. Is this the parkrun spreadsheet?'] }
  const header = rows[hIdx]
  const iEvent = col(header, /^event$/i)
  const iDate = col(header, /^date$/i)
  const iRun = col(header, /^run number$/i)
  const iTime = col(header, /^time$/i)
  let bad = 0
  for (const r of rows.slice(hIdx + 1)) {
    const event = (r[iEvent] ?? '').trim()
    if (!event) continue
    const date = parkrunDate(r[iDate] ?? '')
    if (!date) { bad++; continue }
    results.push({
      date,
      event,
      run: iRun >= 0 ? (r[iRun] ?? '').trim() : '',
      time: iTime >= 0 ? parkrunTime(r[iTime] ?? '') : '',
      key: /^trelai park$/i.test(event) ? 'trelai_parkrun' : 'tourist_parkrun',
    })
  }
  if (bad) warnings.push(`${bad} row(s) skipped: unreadable date`)

  // Trelai Park: every run counts. Anywhere else: only the first visit counts, repeats are not logged.
  results.sort((a, b) => a.date.localeCompare(b.date))
  const seen = new Set<string>()
  const kept: ParkrunResult[] = []
  let repeats = 0
  for (const r of results) {
    if (r.key === 'tourist_parkrun') {
      const k = r.event.toLowerCase()
      if (seen.has(k)) { repeats++; continue }
      seen.add(k)
    }
    kept.push(r)
  }
  if (repeats) warnings.push(`${repeats} repeat visit(s) to non-Trelai events not logged`)
  return { results: kept, warnings }
}
