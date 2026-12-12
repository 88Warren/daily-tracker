// Parses a workout progress table copied from Microsoft Notes (tab-separated).
//
// Layout: label | Exercise A | Exercise B | Reps | Starting weight | one column per week (e.g. 17.08)
// A cell holds one number per set ("30 35 40 42.5"). Rules, in order of precedence:
//   - empty or "-"            not done, skipped
//   - "A"/"B" prefix          exercise A or B; A when not stated
//   - "x 3"                   repeat the previous weight (22.5 x 3 = three sets of 22.5)
//   - a single weight         all of the exercise's target sets at that weight
//   - "done"                  same weight as the last time
//   - "D and S done"          double and single both done at the last weights
//   - BW                      bodyweight
//   - a run of digits (6654)  reps per set, for failure exercises
// Anything not understood is reported as a warning and skipped, never guessed.

export interface WorkoutSetRow {
  date: string
  exercise: string
  kg: number | null
  reps: number
  single_leg: boolean
}

export interface WorkoutParse {
  sets: WorkoutSetRow[]
  warnings: string[]
  preview: string[]
}

// Names in the table that differ from the names used in the app
const ALIASES: Record<string, string> = {
  'pendley row': 'Pendlay Row',
  'hip thrust': 'BB Hip Thrust',
  'weighted decline sit ups': 'Weighted Decline Sit Ups',
  'v bar pushdowns': 'V Bar Pushdowns',
  'landmine row': 'Landmine Row',
}

function cleanName(raw: string): string {
  const t = raw.trim().replace(/\s+/g, ' ')
  return ALIASES[t.toLowerCase()] ?? t
}

function isBlank(s: string | undefined): boolean {
  const t = (s ?? '').trim()
  return t === '' || /^-+$/.test(t)
}

function isoDate(year: number, dayMonth: string): string | null {
  const m = dayMonth.trim().match(/^(\d{1,2})\.(\d{1,2})$/)
  if (!m) return null
  const d = Number(m[1])
  const mo = Number(m[2])
  const dt = new Date(Date.UTC(year, mo - 1, d))
  if (dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null
  return dt.toISOString().slice(0, 10)
}

function parseReps(raw: string): { sets: number; reps: number } {
  const t = raw.trim()
  const m = t.match(/^(\d+)\s*x\s*(\d+)/i)
  if (m) return { sets: Number(m[1]), reps: Number(m[2]) }
  const f = t.match(/^(\d+)\s*x\s*failure/i)
  if (f) return { sets: Number(f[1]), reps: 0 }
  return { sets: 3, reps: 10 }
}

interface ExerciseBlock {
  nameA: string
  nameB: string
  sets: number
  reps: number
  start: string
  // column index -> cells found down the rows of that column
  cells: Map<number, string[]>
}

function firstNumber(s: string): number | null {
  const m = s.match(/\d+(\.\d+)?/)
  return m ? Number(m[0]) : null
}

function startWeights(start: string): { a: number | null; b: number | null; double: number | null; single: number | null } {
  const a = start.match(/\bA\s*-\s*(\d+(\.\d+)?)/i)
  const b = start.match(/\bB\s*-\s*(\d+(\.\d+)?)/i)
  const dbl = start.match(/double\s*(\d+(\.\d+)?)/i)
  const sgl = start.match(/single\s*(\d+(\.\d+)?)/i)
  const repsOnly = /reps/i.test(start) // "8/10 reps" is a rep target, not a weight
  return {
    a: a ? Number(a[1]) : repsOnly ? null : firstNumber(start),
    b: b ? Number(b[1]) : null,
    double: dbl ? Number(dbl[1]) : null,
    single: sgl ? Number(sgl[1]) : null,
  }
}

export function parseWorkoutTable(text: string, year: number): WorkoutParse {
  const warnings: string[] = []
  const sets: WorkoutSetRow[] = []
  const preview: string[] = []
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.split('\t'))

  const hIdx = lines.findIndex((r) => r.some((c) => /^exercise a$/i.test(c.trim())))
  if (hIdx < 0) {
    return { sets, preview, warnings: ['No "Exercise A" header row found. Copy the whole table including its header row.'] }
  }
  const header = lines[hIdx]
  const dateCols = new Map<number, string>()
  header.forEach((c, i) => {
    const d = isoDate(year, c)
    if (d) dateCols.set(i, d)
  })
  if (dateCols.size === 0) {
    return { sets, preview, warnings: ['No date columns found (expected headings like 17.08).'] }
  }

  // Group rows into exercises; continuation rows (no exercise name) extend the one above
  const blocks: ExerciseBlock[] = []
  for (const r of lines.slice(hIdx + 1)) {
    const nameA = (r[1] ?? '').trim()
    const hasName = nameA !== '' && !/^-+$/.test(nameA)
    let block: ExerciseBlock | undefined
    if (hasName) {
      const { sets: s, reps } = parseReps(r[3] ?? '')
      block = {
        nameA: cleanName(nameA),
        nameB: isBlank(r[2]) ? '' : cleanName(r[2]),
        sets: s,
        reps,
        start: (r[4] ?? '').trim(),
        cells: new Map(),
      }
      blocks.push(block)
    } else {
      block = blocks[blocks.length - 1]
      if (!block) continue
    }
    for (const [col] of dateCols) {
      const cell = (r[col] ?? '').trim()
      if (cell === '' ) continue
      block.cells.set(col, [...(block.cells.get(col) ?? []), cell])
    }
  }

  const cols = [...dateCols.keys()].sort((a, b) => a - b)

  for (const b of blocks) {
    const sw = startWeights(b.start)
    const hasDoubleSingle = /double/i.test(b.start) && /single/i.test(b.start)
    const last = new Map<string, number | null>()
    const key = (v: 'A' | 'B', single: boolean) => `${v}|${single}`
    const lastFor = (v: 'A' | 'B', single: boolean): number | null | undefined => {
      if (last.has(key(v, single))) return last.get(key(v, single))
      if (single && sw.single !== null) return sw.single
      if (!single && sw.double !== null) return sw.double
      return v === 'A' ? sw.a ?? undefined : sw.b ?? undefined
    }

    for (const col of cols) {
      const date = dateCols.get(col)!
      const cellList = b.cells.get(col) ?? []
      let prevUnclear = false
      cellList.forEach((cell, cellIdx) => {
        const where = `${date} ${b.nameA}`
        if (isBlank(cell)) return
        // Rep-count cells (6654): extra rows under them are assistance notes, not more sets
        if (cellIdx > 0 && /^\d{3,}(?=\s|$)/.test(cellList[0].trim())) return
        if (prevUnclear) {
          warnings.push(`${where}: "${cell}" follows text that was not understood, skipped`)
          return
        }
        const singleCell = hasDoubleSingle && cellIdx > 0

        const emit = (variant: 'A' | 'B', weights: Array<number | null>, repsList: number[] | null, single: boolean) => {
          let name = variant === 'B' ? b.nameB : b.nameA
          if (variant === 'B' && !name) {
            warnings.push(`${where}: used "B" but there is no exercise B, logged as ${b.nameA}`)
            name = b.nameA
          }
          const n = repsList ? repsList.length : weights.length
          for (let i = 0; i < n; i++) {
            const kg = weights.length === 1 ? weights[0] : weights[i] ?? null
            sets.push({ date, exercise: name, kg, reps: repsList ? repsList[i] : b.reps, single_leg: single })
          }
          const lastKg = weights[weights.length - 1]
          if (lastKg !== undefined) last.set(key(variant, single), lastKg)
          const shown = repsList
            ? `${weights[0] === null ? 'BW' : weights[0] + ' kg'} × ${repsList.join(', ')}`
            : `${weights.map((w) => (w === null ? 'BW' : w)).join(', ')} kg × ${b.reps}`
          preview.push(`${date} · ${name}${single ? ' (single leg)' : ''}: ${shown}`)
        }

        // D and S done: double and single both completed at their last weights
        if (/\bd\s*(and|&)\s*s\b/i.test(cell)) {
          const dbl = lastFor('A', false)
          const sgl = lastFor('A', true)
          if (dbl === undefined || sgl === undefined) {
            warnings.push(`${where}: "${cell}" but no earlier weights to repeat`)
            return
          }
          emit('A', Array(b.sets).fill(dbl), null, false)
          emit('A', Array(b.sets).fill(sgl), null, true)
          return
        }

        // Split letters from numbers: "B30" -> "B 30", "20KB" -> "20 KB"
        const norm = cell.replace(/([A-Za-z])(\d)/g, '$1 $2').replace(/(\d)([A-Za-z])/g, '$1 $2')
        const tokens = norm.split(/\s+/).filter(Boolean)

        const perVariant: Record<'A' | 'B', Array<number | null>> = { A: [], B: [] }
        const repsRuns: Record<'A' | 'B', number[] | null> = { A: null, B: null }
        const explicitRepeat: Record<'A' | 'B', boolean> = { A: false, B: false }
        let variant: 'A' | 'B' = 'A'
        let sawDone = false
        let bad: string | null = null

        for (let i = 0; i < tokens.length && !bad; i++) {
          const t = tokens[i]
          if (/^[AB]$/.test(t)) { variant = t as 'A' | 'B'; continue }
          if (/^(with|dropset|drop)$/i.test(t)) break // anything after is a drop-set note
          if (/^done$/i.test(t)) { sawDone = true; continue }
          if (/^bw$/i.test(t)) { perVariant[variant].push(null); continue }
          if (/^x$/i.test(t)) {
            const n = Number(tokens[i + 1])
            const w = perVariant[variant]
            if (!Number.isFinite(n) || n < 2 || n > 8 || w.length === 0) { bad = 'unclear "x" in cell'; break }
            const prev = w[w.length - 1]
            for (let k = 1; k < n; k++) w.push(prev)
            explicitRepeat[variant] = true
            i++
            continue
          }
          if (/^\d+\/\d+$/.test(t)) {
            perVariant[variant].push(Number(t.split('/')[0]))
            const w = `${where}: "${t}" read as ${t.split('/')[0]} (first number)`
            if (!warnings.includes(w)) warnings.push(w)
            continue
          }
          if (/^\d+(\.\d+)?$/.test(t)) {
            const v = Number(t)
            if (/^\d{3,}$/.test(t) && v >= 300) {
              // 6654 = reps per set (failure exercises, bodyweight or fixed weight)
              const reps = t.split('').map(Number)
              repsRuns[variant] = reps
              const known = lastFor(variant, false)
              perVariant[variant] = [known === undefined ? null : known]
              continue
            }
            if (/^\d{4,}/.test(t) || v >= 300) { bad = `"${t}" looks like numbers run together`; break }
            perVariant[variant].push(v)
            continue
          }
          // equipment/notes (BB, DB, M, KB, Seated, technogym, kg...) are ignored
        }

        if (bad) { warnings.push(`${where}: ${bad} in "${cell}", skipped`); return }

        const variants = (['A', 'B'] as const).filter((v) => perVariant[v].length > 0 || repsRuns[v])
        if (variants.length === 0) {
          if (sawDone) {
            const w = lastFor('A', singleCell)
            if (w === undefined) { warnings.push(`${where}: "${cell}" but no earlier weight to repeat`); return }
            emit('A', Array(b.sets).fill(w), null, singleCell)
          } else {
            warnings.push(`${where}: no weight found in "${cell}", skipped`)
            prevUnclear = true
          }
          return
        }
        for (const v of variants) {
          let w = perVariant[v]
          if (!repsRuns[v] && w.length === 1 && !explicitRepeat[v]) w = Array(b.sets).fill(w[0])
          emit(v, w, repsRuns[v], singleCell)
        }
      })
    }
  }

  return { sets, warnings, preview }
}
