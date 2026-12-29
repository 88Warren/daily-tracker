import React, { useEffect, useState, useRef } from 'react'
import { useUnits } from './UnitsContext'
import type { Units } from './UnitsContext'
import { useWeightEntry } from './WeightInput'
import { toKm, fromKm, distanceWord, formatWeight, liftUnit, liftToKg, formatLift, fromStoneLb, toKg, trim } from '../utils/units'
import { Card } from './Card'
import { logMetric } from '../api/metrics'
import { addDrink } from '../api/drinks'
import { upsertLog } from '../api/logs'
import { addActivity } from '../api/activities'
import { addWorkoutSet } from '../api/workouts'
import { runImport } from '../api/imports'
import { useAuth } from './AuthContext'
import { addGoalSession, getCustomGoals, logCustomGoal } from '../api/customGoals'
import type { CustomGoal } from '../types'
import { readLeadingDate } from '../utils/parseDate'
import type { ImportSource, ImportSummary } from '../api/imports'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Mode = 'one' | 'paste' | 'import'
type EntryType = 'weight' | 'bodyfat' | 'alcohol' | 'drinkfree' | 'activity' | 'lift' | 'goal'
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

// Distances and weights are typed in the chosen units and stored in km and kg

/** First number in some text ("67.9kg" -> 67.9, "19.5%" -> 19.5). */
function firstNumber(text: string): number | null {
  const m = text.match(/-?\d+(?:\.\d+)?/)
  return m ? parseFloat(m[0]) : null
}
/**
 * One line of pasted notes. A number with a unit is read in that unit ("62.1kg", "137lb", "9st 11lb", "5km", "3.1mi");
 * a bare number is read in the chosen units (stone counts as pounds for a bare body weight; lifts use kg or lb).
 */
function parseLine(line: string, units: Units): ParsedEntry {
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
    if (/kg|lb|st/i.test(parts[1])) { parts.splice(1, 0, 'weight'); typeRaw = 'weight' }
    else if (/%/.test(parts[1])) { parts.splice(1, 0, 'bf'); typeRaw = 'bf' }
  }
  const valueText = parts.slice(2).join(' ')
  // weight / wt
  if (typeRaw === 'weight' || typeRaw === 'wt' || typeRaw === 'bodyweight') {
    const stone = valueText.match(/(\d+(?:\.\d+)?)\s*st(?:one)?s?\b\s*(?:(\d+(?:\.\d+)?)\s*(?:lbs?|pounds?)?)?/i)
    const n = firstNumber(valueText)
    if (n === null) return { raw: line, valid: false, description: 'Missing weight value' }
    let kg: number
    if (stone) kg = fromStoneLb(parseFloat(stone[1]), stone[2] ? parseFloat(stone[2]) : 0)
    else if (/lb|pound/i.test(valueText)) kg = toKg(n, 'lb')
    else if (/kg/i.test(valueText)) kg = n
    else kg = toKg(n, units.weight === 'kg' ? 'kg' : 'lb')
    kg = Math.round(kg * 1000) / 1000
    if (kg < 20 || kg > 400) return { raw: line, valid: false, description: `Weight ${formatWeight(kg, units.weight)} does not look right` }
    return {
      raw: line,
      valid: true,
      description: `Weight ${formatWeight(kg, units.weight)} on ${date}`,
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
      // "5.2km" and "5.2mi" are read as given; a bare "5.2" is in the chosen distance unit. Stored in km.
      const kmMatch = parts[i].match(/^([\d.]+)km$/i)
      const miMatch = parts[i].match(/^([\d.]+)(mi|miles?)$/i)
      const bare = parts[i].match(/^([\d.]+)$/)
      const minMatch = parts[i].match(/^([\d.]+)min$/i)
      if (kmMatch) km = parseFloat(kmMatch[1])
      else if (minMatch) minutes = parseFloat(minMatch[1])
      else if (miMatch) km = toKm(parseFloat(miMatch[1]), 'mi')
      else if (bare) km = toKm(parseFloat(bare[1]), units.distance)
    }
    km = Math.round(km * 1000) / 1000
    const kind = typeRaw === 'run' ? 'Run' : 'Walk'
    return {
      raw: line,
      valid: true,
      description: `${kind} ${trim(fromKm(km, units.distance), 2)} ${distanceWord(units.distance)} ${minutes}min on ${date}`,
      save: () => addActivity({ date, type: kind, km, minutes }),
    }
  }

  // lift: {date} {exercise} {weight}kg x {reps}, {weight}lb x {reps}, or {weight} x {reps} (in the chosen lift unit)
  const rest = parts.slice(1).join(' ')
  const liftMatch = rest.match(/^(.+?)\s+([\d.]+)\s*(kg|lbs?)?\s+x\s+(\d+)$/i)
  if (liftMatch) {
    const exercise = liftMatch[1].trim()
    const given = liftMatch[3]?.toLowerCase()
    const amount = parseFloat(liftMatch[2])
    const kg = given ? toKg(amount, given === 'kg' ? 'kg' : 'lb') : liftToKg(amount, units.weight)
    const reps = parseInt(liftMatch[4], 10)
    return {
      raw: line,
      valid: true,
      description: `Lift: ${exercise} ${formatLift(kg, units.weight)} × ${reps} on ${date}`,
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
  const units = useUnits()
  const weightEntry = useWeightEntry()
  const [date, setDate] = useState(today())
  const [type, setType] = useState<EntryType>('weight')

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

  const { user: signedIn } = useAuth()
  const isNewAccount = !!signedIn && !signedIn.isOwner
  // Your own goals
  const [myGoals, setMyGoals] = useState<CustomGoal[]>([])
  const [goalId, setGoalId] = useState<number | null>(null)
  const [goalVal, setGoalVal] = useState('')
  useEffect(() => {
    getCustomGoals().then((r) => {
      const own = r.goals.filter((g) => g.period !== 'year' && ['counter', 'toggle', 'value', 'mood', 'both'].includes(g.input_type))
      setMyGoals(own)
      setGoalId((cur) => cur ?? own[0]?.id ?? null)
    }).catch(() => {})
  }, [])
  const chosenGoal = myGoals.find((g) => g.id === goalId)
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
        if (weightEntry.kg === null) throw new Error('no weight')
        await logMetric({ date, weight_kg: weightEntry.kg })
        weightEntry.clear()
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
          km: actKind === 'Weights' ? 0 : toKm(parseFloat(actKm) || 0, units.distance),
          minutes: parseFloat(actMin) || 0,
        })
      } else if (type === 'goal') {
        if (!chosenGoal) throw new Error('no goal')
        if (chosenGoal.input_type === 'both') await addGoalSession(chosenGoal.id, { date, amount: parseFloat(goalVal) || 0 })
        else await logCustomGoal(chosenGoal.id, { date, value: chosenGoal.input_type === 'toggle' ? 1 : parseFloat(goalVal) })
        setGoalVal('')
      } else if (type === 'lift') {
        const sets = Math.max(1, parseInt(liftSets, 10) || 1)
        for (let i = 0; i < sets; i++) {
          await addWorkoutSet({
            date,
            exercise: liftExercise.trim(),
            kg: liftKg ? liftToKg(parseFloat(liftKg), units.weight) : undefined,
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
    ...(isNewAccount ? [] : [{ key: 'drinkfree' as EntryType, label: 'Drink-free' }]),
    { key: 'activity', label: 'Activity' },
    { key: 'lift', label: 'Lift' },
    ...(myGoals.length > 0 ? [{ key: 'goal' as EntryType, label: 'My goals' }] : []),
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
          <label style={labelStyle}>Weight ({units.weight === 'st' ? 'st, lb' : units.weight})</label>
          {weightEntry.fields({ style: inputBase })}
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
                <label style={labelStyle}>Distance ({distanceWord(units.distance)})</label>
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

      {type === 'goal' && chosenGoal && (
        <>
          <label style={labelStyle}>Goal</label>
          <div style={chipRowStyle}>
            {myGoals.map(g => (
              <Chip key={g.id} label={g.label} selected={g.id === goalId} onClick={() => setGoalId(g.id)} />
            ))}
          </div>
          {chosenGoal.input_type === 'toggle' ? (
            <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '8px 0 0' }}>
              Saves {chosenGoal.label} as done on this date.
            </p>
          ) : (
            <>
              {chosenGoal.input_type === 'both' && (
                <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '8px 0 0' }}>
                  Adds one session on this date. Save again for each extra session.
                </p>
              )}
              <label style={labelStyle}>{chosenGoal.input_type === 'both' ? `Amount this session${chosenGoal.amount_unit ? ` (${chosenGoal.amount_unit})` : ''}` : chosenGoal.input_type === 'mood' ? 'Mood, 1 (awful) to 5 (great)' : `Amount${chosenGoal.unit ? ` (${chosenGoal.unit})` : ''} for the day`}</label>
              <TextInput type="number" step={chosenGoal.input_type === 'mood' ? '1' : 'any'} min={chosenGoal.input_type === 'mood' ? '1' : '0'} max={chosenGoal.input_type === 'mood' ? '5' : undefined} value={goalVal} onChange={e => setGoalVal(e.target.value)} required={chosenGoal.input_type !== 'both'} />
            </>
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
              <label style={labelStyle}>Weight ({liftUnit(units.weight)})</label>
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
  const units = useUnits()
  const [text, setText] = useState('')
  const [parsed, setParsed] = useState<ParsedEntry[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveResult, setSaveResult] = useState<string | null>(null)

  function handleParse() {
    const lines = text.split('\n').filter(l => l.trim() !== '')
    setParsed(lines.map((l) => parseLine(l, units)))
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
// Import a CSV file in the standard format for one habit
// ---------------------------------------------------------------------------
const IMPORT_SOURCES: Array<{ key: ImportSource; label: string; columns: string; hint: string }> = [
  { key: 'running_walking', label: 'Running & walking', columns: 'date, type, miles or km, time (optional)', hint: 'type is Run or Walk. time is how long it took, e.g. 25:57 or 1:02:30; it feeds the 5K times chart.' },
  { key: 'books', label: 'Books', columns: 'title, author, finish_date, format', hint: 'format is Book or Audiobook (blank means Book). A blank finish date adds it as still reading.' },
  { key: 'drink_free_days', label: 'Drink-free days', columns: 'date', hint: 'One drink-free day per row. Days with drinks logged are skipped.' },
  { key: 'drinks', label: 'Alcoholic drinks', columns: 'date, units', hint: 'One row per drink, or one per day with the total.' },
  { key: 'body_metrics', label: 'Body metrics', columns: 'date, weight_kg, body_fat_pct', hint: 'Either value can be blank. A blank keeps what the app already has for that date.' },
  { key: 'parkruns', label: 'Parkruns', columns: 'date, type, event, time', hint: 'type is Trelai or Tourist. time is optional (25:57). Each tourist event counts once.' },
  { key: 'weights_sessions', label: 'Weights sessions', columns: 'date', hint: 'One weights session per row.' },
  { key: 'workout_sets', label: 'Workout sets', columns: 'date, exercise, kg, reps', hint: 'One row per set. Leave kg blank for bodyweight. Saved workout days are not changed.' },
  { key: 'meals_and_recipes', label: 'Meals & recipes', columns: 'type, name, servings, ingredient, amount, unit, kcal, protein_g, method, link', hint: 'One row per ingredient, with the name, servings, method and link repeated. type is meal or recipe. unit is g, ml or each; kcal and protein_g are per 100 g or 100 ml, or per item for each. Ones already in the app are left as they are.' },
  { key: 'custom_goals', label: 'My goals', columns: 'date, goal, value', hint: 'One row per goal per day. goal is the name of one of your goals, exactly as in Settings; add the goal there first. value is the amount for the day, or leave it blank for done once. Settings > Your data downloads a file in this format (custom_goal_logs.csv).' },
  { key: 'year_in_review', label: 'Year in review', columns: 'year, service, field, value', hint: 'Numbers typed in from other apps. service is spotify, strava, duolingo or other; field is the name of the number (for example minutes_listened). A service already filled in for that year is left as it is.' },
]

const COUNT_LABELS: Record<string, string> = {
  entries: 'entries',
  goals: 'goals',
  runs: 'runs',
  walks: 'walks',
  other_activities: 'other activities',
  books: 'books',
  meals: 'meals',
  audiobooks: 'audiobooks',
  drink_free_days: 'drink-free days',
  drinks: 'drinks',
  total_units: 'units in total',
  body_metrics: 'new readings',
  updated: 'readings updated',
  trelai_parkruns: 'Trelai parkruns',
  tourist_parkruns: 'tourist parkruns',
  weights_sessions: 'weights sessions',
  sets: 'sets',
  workout_days: 'workout days',
  recipes: 'recipes',
  services: 'services filled in',
  values: 'values',
  ingredients: 'ingredients',
  exercises: 'different exercises',
  already_in_app: 'already in the app (skipped)',
  replaced_in_app: 'in the app on those days, to be replaced',
}

// Formats that only make sense for the original account's own built-in habits
const OWNER_ONLY_SOURCES: ImportSource[] = ['parkruns', 'year_in_review', 'weights_sessions', 'drink_free_days']

function ImportFile() {
  const { user } = useAuth()
  const isNew = !!user && !user.isOwner
  const sources = isNew
    ? [IMPORT_SOURCES.find((s) => s.key === 'custom_goals')!, ...IMPORT_SOURCES.filter((s) => s.key !== 'custom_goals' && !OWNER_ONLY_SOURCES.includes(s.key))]
    : IMPORT_SOURCES
  const [source, setSource] = useState<ImportSource>(isNew ? 'custom_goals' : 'running_walking')
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [summary, setSummary] = useState<ImportSummary | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [replace, setReplace] = useState(false)
  const current = IMPORT_SOURCES.find((s) => s.key === source)!

  function reset(next: ImportSource) {
    setSource(next)
    setReplace(false)
    setText('')
    setFileName('')
    setSummary(null)
    setError('')
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f) return
    setFileName(f.name)
    setText(await f.text())
    setSummary(null)
    setError('')
  }

  async function run(dryRun: boolean) {
    setBusy(true)
    setError('')
    try {
      setSummary(await runImport(source, text, dryRun, source === 'running_walking' && replace))
    } catch (err) {
      // The server explains a column mismatch ("This file needs the columns ...")
      const message = (err as { response?: { data?: { error?: string } } }).response?.data?.error
      setSummary(null)
      setError(message ?? 'Could not read that. Check it is a CSV file and the server is running.')
    } finally {
      setBusy(false)
    }
  }

  const found = summary ? Object.values(summary.counts).some((n) => n > 0) : false
  const newFound = summary ? Object.entries(summary.counts).some(([k, n]) => k !== 'already_in_app' && k !== 'total_units' && n > 0) : false

  return (
    <div>
      <div style={{ ...chipRowStyle, marginBottom: 8 }}>
        {sources.map((s) => (
          <Chip key={s.key} label={s.label} selected={source === s.key} onClick={() => reset(s.key)} />
        ))}
      </div>
      <p style={{ margin: '0 0 4px', fontSize: 'var(--text-sm)', color: 'var(--color-text-primary)' }}>
        Columns: <b>{current.columns}</b>
      </p>
      <p style={{ margin: '0 0 8px', fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
        {current.hint}{source !== 'meals_and_recipes' && source !== 'year_in_review' && ' Dates can be 2026-06-29 or 29/06/2026; a file saved by a US-format spreadsheet (12/31/2026) is spotted and read correctly.'} Rows already in the app are skipped, so importing a file twice is safe.
      </p>

      <label style={{ ...labelStyle, display: 'block' }}>
        {fileName || 'CSV file'}
        <input key={source} type="file" accept=".csv,text/csv" onChange={onFile} style={{ display: 'block', marginTop: 6 }} />
      </label>

      {source === 'running_walking' && (
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', margin: '10px 0 0', fontSize: 'var(--text-sm)', color: 'var(--color-text-primary)', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={replace}
            onChange={(e) => { setReplace(e.target.checked); setSummary(null) }}
            style={{ marginTop: 3 }}
          />
          <span>
            Replace what the app has on the same days
            <span style={{ display: 'block', color: 'var(--color-text-muted)' }}>
              For each date and type (run or walk) in the file, the app's entries are removed and the file's added. Use it for a more precise copy, e.g. a Strava export over rounded entries. Other days are not changed.
            </span>
          </span>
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
