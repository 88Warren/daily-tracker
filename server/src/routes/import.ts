import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'
import { parseHelloHabit, parseDrinkaware, parseBooks, parseBooksCsv, parseParkrun } from '../utils/importParsers'
import { readXlsxRows } from '../utils/xlsx'
import { parseWorkoutTable } from '../utils/importWorkouts'

const router = Router()

const SOURCES = ['hellohabit', 'drinkaware', 'books', 'parkrun', 'workouts'] as const
type Source = (typeof SOURCES)[number]

function range(dates: string[]): { first: string | null; last: string | null } {
  if (dates.length === 0) return { first: null, last: null }
  const sorted = [...dates].sort()
  return { first: sorted[0], last: sorted[sorted.length - 1] }
}

// POST /api/import/:source — body { text, dryRun? }
// dryRun parses and reports what would happen without writing anything.
// Re-importing the same file is safe: file-created rows are replaced, not duplicated.
router.post('/:source', (req: Request, res: Response) => {
  const source = String(req.params.source) as Source
  if (!SOURCES.includes(source)) {
    res.status(404).json({ error: `Unknown source. Use one of: ${SOURCES.join(', ')}` })
    return
  }
  const body = req.body as { text?: unknown; data?: unknown }
  const text = body?.text
  if (source === 'parkrun') {
    if (typeof body?.data !== 'string' || !body.data) {
      res.status(400).json({ error: 'data (base64 .xlsx) is required' })
      return
    }
  } else if (typeof text !== 'string' || !text.trim()) {
    res.status(400).json({ error: 'text is required' })
    return
  }
  const dryRun = (req.body as { dryRun?: boolean }).dryRun === true
  const db = getDb()

  if (source === 'parkrun') {
    let rows: string[][]
    try {
      rows = readXlsxRows(Buffer.from(body.data as string, 'base64'))
    } catch {
      res.status(400).json({ error: 'Could not read that file. Upload the .xlsx spreadsheet.' })
      return
    }
    const { results, warnings } = parseParkrun(rows)
    const summary = {
      source,
      counts: {
        trelai_parkruns: results.filter((r) => r.key === 'trelai_parkrun').length,
        tourist_parkruns: results.filter((r) => r.key === 'tourist_parkrun').length,
      },
      ...range(results.map((r) => r.date)),
      warnings,
    }
    if (!dryRun && results.length > 0) {
      const { first, last } = range(results.map((r) => r.date))
      db.transaction(() => {
        db.prepare("DELETE FROM goal_entries WHERE note LIKE 'import:parkrun%' AND date >= ? AND date <= ?").run(first, last)
        const ins = db.prepare('INSERT INTO goal_entries (date, year, goal_key, value, note) VALUES (?, ?, ?, 1, ?)')
        for (const r of results) {
          ins.run(r.date, Number(r.date.slice(0, 4)), r.key, `import:parkrun | ${r.event}${r.time ? ' | ' + r.time : ''}`)
        }
      })()
    }
    res.json({ ...summary, saved: !dryRun && results.length > 0 })
    return
  }
  const textIn = text as string

  if (source === 'workouts') {
    const yearIn = Number((req.body as { year?: unknown }).year)
    const year = Number.isInteger(yearIn) && yearIn >= 2000 && yearIn <= 2100 ? yearIn : new Date().getFullYear()
    const parsed = parseWorkoutTable(textIn, year)
    const warnings = [...parsed.warnings]
    // Saved (locked) days are never changed by an import
    const locked = new Set(
      (db.prepare('SELECT date FROM workout_days WHERE confirmed_at IS NOT NULL').all() as Array<{ date: string }>).map((r) => r.date),
    )
    const lockedHit = [...new Set(parsed.sets.filter((s) => locked.has(s.date)).map((s) => s.date))]
    if (lockedHit.length) warnings.push(`Skipped saved days: ${lockedHit.join(', ')}`)
    const sets = parsed.sets.filter((s) => !locked.has(s.date))
    const dates = [...new Set(sets.map((s) => s.date))]
    const summary = {
      source,
      counts: {
        workout_days: dates.length,
        sets: sets.length,
        exercises: new Set(sets.map((s) => s.exercise)).size,
      },
      ...range(dates),
      warnings,
      preview: parsed.preview.filter((line) => !lockedHit.some((d) => line.startsWith(d))),
    }
    if (!dryRun && sets.length > 0) {
      const tag = 'import:notes'
      const { first, last } = range(dates)
      db.transaction(() => {
        db.prepare('DELETE FROM workout_sets WHERE source = ? AND date >= ? AND date <= ?').run(tag, first, last)
        const ins = db.prepare('INSERT INTO workout_sets (date, exercise, kg, reps, single_leg, source) VALUES (?, ?, ?, ?, ?, ?)')
        for (const s of sets) ins.run(s.date, s.exercise, s.kg, s.reps, s.single_leg ? 1 : 0, tag)
      })()
    }
    res.json({ ...summary, saved: !dryRun && sets.length > 0 })
    return
  }

  if (source === 'hellohabit') {
    const { data, warnings } = parseHelloHabit(textIn)
    const dates = [...data.activities.map((a) => a.date), ...data.weightsDays]
    const summary = {
      source,
      counts: {
        walks: data.activities.filter((a) => a.type === 'Walk').length,
        runs: data.activities.filter((a) => a.type === 'Run').length,
        weights_sessions: data.weightsDays.length,
      },
      ...range(dates),
      warnings,
    }
    if (!dryRun && dates.length > 0) {
      const tag = 'import:hellohabit'
      const { first, last } = range(dates)
      db.transaction(() => {
        db.prepare('DELETE FROM activity_entries WHERE source = ? AND date >= ? AND date <= ?').run(tag, first, last)
        const ins = db.prepare('INSERT INTO activity_entries (date, type, km, minutes, source) VALUES (?, ?, ?, 0, ?)')
        for (const a of data.activities) ins.run(a.date, a.type, a.km, tag)
        const habit = db.prepare(`
          INSERT INTO habit_logs (date, habit_key, value) VALUES (?, 'weights_session', 1)
          ON CONFLICT(date, habit_key) DO UPDATE SET value = 1
        `)
        for (const d of data.weightsDays) habit.run(d)
      })()
    }
    res.json({ ...summary, saved: !dryRun && dates.length > 0 })
    return
  }

  if (source === 'drinkaware') {
    const { data, warnings } = parseDrinkaware(textIn)
    const dates = [...data.units.map((u) => u.date), ...data.drinkFreeDays]
    const summary = {
      source,
      counts: {
        drinking_days: data.units.length,
        total_units: Math.round(data.units.reduce((s, u) => s + u.units, 0) * 10) / 10,
        drink_free_days: data.drinkFreeDays.length,
      },
      ...range(dates),
      warnings,
    }
    if (!dryRun && dates.length > 0) {
      const tag = 'import:drinkaware'
      const { first, last } = range(dates)
      db.transaction(() => {
        db.prepare('DELETE FROM drink_entries WHERE source = ? AND date >= ? AND date <= ?').run(tag, first, last)
        const ins = db.prepare("INSERT INTO drink_entries (date, name, ml, abv, units, source) VALUES (?, 'Drinkaware import', 0, 0, ?, ?)")
        for (const u of data.units) ins.run(u.date, u.units, tag)
        const free = db.prepare(`
          INSERT INTO habit_logs (date, habit_key, value) VALUES (?, 'drink_free', 1)
          ON CONFLICT(date, habit_key) DO UPDATE SET value = 1
        `)
        for (const d of data.drinkFreeDays) free.run(d)
        // A day the file says had drinks must not stay marked drink-free
        const clear = db.prepare("UPDATE habit_logs SET value = 0 WHERE date = ? AND habit_key = 'drink_free'")
        for (const u of data.units) clear.run(u.date)
      })()
    }
    res.json({ ...summary, saved: !dryRun && dates.length > 0 })
    return
  }

  // books
  // A CSV file (Year,Month,Title,Author) says nothing about its format, so the client sends it
  const csvFormat = (req.body as { format?: string }).format === 'Audiobook' ? 'Audiobook' : 'Book'
  const isCsv = /^\uFEFF?\s*year\s*,/i.test(textIn)
  const { records, warnings } = isCsv ? parseBooksCsv(textIn, csvFormat) : parseBooks(textIn)
  const exists = db.prepare('SELECT 1 FROM books WHERE title = ? COLLATE NOCASE AND format = ?')
  const fresh = records.filter((b) => !exists.get(b.title, b.format))
  const summary = {
    source,
    counts: {
      books: fresh.filter((b) => b.format === 'Book').length,
      audiobooks: fresh.filter((b) => b.format === 'Audiobook').length,
      already_in_app: records.length - fresh.length,
    },
    ...range(fresh.map((b) => b.finished_at)),
    warnings,
  }
  if (!dryRun && fresh.length > 0) {
    db.transaction(() => {
      let order = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM books').get() as { m: number }).m
      const ins = db.prepare(`
        INSERT INTO books (title, author, format, status, finished_at, sort_order)
        VALUES (?, ?, ?, 'Finished', ?, ?)
      `)
      for (const b of fresh) ins.run(b.title, b.author, b.format, b.finished_at, ++order)
    })()
  }
  res.json({ ...summary, saved: !dryRun && fresh.length > 0 })
})

export default router
