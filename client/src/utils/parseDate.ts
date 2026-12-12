// Reads the many ways a date gets typed into notes and returns YYYY-MM-DD (what the database stores).
// UK order (day first) unless the numbers can only mean month first.

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
}

function toIso(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 1900 || year > 2100) return null
  const d = new Date(Date.UTC(year, month - 1, day))
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null
  return d.toISOString().slice(0, 10)
}

function fullYear(raw: string): number {
  const n = Number(raw)
  return raw.length <= 2 ? 2000 + n : n
}

function monthNumber(word: string): number | null {
  return MONTHS[word.slice(0, 3).toLowerCase()] ?? null
}

/**
 * Accepts, for example: 2026-06-29, 29/06/2026, 29/06/26, 29.06.26, 29-6-26, 29./06/26 (stray punctuation),
 * 29 Jun 2026, 29 June 26, 29th June 2026, Jun 29 2026, 06/29/26 (month first only when the day is above 12).
 */
export function parseFlexibleDate(raw: string): string | null {
  const cleaned = raw.trim().replace(/(\d)(st|nd|rd|th)\b/gi, '$1')
  const t = cleaned.split(/[^0-9A-Za-z]+/).filter(Boolean)
  if (t.length !== 3) return null
  const [a, b, c] = t
  const isNum = (s: string) => /^\d+$/.test(s)

  if (isNum(a) && isNum(b) && isNum(c)) {
    if (a.length === 4) return toIso(Number(a), Number(b), Number(c)) // year first
    if (c.length !== 2 && c.length !== 4) return null
    const year = fullYear(c)
    const first = Number(a)
    const second = Number(b)
    // Day first, unless that cannot be a month and the other way round can
    if (second > 12 && first <= 12) return toIso(year, first, second)
    return toIso(year, second, first)
  }
  // 29 Jun 2026
  if (isNum(a) && !isNum(b) && isNum(c) && monthNumber(b)) {
    if (c.length !== 2 && c.length !== 4) return null
    return toIso(fullYear(c), monthNumber(b)!, Number(a))
  }
  // Jun 29 2026
  if (!isNum(a) && isNum(b) && isNum(c) && monthNumber(a)) {
    if (c.length !== 2 && c.length !== 4) return null
    return toIso(fullYear(c), monthNumber(a)!, Number(b))
  }
  return null
}

/**
 * Reads a date from the start of a line of tokens. Returns the date and how many tokens it used
 * ("29 Jun 2026 weight 62" uses three, "29/06/26 weight 62" uses one).
 */
export function readLeadingDate(parts: string[]): { date: string; used: number } | null {
  const one = parseFlexibleDate(parts[0] ?? '')
  if (one) return { date: one, used: 1 }
  if (parts.length >= 3) {
    const three = parseFlexibleDate(parts.slice(0, 3).join(' '))
    if (three) return { date: three, used: 3 }
  }
  return null
}
