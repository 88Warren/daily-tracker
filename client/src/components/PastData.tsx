import React, { useState, useRef } from 'react'
import { Card } from './Card'
import { logMetric } from '../api/metrics'
import { addDrink } from '../api/drinks'
import { upsertLog } from '../api/logs'
import { addActivity } from '../api/activities'
import { addWorkoutSet } from '../api/workouts'
import { runImport } from '../api/imports'
import { readLeadingDate } from '../utils/parseDate'
import type { ImportSource, ImportSummary } from '../api/imports'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Mode = 'one' | 'paste' | 'import'
type EntryType = 'weight' | 'bodyfat' | 'alcohol' | 'drinkfree' | 'activity' | 'lift'
type ActivityKind = 'Run' | 'Walk' | 'Weights'

interface ParsedEntry {
  raw: string
  valid: boolean
  description: string
  save?: () => Promise<unknown>
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const today = () => new Date().toISOString().slice(0, 10)

// Distances are entered in miles and stored in km
const KM_PER_MILE = 1.609344

/** First number in some text ("67.9kg" -> 67.9, "19.5%" -> 19.5). */
function firstNumber(text: string): number | null {
  const m = text.match(/-?\d+(?:\.\d+)?/)
  return m ? parseFloat(m[0]) : null
}
function parseLine(line: string): ParsedEntry {
  const trimmed = line.trim()
  if (!trimmed) return { raw: line, valid: false, description: '(empty line)' }

  const tokens = trimmed.split(/\s+/)
  if (tokens.length < 2) return { raw: line, valid: false, description: 'Too few tokens' }
  // The date can be written many ways (29/06/26, 29.06.2026, 29 Jun 2026...); it is stored as YYYY-MM-DD
  const lead = readLeadingDate(tokens)
  if (!lead) return { raw: line, valid: false, description: `Unrecognised date: ${tokens.slice(0, 3).join(' ')}` }
  const date = lead.date
  const parts = [tokens[0], ...tokens.slice(lead.used)] // parts[0] stands in for the date
  if (parts.length < 2) return { raw: line, valid: false, description: 'Nothing after the date' }
  let typeRaw = parts[1].toLowerCase().replace(/[^a-z0-9%.-]/g, '')
  // "body fat 19.5" -> bodyfat; "67.9kg" / "19.5%" with no label -> weight / body fat
  if (typeRaw === 'body' && /^fat/i.test(parts[2] ?? '')) {
    parts.splice(2, 1)
    typeRaw = 'bodyfat'
  } else if (/^\d/.test(typeRaw)) {
    if (/kg|lb/i.test(parts[1])) { parts.splice(1, 0, 'weight'); typeRaw = 'weight' }
    else if (/%/.test(parts[1])) { parts.splice(1, 0, 'bf'); typeRaw = 'bf' }
  }
  const valueText = parts.slice(2).join(' ')
  // weight / wt
  if (typeRaw === 'weight' || typeRaw === 'wt' || typeRaw === 'bodyweight') {
    let kg = firstNumber(valueText)
    if (kg === null) return { raw: line, valid: false, description: 'Missing weight value' }
    if (/lb/i.test(valueText)) kg = Math.round(kg * 0.45359237 * 10) / 10
    if (kg < 20 || kg > 400) return { raw: line, valid: false, description: `Weight ${kg} kg does not look right` }
    return {
      raw: line,
      valid: true,
      description: `Weight ${kg} kg on ${date}`,
      save: () => logMetric({ date, weight_kg: kg }),
    }
  }
  // bodyfat / bf
  if (typeRaw === 'bodyfat' || typeRaw === 'bf' || typeRaw === 'fat') {
    const pct = firstNumber(valueText)
    if (pct === null) return { raw: line, valid: false, description: 'Missing body fat value' }
    if (pct < 2 || pct > 70) return { raw: line, valid: false, description: `Body fat ${pct}% does not look right` }
    return {
      raw: line,
      valid: true,
      description: `Body fat ${pct}% on ${date}`,
      save: () => logMetric({ date, body_fat_pct: pct }),
    }
  }

  // alcohol / units / drinks
  if (typeRaw === 'alcohol' || typeRaw === 'units' || typeRaw === 'drinks') {
    const u = parseFloat(parts[2])
    if (isNaN(u)) return { raw: line, valid: false, description: 'Missing units value' }
    return {
      raw: line,
      valid: true,
      description: `Alcohol ${u} units on ${date}`,
      save: () => addDrink({ date, name: 'Drinks', ml: 0, abv: 0, units: u }),
    }
  }

  // drinkfree / drink-free / af
  if (typeRaw === 'drinkfree' || typeRaw === 'drink-free' || typeRaw === 'af') {
    return {
      raw: line,
      valid: true,
      description: `Drink-free day on ${date}`,
      save: () => upsertLog({ date, habit_key: 'drink_free', value: 1 }),
    }
  }

  // run / walk
  if (typeRaw === 'run' || typeRaw === 'walk') {
    let km = 0
    let minutes = 0
    for (let i = 2; i < parts.length; i++) {
      // Distance is miles by default ("5.2", "5.2mi"); "5.2km" is also accepted. Stored in km.
      const kmMatch = parts[i].match(/^([\d.]+)km$/i)
      const miMatch = parts[i].match(/^([\d.]+)(mi|miles?)?$/i)
      const minMatch = parts[i].match(/^([\d.]+)min$/i)
      if (kmMatch) km = parseFloat(kmMatch[1])
      else if (minMatch) minutes = parseFloat(minMatch[1])
      else if (miMatch) km = parseFloat(miMatch[1]) * KM_PER_MILE
    }
    km = Math.round(km * 1000) / 1000
    const kind = typeRaw === 'run' ? 'Run' : 'Walk'
    return {
      raw: line,
      valid: true,
      description: `${kind} ${(km / KM_PER_MILE).toFixed(2)} miles ${minutes}min on ${date}`,
      save: () => addActivity({ date, type: kind, km, minutes }),
    }
  }

  // lift: {date} {exercise} {kg}kg x {reps}  OR  {date} {exercise} {kg} x {reps}
  // We look for the pattern "NUMkg x NUM" or "NUM x NUM" somewhere after the date
  const rest = parts.slice(1).join(' ')
  const liftMatch = rest.match(/^(.+?)\s+([\d.]+)kg?\s+x\s+(\d+)$/i)
  if (liftMatch) {
    const exercise = liftMatch[1].trim()
    const kg = parseFloat(liftMatch[2])
    const reps = parseInt(liftMatch[3], 10)
    return {
      raw: line,
      valid: true,
      description: `Lift: ${exercise} ${kg}kg × ${reps} on ${date}`,
      save: () => addWorkoutSet({ date, exercise, kg, reps }),
    }
  }

  return { raw: line, valid: false, description: `Unrecognised format: "${trimmed}"` }
}

// ---------------------------------------------------------------------------
// Style constants
// ---------------------------------------------------------------------------

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 'var(--text-sm)',
  color: 'var(--color-text-muted)',
  margin: '12px 0 5px',
}

const inputBase: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  background: 'var(--color-bg)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  padding: '10px 12px',
  fontSize: 'var(--text-base)',
  outline: 'none',
  color: 'var(--color-text-primary)',
  transition: 'var(--transition-fast)',
}

const chipRowStyle: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  margin: '10px 0 4px',
}

const chipBase: React.CSSProperties = {
  border: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
  borderRadius: 'var(--radius-full)',
  padding: '6px 12px',
  fontSize: 'var(--text-sm)',
  cursor: 'pointer',
  color: 'var(--color-text-primary)',
}

const chipSelected: React.CSSProperties = {
  background: 'var(--color-accent-light)',
  borderColor: 'var(--color-accent)',
  color: 'var(--color-accent-dark)',
  fontWeight: 600,
}

const goldButton: React.CSSProperties = {
  display: 'block',
  width: '100%',
  border: 0,
  borderRadius: 'var(--radius-xl)',
  background: 'var(--color-accent)',
  color: '#171717',
  padding: '13px 16px',
  fontWeight: 500,
  marginTop: 10,
  cursor: 'pointer',
  fontSize: 'var(--text-base)',
}

const twoColGrid: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 10,
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

interface FocusableInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  style?: React.CSSProperties
}

function TextInput({ style, ...props }: FocusableInputProps) {
  const [focused, setFocused] = useState(false)
  return (
    <input
      {...props}
      style={{
        ...inputBase,
        ...(focused ? { borderColor: 'var(--color-accent)' } : {}),
        ...style,
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    />
  )
}

interface FocusableTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  style?: React.CSSProperties
}

function FocusTextarea({ style, ...props }: FocusableTextareaProps) {
  const [focused, setFocused] = useState(false)
  return (
    <textarea
      {...props}
      style={{
        ...inputBase,
        height: 160,
        resize: 'vertical',
        fontFamily: 'inherit',
        ...(focused ? { borderColor: 'var(--color-accent)' } : {}),
        ...style,
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    />
  )
}

function Chip({
  label,
  selected,
  onClick,
}: {
  label: string
  selected: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ ...chipBase, ...(selected ? chipSelected : {}) }}
    >
      {label}
    </button>
  )
}

// ---------------------------------------------------------------------------
// Mode 1: One at a time
// ---------------------------------------------------------------------------

function OneAtATime() {
  const [date, setDate] = useState(today())
  const [type, setType] = useState<EntryType>('weight')

  // Weight
  const [weightVal, setWeightVal] = useState('')

  // Body fat
  const [bfVal, setBfVal] = useState('')

  // Alcohol
  const [alcoholUnits, setAlcoholUnits] = useState('')
  const [alcoholNote, setAlcoholNote] = useState('')

  // Activity
  const [actKind, setActKind] = useState<ActivityKind>('Run')
  const [actKm, setActKm] = useState('')
  const [actMin, setActMin] = useState('')

  // Lift
  const [liftExercise, setLiftExercise] = useState('')
  const [liftKg, setLiftKg] = useState('')
  const [liftReps, setLiftReps] = useState('')
  const [liftSets, setLiftSets] = useState('1')

  // Feedback
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle')
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  function flash(result: 'success' | 'error') {
    setStatus(result)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setStatus('idle'), 2500)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      if (type === 'weight') {
        await logMetric({ date, weight_kg: parseFloat(weightVal) })
      } else if (type === 'bodyfat') {
        await logMetric({ date, body_fat_pct: parseFloat(bfVal) })
      } else if (type === 'alcohol') {
        await addDrink({
          date,
          name: alcoholNote.trim() || 'Drinks',
          ml: 0,
          abv: 0,
          units: parseFloat(alcoholUnits),
        })
      } else if (type === 'drinkfree') {
        await upsertLog({ date, habit_key: 'drink_free', value: 1 })
      } else if (type === 'activity') {
        await addActivity({
          date,
          type: actKind,
          km: actKind === 'Weights' ? 0 : Math.round((parseFloat(actKm) || 0) * KM_PER_MILE * 1000) / 1000,
          minutes: parseFloat(actMin) || 0,
        })
      } else if (type === 'lift') {
        const sets = Math.max(1, parseInt(liftSets, 10) || 1)
        for (let i = 0; i < sets; i++) {
          await addWorkoutSet({
            date,
            exercise: liftExercise.trim(),
            kg: liftKg ? parseFloat(liftKg) : undefined,
            reps: parseInt(liftReps, 10) || 0,
          })
        }
      }
      flash('success')
    } catch {
      flash('error')
    } finally {
      setSaving(false)
    }
  }

  const entryTypes: { key: EntryType; label: string }[] = [
    { key: 'weight', label: 'Weight' },
    { key: 'bodyfat', label: 'Body fat' },
    { key: 'alcohol', label: 'Alcohol' },
    { key: 'drinkfree', label: 'Drink-free' },
    { key: 'activity', label: 'Activity' },
    { key: 'lift', label: 'Lift' },
  ]

  const activityKinds: ActivityKind[] = ['Run', 'Walk', 'Weights']

  return (
    <form onSubmit={handleSubmit}>
      {/* Date */}
      <label style={labelStyle}>Date</label>
      <TextInput
        type="date"
        value={date}
        max={today()}
        onChange={e => setDate(e.target.value)}
        required
      />

      {/* Type chips */}
      <label style={{ ...labelStyle, marginTop: 14 }}>Type</label>
      <div style={chipRowStyle}>
        {entryTypes.map(t => (
          <Chip
            key={t.key}
            label={t.label}
            selected={type === t.key}
            onClick={() => setType(t.key)}
          />
        ))}
      </div>

      {/* Fields */}
      {type === 'weight' && (
        <>
          <label style={labelStyle}>Weight (kg)</label>
          <TextInput
            type="number"
            step="0.1"
            value={weightVal}
            onChange={e => setWeightVal(e.target.value)}
            required
          />
        </>
      )}

      {type === 'bodyfat' && (
        <>
          <label style={labelStyle}>Body fat (%)</label>
          <TextInput
            type="number"
            step="0.1"
            value={bfVal}
            onChange={e => setBfVal(e.target.value)}
            required
          />
        </>
      )}

      {type === 'alcohol' && (
        <>
          <label style={labelStyle}>Units</label>
          <TextInput
            type="number"
            step="0.1"
            value={alcoholUnits}
            onChange={e => setAlcoholUnits(e.target.value)}
            required
          />
          <label style={labelStyle}>Note (optional)</label>
          <TextInput
            type="text"
            placeholder="Night out"
            value={alcoholNote}
            onChange={e => setAlcoholNote(e.target.value)}
          />
        </>
      )}

      {type === 'drinkfree' && (
        <p
          style={{
            margin: '14px 0 0',
            fontSize: 'var(--text-sm)',
            color: 'var(--color-text-muted)',
          }}
        >
          Marks this date as a drink-free day.
        </p>
      )}

      {type === 'activity' && (
        <>
          <label style={labelStyle}>Activity type</label>
          <div style={chipRowStyle}>
            {activityKinds.map(k => (
              <Chip
                key={k}
                label={k}
                selected={actKind === k}
                onClick={() => setActKind(k)}
              />
            ))}
          </div>

          {actKind === 'Weights' ? (
            <>
              <label style={labelStyle}>Duration (min)</label>
              <TextInput
                type="number"
                value={actMin}
                onChange={e => setActMin(e.target.value)}
                required
              />
            </>
          ) : (
            <div style={twoColGrid}>
              <div>
                <label style={labelStyle}>Distance (miles)</label>
                <TextInput
                  type="number"
                  step="0.01"
                  value={actKm}
                  onChange={e => setActKm(e.target.value)}
                />
              </div>
              <div>
                <label style={labelStyle}>Duration (min)</label>
                <TextInput
                  type="number"
                  value={actMin}
                  onChange={e => setActMin(e.target.value)}
                />
              </div>
            </div>
          )}
        </>
      )}

      {type === 'lift' && (
        <>
          <label style={labelStyle}>Exercise name</label>
          <TextInput
            type="text"
            value={liftExercise}
            onChange={e => setLiftExercise(e.target.value)}
            required
          />
          <div style={twoColGrid}>
            <div>
              <label style={labelStyle}>Weight (kg)</label>
              <TextInput
                type="number"
                step="0.1"
                value={liftKg}
                onChange={e => setLiftKg(e.target.value)}
              />
            </div>
            <div>
              <label style={labelStyle}>Reps</label>
              <TextInput
                type="number"
                value={liftReps}
                onChange={e => setLiftReps(e.target.value)}
                required
              />
            </div>
          </div>
          <label style={labelStyle}>Sets</label>
          <TextInput
            type="number"
            value={liftSets}
            min="1"
            onChange={e => setLiftSets(e.target.value)}
          />
        </>
      )}

      <button type="submit" disabled={saving} style={{ ...goldButton, opacity: saving ? 0.6 : 1 }}>
        {saving ? 'Saving…' : 'Add'}
      </button>

      {status !== 'idle' && (
        <p
          style={{
            margin: '8px 0 0',
            fontSize: 'var(--text-sm)',
            color:
              status === 'success' ? 'var(--color-success)' : 'var(--color-warning, #e07b39)',
          }}
        >
          {status === 'success' ? '✓ Saved' : 'Could not save. Try again.'}
        </p>
      )}
    </form>
  )
}

// ---------------------------------------------------------------------------
// Mode 2: Paste from notes
// ---------------------------------------------------------------------------

function PasteFromNotes() {
  const [text, setText] = useState('')
  const [parsed, setParsed] = useState<ParsedEntry[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveResult, setSaveResult] = useState<string | null>(null)

  function handleParse() {
    const lines = text.split('\n').filter(l => l.trim() !== '')
    setParsed(lines.map(parseLine))
    setSaveResult(null)
  }

  async function handleSaveAll() {
    if (!parsed) return
    const valid = parsed.filter(p => p.valid && p.save)
    setSaving(true)
    setSaveResult(null)
    let saved = 0
    let failed = 0
    for (const entry of valid) {
      try {
        await entry.save!()
        saved++
      } catch {
        failed++
      }
    }
    setSaving(false)
    setSaveResult(
      failed === 0
        ? `✓ Saved ${saved} ${saved === 1 ? 'entry' : 'entries'}.`
        : `Saved ${saved}, failed ${failed}.`
    )
  }

  const validCount = parsed ? parsed.filter(p => p.valid).length : 0
  const invalidCount = parsed ? parsed.filter(p => !p.valid).length : 0

  return (
    <div>
      <label style={labelStyle}>Paste entries</label>
      <FocusTextarea
        value={text}
        onChange={e => setText(e.target.value)}
        placeholder={
          'One entry per line, e.g.:\n29/06/26 weight 62.1kg\n29 Jun 2026 BF 13.9%\n2025-01-15 run 3.1mi 28min\n15.01.25 alcohol 3.5\n(dates can be 29/06/26, 29.06.2026, 29 Jun 26...)'
        }
      />

      <button
        type="button"
        onClick={handleParse}
        style={{ ...goldButton, marginTop: 10 }}
        disabled={!text.trim()}
      >
        Parse &amp; save
      </button>

      {parsed && (
        <div style={{ marginTop: 14 }}>
          <p
            style={{
              margin: '0 0 8px',
              fontSize: 'var(--text-sm)',
              color: 'var(--color-text-muted)',
            }}
          >
            {validCount} {validCount === 1 ? 'entry' : 'entries'} found
            {invalidCount > 0 ? `, ${invalidCount} could not be parsed` : ''}.
          </p>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              maxHeight: 240,
              overflowY: 'auto',
            }}
          >
            {parsed.map((entry, i) => (
              <div
                key={i}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '5px 8px',
                  background: 'var(--color-surface-alt)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: 'var(--text-sm)',
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    flexShrink: 0,
                    background: entry.valid
                      ? 'var(--color-success)'
                      : 'var(--color-warning, #e07b39)',
                  }}
                />
                <span style={{ color: 'var(--color-text-primary)', flex: 1 }}>
                  {entry.description}
                </span>
              </div>
            ))}
          </div>

          {validCount > 0 && (
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={saving}
              style={{ ...goldButton, opacity: saving ? 0.6 : 1 }}
            >
              {saving ? 'Saving…' : `Save all (${validCount})`}
            </button>
          )}

          {saveResult && (
            <p
              style={{
                margin: '8px 0 0',
                fontSize: 'var(--text-sm)',
                color: saveResult.startsWith('✓')
                  ? 'var(--color-success)'
                  : 'var(--color-warning, #e07b39)',
              }}
            >
              {saveResult}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Import from a file or a pasted list
// ---------------------------------------------------------------------------
const IMPORT_SOURCES: Array<{
  key: ImportSource | 'books_csv' | 'audiobooks_csv'
  label: string
  hint: string
  file: boolean
  binary?: boolean
  apiSource?: ImportSource // which server importer handles it, when different from `key`
  format?: 'Book' | 'Audiobook'
}> = [
  { key: 'hellohabit', label: 'Hello Habit', hint: 'Choose the Hello Habit activity CSV. Walks, runs and weights sessions are added. Protein, calories and fasting columns are ignored.', file: true },
  { key: 'drinkaware', label: 'Drinkaware', hint: 'Choose the DrinkSummary CSV from the Drinkaware export. Daily units and drink-free days are added.', file: true },
  { key: 'parkrun', label: 'Parkrun', hint: 'Choose your parkrun results spreadsheet (.xlsx). Trelai Park runs count as Trelai parkruns, any other event as a tourist parkrun.', file: true, binary: true },
  { key: 'workouts', label: 'Workout table', hint: 'Copy the whole progress table from Notes, including the header row, and paste it here. The year is used for the date columns.', file: false },
  { key: 'books_csv', label: 'Books CSV', hint: 'Choose your books CSV (columns Year, Month, Title, Author). Each row is added as a book finished in that month.', file: true, apiSource: 'books', format: 'Book' },
  { key: 'audiobooks_csv', label: 'Audiobooks CSV', hint: 'Choose your audiobooks CSV (columns Year, Month, Title, Author). Each row is added as an audiobook finished in that month.', file: true, apiSource: 'books', format: 'Audiobook' },
  { key: 'books', label: 'Books list', hint: 'Paste your list: "Books 2026" on one line, then "1. Jan: Title by Author" lines below it. With just a year (2019) and plain "Title by Author" lines, books are dated 1 January of that year.', file: false },
]

const COUNT_LABELS: Record<string, string> = {
  trelai_parkruns: 'Trelai parkruns',
  tourist_parkruns: 'tourist parkruns',
  workout_days: 'workout days',
  sets: 'sets',
  exercises: 'different exercises',
  walks: 'walks',
  runs: 'runs',
  weights_sessions: 'weights sessions',
  drinking_days: 'days with drinks',
  total_units: 'units in total',
  drink_free_days: 'drink-free days',
  books: 'books',
  audiobooks: 'audiobooks',
  already_in_app: 'already in the app (skipped)',
}

function ImportFile() {
  const [source, setSource] = useState<ImportSource | 'books_csv' | 'audiobooks_csv'>('hellohabit')
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [summary, setSummary] = useState<ImportSummary | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [year, setYear] = useState(String(new Date().getFullYear()))
  const current = IMPORT_SOURCES.find((s) => s.key === source)!

  function reset(next: typeof source) {
    setSource(next)
    setText('')
    setFileName('')
    setSummary(null)
    setError('')
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f) return
    setFileName(f.name)
    if (current.binary) {
      const bytes = new Uint8Array(await f.arrayBuffer())
      let bin = ''
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      setText(btoa(bin))
    } else {
      setText(await f.text())
    }
    setSummary(null)
    setError('')
  }

  async function run(dryRun: boolean) {
    setBusy(true)
    setError('')
    try {
      setSummary(await runImport(current.apiSource ?? (source as ImportSource), current.binary ? { data: text } : { text, year: Number(year) || undefined, format: current.format }, dryRun))
    } catch {
      setError('Could not read that. Check it is the right file and the server is running.')
    } finally {
      setBusy(false)
    }
  }

  const found = summary ? Object.values(summary.counts).some((n) => n > 0) : false
  const newFound = summary ? Object.entries(summary.counts).some(([k, n]) => k !== 'already_in_app' && n > 0) : false

  return (
    <div>
      <div style={{ ...chipRowStyle, marginBottom: 8 }}>
        {IMPORT_SOURCES.map((s) => (
          <Chip key={s.key} label={s.label} selected={source === s.key} onClick={() => reset(s.key)} />
        ))}
      </div>
      <p style={{ margin: '0 0 8px', fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>{current.hint}</p>

      {current.file ? (
        <label style={{ ...labelStyle, display: 'block' }}>
          {fileName || (current.binary ? 'Spreadsheet (.xlsx)' : 'CSV file')}
          <input type="file" accept={current.binary ? '.xlsx' : '.csv,text/csv'} onChange={onFile} style={{ display: 'block', marginTop: 6 }} />
        </label>
      ) : (
        <FocusTextarea
          value={text}
          onChange={(e) => { setText(e.target.value); setSummary(null) }}
          placeholder={source === 'workouts' ? 'Paste the table here' : 'Books 2026\n1. Jan: Bob Marley: The Untold Story by Chris Salewicz'}
        />
      )}

      {source === 'workouts' && (
        <label style={{ ...labelStyle, display: 'block', marginTop: 8 }}>
          Year
          <input
            type="number"
            value={year}
            onChange={(e) => setYear(e.target.value)}
            style={{ display: 'block', width: 100, marginTop: 4, padding: '8px 10px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', background: 'var(--color-bg)', color: 'var(--color-text-primary)' }}
          />
        </label>
      )}

      <button
        type="button"
        onClick={() => run(true)}
        disabled={!text.trim() || busy}
        style={{ ...goldButton, opacity: !text.trim() || busy ? 0.5 : 1 }}
      >
        {busy && !summary ? 'Checking…' : 'Check before importing'}
      </button>

      {error && <p style={{ margin: '8px 0 0', fontSize: 'var(--text-sm)', color: 'var(--color-warning, #e07b39)' }}>{error}</p>}

      {summary && (
        <div style={{ marginTop: 12, fontSize: 'var(--text-sm)' }}>
          {summary.saved ? (
            <p style={{ margin: '0 0 6px', color: 'var(--color-success)' }}>✓ Imported.</p>
          ) : (
            <p style={{ margin: '0 0 6px', color: 'var(--color-text-muted)' }}>
              {found ? 'Found in the file:' : 'Nothing to import from this file.'}
            </p>
          )}
          {Object.entries(summary.counts).map(([k, n]) => (
            <div key={k} style={{ color: 'var(--color-text-primary)' }}>
              <b>{n}</b> {COUNT_LABELS[k] ?? k}
            </div>
          ))}
          {summary.first && (
            <div style={{ color: 'var(--color-text-muted)', marginTop: 4 }}>
              {summary.first} to {summary.last}
            </div>
          )}
          {summary.preview && summary.preview.length > 0 && (
            <div style={{ margin: '8px 0 0', maxHeight: 180, overflowY: 'auto', color: 'var(--color-text-muted)', background: 'var(--color-surface-alt)', borderRadius: 'var(--radius-md)', padding: '6px 8px' }}>
              {summary.preview.slice(0, 300).map((l, i) => <div key={i}>{l}</div>)}
            </div>
          )}
          {summary.warnings.length > 0 && (
            <ul style={{ margin: '8px 0 0', paddingLeft: 18, color: 'var(--color-text-muted)', maxHeight: 120, overflowY: 'auto' }}>
              {summary.warnings.slice(0, 20).map((w, i) => <li key={i}>{w}</li>)}
              {summary.warnings.length > 20 && <li>…and {summary.warnings.length - 20} more</li>}
            </ul>
          )}
          {!summary.saved && newFound && (
            <button
              type="button"
              onClick={() => run(false)}
              disabled={busy}
              style={{ ...goldButton, opacity: busy ? 0.6 : 1 }}
            >
              {busy ? 'Importing…' : 'Import'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// PastData (exported)
// ---------------------------------------------------------------------------

export function PastData() {
  const [mode, setMode] = useState<Mode>('one')

  return (
    <Card>
      <h2
        style={{
          fontWeight: 700,
          fontSize: 'var(--text-base)',
          margin: '10px 0 4px',
          color: 'var(--color-text-primary)',
        }}
      >
        Add past data
      </h2>

      {/* Mode switcher */}
      <div style={{ ...chipRowStyle, marginBottom: 2 }}>
        <Chip
          label="One at a time"
          selected={mode === 'one'}
          onClick={() => setMode('one')}
        />
        <Chip
          label="Paste from notes"
          selected={mode === 'paste'}
          onClick={() => setMode('paste')}
        />
        <Chip
          label="Import a file"
          selected={mode === 'import'}
          onClick={() => setMode('import')}
        />
      </div>

      {mode === 'one' ? <OneAtATime /> : mode === 'paste' ? <PasteFromNotes /> : <ImportFile />}
    </Card>
  )
}
