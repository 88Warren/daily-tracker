import React, { useEffect, useMemo, useRef, useState } from 'react'
import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import { Card } from './Card'
import { Modal } from './Modal'
import { useAuth } from './AuthContext'
import type { BestSet } from '../api/workouts'
import {
  getWorkouts,
  getWorkoutHistory,
  getBestSets,
  addWorkoutSet,
  deleteWorkoutSet,
  saveWorkoutNote,
  setWorkoutDayConfirmed,
} from '../api/workouts'
import {
  getProgrammes,
  createProgramme,
  updateProgramme,
  activateProgramme,
  deleteProgramme,
} from '../api/programmes'
import { getExerciseLists, getUsedExercises, createCustomExercise, editExercise, deleteCustomExercise, removeExercise, mergeExercises } from '../api/exercises'
import { BODY_PARTS, bodyPartsFor } from '../utils/bodyParts'
import type { BodyPart } from '../utils/bodyParts'
import type { WorkoutSet, Programme, ProgrammeDay, CustomExercise, ExerciseUnit, UsedExercise } from '../types'
import { useUnits } from './UnitsContext'
import { formatLift, liftInput, liftToKg, liftUnit } from '../utils/units'

// ── Programme data ────────────────────────────────────────────────────────────

interface ExerciseDef {
  name: string
  alt: string       // alternate / superset name (empty if none)
  sets: number
  reps: number
  kg: number | null
  kgAlt: number | null
  note: string      // e.g. '50 reps'
}

interface DayDef {
  label: string
  exercises: ExerciseDef[]
}

const PROGRAMME: DayDef[] = [
  {
    label: 'Day 1',
    exercises: [
      { name: 'Front Squat',                alt: '',                          sets: 3, reps: 8,  kg: 47.5, kgAlt: null, note: '' },
      { name: 'Romanian DL',               alt: '',                          sets: 3, reps: 10, kg: 26,   kgAlt: null, note: '' },
      { name: 'Walking Lunges',             alt: 'Lunge Pulses',              sets: 3, reps: 8,  kg: 24,   kgAlt: 45,   note: '' },
      { name: 'Wide Grip Lat Pulldown',     alt: 'Close Grip Lat Pulldown',   sets: 3, reps: 10, kg: 52,   kgAlt: 52,   note: '' },
      { name: 'Rear Delt Machine Flies',    alt: '',                          sets: 3, reps: 10, kg: 25,   kgAlt: null, note: '' },
      { name: 'Cable Lat Raises H5',        alt: '',                          sets: 3, reps: 10, kg: 2.3,  kgAlt: null, note: '' },
      { name: 'BW Dips',                    alt: '',                          sets: 1, reps: 50, kg: null, kgAlt: null, note: '50 reps' },
      { name: 'Weighted Decline Sit Ups',   alt: '',                          sets: 3, reps: 20, kg: 9,    kgAlt: null, note: '' },
    ],
  },
  {
    label: 'Day 2',
    exercises: [
      { name: 'Hack Squat',                 alt: 'Heel Elevated Squats',      sets: 3, reps: 10, kg: 15,   kgAlt: 52.5, note: '' },
      { name: 'Back Extensions',            alt: '',                          sets: 3, reps: 10, kg: 20,   kgAlt: null, note: '' },
      { name: 'Leg Press Quad Focused',     alt: 'SS Calf Raises',            sets: 3, reps: 10, kg: 120,  kgAlt: null, note: '' },
      { name: 'Straight Arm Pulldown',      alt: '',                          sets: 3, reps: 10, kg: 36,   kgAlt: null, note: '' },
      { name: 'Face Pulls',                 alt: '',                          sets: 3, reps: 12, kg: 36,   kgAlt: null, note: '' },
      { name: 'Seated DB Lat Raises',       alt: 'Chest Supported Lat Raises',sets: 3, reps: 10, kg: 8,    kgAlt: null, note: '' },
      { name: 'Decline DB Curls',           alt: 'SS Hammer Curls',           sets: 3, reps: 10, kg: 10,   kgAlt: 10,   note: '' },
    ],
  },
  {
    label: 'Day 3',
    exercises: [
      { name: 'Pendulum Squats',            alt: 'Goblet Squat (Pause)',       sets: 3, reps: 10, kg: 20,   kgAlt: 26,   note: '' },
      { name: 'BB Hip Thrust',              alt: 'Machine Hip Thrusts',        sets: 3, reps: 8,  kg: 85,   kgAlt: 60,   note: '' },
      { name: 'Leg Extension',              alt: '',                           sets: 4, reps: 10, kg: 45,   kgAlt: null, note: '' },
      { name: 'Pull Ups',                   alt: '',                           sets: 1, reps: 50, kg: 4.5,  kgAlt: null, note: '50 reps' },
      { name: 'Incline DB Chest Press',     alt: '',                           sets: 3, reps: 10, kg: 16,   kgAlt: null, note: '' },
      { name: 'Seated DB Press',            alt: 'Seated BB Press',            sets: 3, reps: 10, kg: 16,   kgAlt: null, note: '' },
      { name: 'V Bar Pushdowns',            alt: 'Rope Pushdowns',             sets: 3, reps: 12, kg: 41,   kgAlt: 32,   note: '' },
      { name: 'Hanging Leg Raises',         alt: 'SS Dead Hangs (sec)',        sets: 1, reps: 50, kg: null, kgAlt: null, note: '50 reps' },
    ],
  },
  {
    label: 'Day 4',
    exercises: [
      { name: 'DB Bulgarian Split Squats',  alt: '',                           sets: 3, reps: 8,  kg: 16,   kgAlt: null, note: '' },
      { name: 'Lying Hamstring Curls',      alt: '',                           sets: 3, reps: 10, kg: 39,   kgAlt: null, note: '' },
      { name: 'Adductors',                  alt: 'Abductors',                  sets: 3, reps: 12, kg: 27.3, kgAlt: 39,   note: '' },
      { name: 'Single Arm Pulldown',        alt: '',                           sets: 3, reps: 10, kg: 36,   kgAlt: null, note: '' },
      { name: 'IYT',                        alt: '',                           sets: 3, reps: 12, kg: 6,    kgAlt: null, note: '12, 10, 8' },
      { name: 'Front Raises',               alt: 'Upright Rows',               sets: 3, reps: 10, kg: 12,   kgAlt: 30,   note: '' },
      { name: '21s',                        alt: '',                           sets: 3, reps: 21, kg: 20,   kgAlt: null, note: '' },
      { name: 'Machine Weighted Sit Ups',   alt: '',                           sets: 1, reps: 50, kg: 36,   kgAlt: null, note: '50 reps' },
    ],
  },
]

const EXTRA_EXERCISES: Array<[string, number | null]> = [
  ['Abductors', 39], ['Calf Raises', 134], ['DB Chest Supported Row', 14],
  ['Pendlay Row', 40], ['High Cable Bicep Curls', 14], ['Plate Seated Row', 21.25],
  ['Cable Seated Row', 45], ['DB BOR', 26], ['Landmine Row', null],
  ['T-Bar Row', 10], ['M Lat Raise', 18], ['Seated T Dips', 45],
  ['Landmine Press', null], ['Incline Chest Press', 16], ['DB Chest Press', 20],
  ['BB Chest Press', 40], ['Machine Lat Pullover', null], ['Standing Calf Raises', null],
  ['Cable Crunches', null], ['Machine Pec Dec', null], ['Decline Cable Curls', null],
  ['OH Tricep Cable Ex', null], ['Preacher Curl', null], ['DB Rear Lat Raise', 8],
  ['Garhammer Raises', null], ['Dragon Flies', null], ['Converging Shoulder Press', null],
]

// Build a flat meta lookup: name → { sets, reps, kg, note }
interface ExerciseMeta { sets: number; reps: number; kg: number | null; note: string; unit: ExerciseUnit }
const META: Record<string, ExerciseMeta> = {}
PROGRAMME.forEach((day) => {
  day.exercises.forEach((ex) => {
    META[ex.name] = { sets: ex.sets, reps: ex.reps, kg: ex.kg, note: ex.note, unit: 'reps' }
    if (ex.alt) META[ex.alt] = { sets: ex.sets, reps: ex.reps, kg: ex.kgAlt, note: ex.note, unit: 'reps' }
  })
})
EXTRA_EXERCISES.forEach(([name, kg]) => {
  if (!META[name]) META[name] = { sets: 3, reps: 10, kg, note: '', unit: 'reps' }
})

function allExercises(): string[] {
  const fromProg = PROGRAMME.flatMap((d) =>
    d.exercises.flatMap((e) => (e.alt ? [e.name, e.alt] : [e.name]))
  )
  const fromExtra = EXTRA_EXERCISES.map(([n]) => n)
  return Array.from(new Set([...fromProg, ...fromExtra])).sort((a, b) => a.localeCompare(b))
}

const SLOT_COUNT = 8

// One-off: the first programme is built from the built-in plan plus any
// exercise/day-order edits previously kept in this browser's localStorage.
function buildSeedDays(): ProgrammeDay[] {
  let order = PROGRAMME.map((_, i) => i)
  let plans: Record<string, unknown> = {}
  try {
    const raw = JSON.parse(localStorage.getItem('workout_day_order') || 'null')
    if (Array.isArray(raw) && raw.length === order.length && order.every((i) => raw.includes(i))) order = raw
  } catch { /* ignore */ }
  try {
    const raw = JSON.parse(localStorage.getItem('workout_plans') || 'null')
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) plans = raw
  } catch { /* ignore */ }
  return order.map((progIdx, pos) => {
    const custom = plans[String(progIdx)]
    const base = Array.isArray(custom) && custom.every((x) => typeof x === 'string')
      ? (custom as string[])
      : PROGRAMME[progIdx].exercises.map((e) => e.name)
    return {
      name: `Day ${pos + 1}`,
      exercises: Array.from({ length: SLOT_COUNT }, (_, i) => base[i] ?? ''),
    }
  })
}

const BLANK_DAY = (n: number): ProgrammeDay => ({ name: `Day ${n}`, exercises: Array(SLOT_COUNT).fill('') })

// ── Props ─────────────────────────────────────────────────────────────────────

interface WorkoutBuilderProps {
  date?: string
}

// ── Component ─────────────────────────────────────────────────────────────────

export function WorkoutBuilder({ date }: WorkoutBuilderProps) {
  // Lifts are stored in kg and shown and typed in kg or lb
  const { weight: weightUnit } = useUnits()
  const lu = liftUnit(weightUnit)
  const kgOf = (typed: string) => (typed ? liftToKg(parseFloat(typed), weightUnit) : null)
  const showKg = (kg: number | null | undefined) => liftInput(kg, weightUnit)
  const liftText = (kg: number | null | undefined) => (kg != null ? formatLift(kg, weightUnit) : 'BW')
  // The built-in plan and exercise list belong to the original account. A new account starts with neither.
  const { user } = useAuth()
  const builtins = !user || user.isOwner
  const today = date || format(new Date(), 'yyyy-MM-dd')

  // Programmes (server-stored). The active one drives the day chips and slots.
  const [programmes, setProgrammes] = useState<Programme[]>([])
  const [progLoading, setProgLoading] = useState(true)
  const [progError, setProgError] = useState('')
  const [dayIndex, setDayIndex] = useState(0)
  const [reorder, setReorder] = useState(false)
  const [progModalOpen, setProgModalOpen] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [newProgName, setNewProgName] = useState('')
  const [keepExercises, setKeepExercises] = useState(false)
  // Days for the programme being created: name + which current day it came from (null = new)
  const [newDays, setNewDays] = useState<Array<{ name: string; src: number | null }>>([])

  const programme = programmes.find((p) => p.active) ?? programmes[0]
  const days: ProgrammeDay[] = programme?.days ?? []
  const noProgramme = !progLoading && programmes.length === 0
  const di = Math.min(dayIndex, Math.max(days.length - 1, 0))
  const baseSlots = days[di]?.exercises ?? []
  const slots = Array.from({ length: Math.max(SLOT_COUNT, baseSlots.length) }, (_, i) => baseSlots[i] ?? '')

  function setDaysLocal(nextDays: ProgrammeDay[]) {
    if (!programme) return
    const id = programme.id
    setProgrammes((ps) => ps.map((p) => (p.id === id ? { ...p, days: nextDays } : p)))
  }

  function saveDays(nextDays: ProgrammeDay[]) {
    if (!programme) return
    setDaysLocal(nextDays)
    updateProgramme(programme.id, { days: nextDays })
      .then(() => setProgError(''))
      .catch(() => setProgError('Could not save changes to the programme.'))
  }

  function setSlots(next: string[]) {
    saveDays(days.map((d, i) => (i === di ? { ...d, exercises: next } : d)))
  }

  // Sets logged today
  const [sets, setSets] = useState<WorkoutSet[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  // Log sheet state
  const [logTarget, setLogTarget] = useState<string | null>(null)   // exercise being logged
  const [logKg, setLogKg] = useState('')
  const [logReps, setLogReps] = useState('')
  const [logSets, setLogSets] = useState('1')
  const [logHint, setLogHint] = useState('')
  const [logSingle, setLogSingle] = useState(false)
  const [logSuperset, setLogSuperset] = useState('')
  const [logSupersetKg, setLogSupersetKg] = useState('')
  const [logSupersetReps, setLogSupersetReps] = useState('')
  const [supersetQuery, setSupersetQuery] = useState('')
  const [loggingPending, setLoggingPending] = useState(false)

  // Day notes + saved state
  const [note, setNote] = useState('')
  const [savedNote, setSavedNote] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [dayBusy, setDayBusy] = useState(false)
  const [dayError, setDayError] = useState('')

  // Exercise picker
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerSlot, setPickerSlot] = useState<number | null>(null)
  const [pickerQuery, setPickerQuery] = useState('')

  // Custom exercises (server-stored) + the add-exercise modal
  const [customEx, setCustomEx] = useState<CustomExercise[]>([])
  const [newExOpen, setNewExOpen] = useState(false)
  const [newExSlot, setNewExSlot] = useState<number | null>(null)
  const [newExName, setNewExName] = useState('')
  const [newExSets, setNewExSets] = useState('3')
  const [newExReps, setNewExReps] = useState('10')
  const [newExKg, setNewExKg] = useState('')
  const [newExError, setNewExError] = useState('')
  const [newExBusy, setNewExBusy] = useState(false)
  const [newExUnit, setNewExUnit] = useState<ExerciseUnit>('reps')

  // Built-in names renamed away, and every name found in logged sets or programmes
  const [hiddenEx, setHiddenEx] = useState<Set<string>>(new Set())
  const [usedEx, setUsedEx] = useState<UsedExercise[]>([])
  const [savedParts, setSavedParts] = useState<Record<string, BodyPart[]>>({})
  // Body-part filter on the exercise list and on the picker ('untagged' finds exercises with none)
  const [libPart, setLibPart] = useState<PartFilterValue>(null)
  const [pickerPart, setPickerPart] = useState<PartFilterValue>(null)
  const [editParts, setEditParts] = useState<BodyPart[]>([])

  // Edit-exercise modal (any exercise: rename, targets, reps or seconds)
  const [editOpen, setEditOpen] = useState(false)
  const [editFrom, setEditFrom] = useState('')
  const [editBuiltin, setEditBuiltin] = useState(false)
  const [editName, setEditName] = useState('')
  const [editSets, setEditSets] = useState('3')
  const [editReps, setEditReps] = useState('10')
  const [editKg, setEditKg] = useState('')
  const [editUnit, setEditUnit] = useState<ExerciseUnit>('reps')
  const [editError, setEditError] = useState('')
  // Deleting a duplicate that has history is done by merging it into the exercise it duplicates
  const [editMode, setEditMode] = useState<'edit' | 'merge'>('edit')
  const [mergeQuery, setMergeQuery] = useState('')
  const [mergeInto, setMergeInto] = useState<string | null>(null)
const [editBusy, setEditBusy] = useState(false)

  // Library search
  const [libQuery, setLibQuery] = useState('')

  const kgRef = useRef<HTMLInputElement>(null)

  function loadExerciseLists() {
    getExerciseLists()
      .then((r) => { setCustomEx(r.exercises); setHiddenEx(new Set(r.hidden)); setSavedParts(r.bodyParts) })
      .catch(() => { /* built-in list still works */ })
    getUsedExercises().then(setUsedEx).catch(() => { /* optional */ })
  }

  useEffect(() => { loadExerciseLists() }, [])

  // Targets: names found in history (lowest), then built-ins, then user-created or edited exercises
  const meta = useMemo(() => {
    const m: Record<string, ExerciseMeta> = {}
    usedEx.forEach((e) => {
      m[e.name] = { sets: 3, reps: e.last_reps && e.last_reps > 0 ? e.last_reps : 10, kg: e.last_kg, note: '', unit: 'reps' }
    })
    if (builtins) Object.assign(m, META)
    customEx.forEach((e) => { m[e.name] = { sets: e.sets, reps: e.reps, kg: e.kg, note: '', unit: e.unit ?? 'reps' } })
    return m
  }, [customEx, usedEx, builtins])

  const unitOf = (name: string): ExerciseUnit => meta[name]?.unit ?? 'reps'
  const countLabel = (name: string, n: number) => (unitOf(name) === 'seconds' ? `${n} s` : String(n))

  // Load programmes (seed the first one if there are none yet)
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        let list = await getProgrammes()
        if (list.length === 0 && builtins) {
          const created = await createProgramme('Full body', buildSeedDays())
          list = [created]
        }
        if (!cancelled) setProgrammes(list)
      } catch {
        if (!cancelled) setProgError('Could not load your programmes.')
      } finally {
        if (!cancelled) setProgLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [])

  // Heaviest set ever logged for each exercise before this day: the record to beat, shown beside each slot
  const [bestBy, setBestBy] = useState<Record<string, BestSet>>({})
  useEffect(() => {
    let cancelled = false
    getBestSets(today)
      .then((r) => { if (!cancelled) setBestBy(r) })
      .catch(() => { if (!cancelled) setBestBy({}) })
    return () => { cancelled = true }
  }, [today])

  // Load sets for today
  useEffect(() => {
    setLoading(true)
    setError(false)
    getWorkouts(today)
      .then((r) => {
        setSets(r.sets)
        setNote(r.note ?? '')
        setSavedNote(r.note ?? '')
        setConfirmed(!!r.confirmed)
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [today])

  // Switch programme day
  function switchDay(idx: number) {
    setDayIndex(idx)
  }

  // Swap a day with its neighbour (dir -1 = earlier, +1 = later)
  function moveDay(pos: number, dir: -1 | 1) {
    const to = pos + dir
    if (to < 0 || to >= days.length) return
    const next = [...days]
    ;[next[pos], next[to]] = [next[to], next[pos]]
    saveDays(next)
    // keep the selection on the same content
    if (di === pos) setDayIndex(to)
    else if (di === to) setDayIndex(pos)
  }

  function addDay() {
    if (days.length >= 7) return
    saveDays([...days, BLANK_DAY(days.length + 1)])
    setDayIndex(days.length)
  }

  function deleteDay() {
    if (days.length <= 1) return
    const d = days[di]
    if (d.exercises.some(Boolean) && !window.confirm(`Delete "${d.name}" and its exercises?`)) return
    saveDays(days.filter((_, i) => i !== di))
    setDayIndex(Math.max(0, di - 1))
  }

  function renameDayLocal(name: string) {
    setDaysLocal(days.map((d, i) => (i === di ? { ...d, name } : d)))
  }

  function commitDayName() {
    const name = days[di]?.name.trim() || `Day ${di + 1}`
    saveDays(days.map((d, i) => (i === di ? { ...d, name } : d)))
  }

  // ── Programme management ──
  async function reloadProgrammes() {
    setProgrammes(await getProgrammes())
  }

  async function switchProgramme(id: number) {
    if (programme?.id === id) { setProgModalOpen(false); return }
    try {
      await activateProgramme(id)
      setProgrammes((ps) => ps.map((p) => ({ ...p, active: p.id === id })))
      setDayIndex(0)
      setProgModalOpen(false)
    } catch {
      setProgError('Could not switch programme.')
    }
  }

  async function handleCreateProgramme() {
    const name = newProgName.trim()
    if (!name) return
    try {
      // Exercises start empty unless "keep" is ticked (and the day came from the current programme)
      const startDays: ProgrammeDay[] = newDays.length
        ? newDays.map((d, i) => ({
            name: d.name.trim() || `Day ${i + 1}`,
            exercises: keepExercises && d.src !== null ? days[d.src].exercises : Array(SLOT_COUNT).fill(''),
          }))
        : [BLANK_DAY(1)]
      const created = await createProgramme(name, startDays)
      await activateProgramme(created.id)
      await reloadProgrammes()
      setNewProgName('')
      setDayIndex(0)
      setProgModalOpen(false)
    } catch {
      setProgError('Could not create the programme.')
    }
  }

  async function handleRenameProgramme() {
    const name = renameValue.trim()
    if (!programme || !name || name === programme.name) return
    try {
      await updateProgramme(programme.id, { name })
      setProgrammes((ps) => ps.map((p) => (p.id === programme.id ? { ...p, name } : p)))
    } catch {
      setProgError('Could not rename the programme.')
    }
  }

  async function handleDeleteProgramme() {
    if (!programme || programmes.length <= 1) return
    if (!window.confirm(`Delete programme "${programme.name}"? Logged workouts are not affected.`)) return
    try {
      await deleteProgramme(programme.id)
      await reloadProgrammes()
      setDayIndex(0)
      setProgModalOpen(false)
    } catch {
      setProgError('Could not delete the programme.')
    }
  }

  function moveSlot(idx: number, dir: -1 | 1) {
    const to = idx + dir
    if (to < 0 || to >= slots.length) return
    const next = [...slots]
    ;[next[idx], next[to]] = [next[to], next[idx]]
    setSlots(next)
  }

  function placeExercise(slotIdx: number, name: string) {
    const next = [...slots]
    next[slotIdx] = name
    setSlots(next)
  }

  function clearSlot(slotIdx: number) {
    const next = [...slots]
    next[slotIdx] = ''
    setSlots(next)
  }

  function openNewExercise(name = '', slot: number | null = null) {
    setNewExName(name)
    setNewExSlot(slot)
    setNewExSets('3')
    setNewExReps('10')
    setNewExKg('')
    setNewExUnit('reps')
    setNewExError('')
    setPickerOpen(false)
    setNewExOpen(true)
  }

  async function handleCreateExercise() {
    const name = newExName.trim().replace(/\s+/g, ' ')
    if (!name || newExBusy) return
    if (allEx.some((n) => n.toLowerCase() === name.toLowerCase())) {
      setNewExError('That exercise already exists.')
      return
    }
    setNewExBusy(true)
    try {
      const created = await createCustomExercise({
        name,
        sets: parseInt(newExSets) || 3,
        reps: parseInt(newExReps) || 10,
        kg: kgOf(newExKg),
        unit: newExUnit,
      })
      setCustomEx((prev) => [...prev, created])
      if (newExSlot !== null) placeExercise(newExSlot, created.name)
      setNewExOpen(false)
    } catch {
      setNewExError('Could not save the exercise. Check the server and try again.')
    } finally {
      setNewExBusy(false)
    }
  }

  function openEdit(name: string) {
    const m = meta[name] || { sets: 3, reps: 10, kg: null, note: '', unit: 'reps' as ExerciseUnit }
    setEditFrom(name)
    setEditBuiltin(builtins && allExercises().includes(name))
    setEditName(name)
    setEditSets(String(m.sets))
    setEditReps(String(m.reps))
    setEditKg(showKg(m.kg))
    setEditUnit(m.unit)
    setEditParts(bodyPartsFor(name, savedParts))
    setEditError('')
    setEditMode('edit')
    setMergeQuery('')
    setMergeInto(null)
    setEditOpen(true)
  }

  async function handleSaveEdit() {
    const name = editName.trim().replace(/\s+/g, ' ')
    if (!name || editBusy) return
    const renamed = name !== editFrom
    if (renamed && allEx.some((n) => n.toLowerCase() === name.toLowerCase() && n.toLowerCase() !== editFrom.toLowerCase())) {
      setEditError('That exercise already exists.')
      return
    }
    setEditBusy(true)
    try {
      await editExercise({
        name: editFrom,
        new_name: name,
        sets: parseInt(editSets) || 3,
        reps: parseInt(editReps) || 10,
        kg: kgOf(editKg),
        unit: editUnit,
        builtin: editBuiltin,
        body_parts: editParts,
      })
      loadExerciseLists()
      if (renamed) {
        // Programme slots and logged sets were renamed on the server, so refresh them here
        const [list, day, last] = await Promise.all([getProgrammes(), getWorkouts(today), getBestSets(today)])
        setProgrammes(list)
        setSets(day.sets)
        setBestBy(last)
      }
      setEditOpen(false)
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status
      setEditError(status === 409 ? 'That exercise already exists.' : 'Could not save the exercise. Check the server and try again.')
    } finally {
      setEditBusy(false)
    }
  }

  // Delete from the edit window: an unused exercise goes straight away, one with history has to be merged
  async function handleDeleteFromEdit() {
    const inProgramme = programmes.some((p) => p.days.some((d) => d.exercises.includes(editFrom)))
    if (usedNames.has(editFrom) || inProgramme) {
      setEditMode('merge')
      return
    }
    if (!window.confirm(`Delete "${editFrom}" from your exercises?`)) return
    setEditBusy(true)
    try {
      await removeExercise(editFrom, editBuiltin)
      loadExerciseLists()
      setEditOpen(false)
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status
      if (status === 409) setEditMode('merge')
      else setEditError('Could not delete the exercise. Check the server and try again.')
    } finally {
      setEditBusy(false)
    }
  }

  async function handleMerge() {
    if (!mergeInto) return
    if (!window.confirm(`Move everything logged as "${editFrom}" to "${mergeInto}" and remove "${editFrom}"? This cannot be undone.`)) return
    setEditBusy(true)
    try {
      await mergeExercises(editFrom, mergeInto, editBuiltin)
      loadExerciseLists()
      const [list, day, best] = await Promise.all([getProgrammes(), getWorkouts(today), getBestSets(today)])
      setProgrammes(list)
      setSets(day.sets)
      setBestBy(best)
      setEditOpen(false)
    } catch {
      setEditError('Could not merge the exercises. Check the server and try again.')
    } finally {
      setEditBusy(false)
    }
  }

  async function handleDeleteExercise(e: CustomExercise) {
    if (!window.confirm(`Delete "${e.name}" from your exercises? Logged sets are not affected.`)) return
    try {
      await deleteCustomExercise(e.id)
      setCustomEx((prev) => prev.filter((x) => x.id !== e.id))
    } catch {
      setProgError('Could not delete the exercise.')
    }
  }

  // Open log sheet for an exercise
  async function openLog(name: string) {
    if (confirmed) return
    const m = meta[name] || { sets: 3, reps: 10, kg: null, note: '', unit: 'reps' as ExerciseUnit }
    setLogTarget(name)
    setLogSets(String(m.sets))
    setLogReps(String(m.reps))
    setLogKg(showKg(m.kg))
    setLogHint('')
    setLogSingle(false)
    setLogSuperset('')
    setLogSupersetKg('')
    setLogSupersetReps('')
    setSupersetQuery('')
    setPickerOpen(false)

    // Fetch last logged set for this exercise as a hint
    try {
      const history = await getWorkoutHistory(name, 5)
      const prev = history.sets.filter((s) => s.date !== today)[0]
      if (prev) {
        const dateLabel = prev.date === format(new Date(), 'yyyy-MM-dd')
          ? 'Today'
          : `Last time (${format(new Date(prev.date + 'T12:00'), 'd MMM')})`
        setLogHint(`${dateLabel}: ${liftText(prev.kg)} × ${countLabel(name, prev.reps)}`)
        setLogKg(showKg(prev.kg))
        setLogReps(String(prev.reps))
      } else if (m.kg != null) {
        setLogHint(`Starting weight: ${liftText(m.kg)}`)
      }
    } catch {
      // hint is optional — ignore errors
    }

    setTimeout(() => kgRef.current?.focus(), 50)
  }

  async function handleLogSubmit() {
    if (!logTarget || loggingPending) return
    const reps = parseInt(logReps)
    const n = parseInt(logSets)
    if (!reps || !n) return
    const kg = kgOf(logKg) ?? undefined
    setLoggingPending(true)
    try {
      const saved: WorkoutSet[] = []
      for (let i = 0; i < n; i++) {
        const s = await addWorkoutSet({
          date: today,
          exercise: logTarget,
          kg,
          reps,
          single_leg: logSingle || undefined,
          superset_with: logSuperset || undefined,
          superset_kg: logSuperset && logSupersetKg ? liftToKg(parseFloat(logSupersetKg), weightUnit) : undefined,
          superset_reps: logSuperset ? parseInt(logSupersetReps) || reps : undefined,
        })
        saved.push(s)
      }
      setSets((prev) => [...prev, ...saved])
      setLogTarget(null)
    } catch {
      // keep sheet open — user can retry
    } finally {
      setLoggingPending(false)
    }
  }

  async function handleDeleteSet(id: number) {
    setSets((prev) => prev.filter((s) => s.id !== id))
    try {
      await deleteWorkoutSet(id)
    } catch {
      const r = await getWorkouts(today)
      setSets(r.sets)
    }
  }

  async function handleNoteBlur() {
    if (confirmed || note === savedNote) return
    try {
      await saveWorkoutNote(today, note)
      setSavedNote(note)
      setDayError('')
    } catch {
      setDayError('Could not save the note. Check the server and try again.')
    }
  }

  async function handleConfirm(next: boolean) {
    setDayBusy(true)
    setDayError('')
    try {
      await setWorkoutDayConfirmed(today, next, next ? note : undefined)
      setConfirmed(next)
      if (next) setSavedNote(note.trim())
      if (next) setNote(note.trim())
      setLogTarget(null)
      setPickerOpen(false)
    } catch {
      setDayError(next ? 'Could not save the day.' : 'Could not reopen the day.')
    } finally {
      setDayBusy(false)
    }
  }

  const canSaveDay = sets.length > 0 || note.trim().length > 0

  const setsForExercise = (name: string) => sets.filter((s) => s.exercise === name)
  const formatSet = (s: WorkoutSet) => `${liftText(s.kg)} × ${countLabel(s.exercise, s.reps)}${s.single_leg ? ' single leg' : ''}`
  const formatSetFull = (s: WorkoutSet) =>
    formatSet(s) +
    (s.superset_with
      ? ` + ${s.superset_with} ${liftText(s.superset_kg)} × ${countLabel(s.superset_with, s.superset_reps ?? s.reps)}`
      : '')

  // Built-ins (minus renamed ones), your own, and anything ever logged or put in a programme
  const allEx = useMemo(
    () => Array.from(new Set([
      ...(builtins ? allExercises() : []).filter((n) => !hiddenEx.has(n)),
      ...customEx.map((e) => e.name),
      ...usedEx.map((e) => e.name),
    ])).sort((a, b) => a.localeCompare(b)),
    [customEx, usedEx, hiddenEx, builtins],
  )
  const customNames = new Set(customEx.map((e) => e.name))
  const usedNames = new Set(usedEx.map((e) => e.name))
  const lastDoneBy = useMemo(() => {
    const m: Record<string, string | null> = {}
    usedEx.forEach((e) => { m[e.name] = e.last_date })
    return m
  }, [usedEx])
  const partsOf = (name: string) => bodyPartsFor(name, savedParts)

  // Matches the name or a body part ("biceps"). The list is always in alphabetical order.
  function searchExercises(query: string, part: PartFilterValue): string[] {
    const q = query.trim().toLowerCase()
    const found = allEx.filter((n) => {
      const parts = partsOf(n)
      if (part === 'untagged' ? parts.length > 0 : part !== null && !parts.includes(part)) return false
      return !q || n.toLowerCase().includes(q) || parts.some((p) => p.toLowerCase().includes(q))
    })
    return found
  }
  const filteredLib = searchExercises(libQuery, libPart)
  const filteredPicker = searchExercises(pickerQuery, pickerPart)

  // Second line under an exercise name: its muscle groups and when it was last logged
  const exerciseDetail = (name: string) => {
    const parts = partsOf(name).join(', ')
    const last = lastDoneBy[name]
    const when = last ? `done ${daysAgoLabel(last)}` : 'not logged yet'
    return parts ? `${parts} · ${when}` : when
  }

  return (
    <section>
      {noProgramme ? (
        <Card>
          <div style={{ padding: '10px 0 4px', fontWeight: 700 }}>No workout programme yet</div>
          <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '0 0 var(--space-4)', lineHeight: 1.5 }}>
            Make your own: give it a name, choose how many days it has, then fill each day with your exercises.
          </p>
          {progError && <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '0 0 8px' }}>{progError}</p>}
          <button
            onClick={() => {
              setRenameValue('')
              setNewDays([{ name: 'Day 1', src: null }])
              setProgModalOpen(true)
            }}
            style={goldBtnStyle}
          >
            Create your first programme
          </button>
        </Card>
      ) : (
      <>
      {/* ── Save day ── */}
      <div style={{ marginBottom: 'var(--space-4)' }}>
        {confirmed ? (
          <button onClick={() => handleConfirm(false)} disabled={dayBusy} style={{ ...outlineBtnStyle, width: '100%' }}>
            Reopen day
          </button>
        ) : (
          <button
            onClick={() => handleConfirm(true)}
            disabled={dayBusy || loading || error || !canSaveDay}
            style={{
              ...outlineBtnStyle,
              width: '100%',
              opacity: dayBusy || loading || error || !canSaveDay ? 0.5 : 1,
              cursor: dayBusy || loading || error || !canSaveDay ? 'not-allowed' : 'pointer',
            }}
          >
            Save day
          </button>
        )}
        {confirmed && (
          <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '8px 0 0' }}>
            Today is saved. Reopen the day to make changes.
          </p>
        )}
        {dayError && (
          <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '8px 0 0' }}>{dayError}</p>
        )}
      </div>

      {/* ── Plan card ── */}
      <Card>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '10px 0 4px' }}>
          <button
            onClick={() => {
              setRenameValue(programme?.name ?? '')
              setNewDays(days.map((d, i) => ({ name: d.name, src: i })))
              setProgModalOpen(true)
            }}
            style={{ ...panelTitleStyle, background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'var(--color-text-primary)', textAlign: 'left' }}
            aria-label="Choose programme"
          >
            {programme?.name ?? 'Workout'} <span style={{ color: 'var(--color-text-muted)', fontWeight: 400 }}>▾</span>
          </button>
          <button onClick={() => setReorder((r) => !r)} style={linkBtnStyle}>
            {reorder ? 'Done' : 'Edit'}
          </button>
        </div>

        <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', marginBottom: 8 }}>
          Tap a slot to pick an exercise. Tap Log to enter sets.
        </p>

        {/* Day chips */}
        <div style={chipRowStyle}>
          {days.map((d, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              {reorder && (
                <button
                  onClick={() => moveDay(i, -1)}
                  disabled={i === 0}
                  style={{ ...arrowBtnStyle, opacity: i === 0 ? 0.3 : 1 }}
                  aria-label={`Move ${d.name} earlier`}
                >
                  ◀
                </button>
              )}
              <button
                onClick={() => switchDay(i)}
                style={i === di ? selectedChipStyle : chipStyle}
              >
                {d.name}
              </button>
              {reorder && (
                <button
                  onClick={() => moveDay(i, 1)}
                  disabled={i === days.length - 1}
                  style={{ ...arrowBtnStyle, opacity: i === days.length - 1 ? 0.3 : 1 }}
                  aria-label={`Move ${d.name} later`}
                >
                  ▶
                </button>
              )}
            </div>
          ))}
          {reorder && days.length < 7 && (
            <button onClick={addDay} style={chipStyle}>+ Day</button>
          )}
        </div>

        {reorder && days[di] && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '0 0 8px' }}>
            <input
              value={days[di].name}
              onChange={(e) => renameDayLocal(e.target.value)}
              onBlur={commitDayName}
              maxLength={40}
              aria-label="Day name"
              style={{ ...inputStyle, marginTop: 0, flex: 1 }}
            />
            {days.length > 1 && (
              <button onClick={deleteDay} style={linkBtnStyle}>Delete day</button>
            )}
          </div>
        )}

        {progError && (
          <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '0 0 8px' }}>{progError}</p>
        )}

        {/* Slots */}
        {loading || progLoading ? (
          [0,1,2,3].map((i) => <SkeletonSlot key={i} />)
        ) : error ? (
          <ErrorRow />
        ) : (
          slots.map((name, slotIdx) => {
            const m = name ? meta[name] : null
            const done = name ? setsForExercise(name) : []
            const target = m?.sets ?? 0
            const isDone = done.length >= target && target > 0

            return (
              <div key={slotIdx} style={slotRowStyle}>
                {/* Slot number */}
                <span style={slotNumStyle}>{slotIdx + 1}</span>

                {/* Exercise button */}
                <button
                  style={{ ...slotBtnStyle, cursor: confirmed ? 'default' : 'pointer' }}
                  disabled={confirmed}
                  onClick={() => {
                    if (name) openLog(name)
                    else {
                      setPickerSlot(slotIdx)
                      setPickerQuery('')
                      setPickerPart(null)
                      setPickerOpen(true)
                      setLogTarget(null)
                    }
                  }}
                >
                  {name ? (
                    <>
                      <span>{name}</span>
                      <small style={{ display: 'block', color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)', marginTop: 2 }}>
                        {m?.note || `${m?.sets} × ${countLabel(name, m?.reps ?? 0)}`}
                        {bestBy[name] && (
                          <span style={{ color: 'var(--color-accent-dark)' }}>
                            {` · Best: ${bestBy[name].kg != null ? formatLift(bestBy[name].kg as number, weightUnit) + (bestBy[name].assisted ? ' assist' : '') : 'BW'} × ${countLabel(name, bestBy[name].reps)}`}
                          </span>
                        )}
                        {done.length > 0 && `, done: ${done.map((x) => formatSet(x).replace(' single leg', ' SL') + (x.superset_with ? ' SS' : '')).join(', ')}`}
                      </small>
                    </>
                  ) : (
                    <span style={{ color: 'var(--color-text-muted)' }}>Tap to choose exercise</span>
                  )}
                </button>

                {/* Reorder arrows */}
                {reorder && (
                  <>
                    <button
                      onClick={() => moveSlot(slotIdx, -1)}
                      disabled={slotIdx === 0}
                      style={{ ...arrowBtnStyle, opacity: slotIdx === 0 ? 0.3 : 1 }}
                      aria-label="Move up"
                    >
                      ▲
                    </button>
                    <button
                      onClick={() => moveSlot(slotIdx, 1)}
                      disabled={slotIdx === slots.length - 1}
                      style={{ ...arrowBtnStyle, opacity: slotIdx === slots.length - 1 ? 0.3 : 1 }}
                      aria-label="Move down"
                    >
                      ▼
                    </button>
                  </>
                )}

                {/* Log / Done button */}
                {name && !reorder && !confirmed && (
                  <button
                    style={isDone ? doneChipStyle : logChipStyle}
                    onClick={() => openLog(name)}
                  >
                    {isDone ? 'Done ✓' : done.length > 0 ? 'Log more' : 'Log'}
                  </button>
                )}

                {/* Clear slot */}
                {name && !reorder && !confirmed && (
                  <button
                    onClick={() => clearSlot(slotIdx)}
                    style={clearBtnStyle}
                    aria-label="Clear slot"
                  >
                    ×
                  </button>
                )}
              </div>
            )
          })
        )}
      </Card>

      {/* ── Notes ── */}
      <Card style={{ marginTop: 'var(--space-4)' }}>
        <div style={{ padding: '10px 0 4px' }}>
          <h2 style={panelTitleStyle}>Notes</h2>
          <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', marginTop: 2 }}>
            Why weights dropped, a missed session, how it felt.
          </p>
        </div>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onBlur={handleNoteBlur}
          disabled={confirmed}
          rows={3}
          placeholder="Add a note for today…"
          style={{ ...inputStyle, margin: '8px 0 0', resize: 'vertical', fontFamily: 'inherit', opacity: confirmed ? 0.7 : 1 }}
        />
      </Card>

      </>
      )}
      {/* ── New exercise modal ── */}
      <Modal open={newExOpen} onClose={() => setNewExOpen(false)} title="New exercise">
        <label style={labelStyle}>
          Name
          <input
            value={newExName}
            onChange={(e) => { setNewExName(e.target.value); setNewExError('') }}
            maxLength={80}
            style={inputStyle}
            autoFocus
          />
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
          <label style={labelStyle}>
            Sets
            <input type="number" inputMode="numeric" value={newExSets} onChange={(e) => setNewExSets(e.target.value)} style={inputStyle} />
          </label>
          <label style={labelStyle}>
            {newExUnit === 'seconds' ? 'Seconds' : 'Reps'}
            <input type="number" inputMode="numeric" value={newExReps} onChange={(e) => setNewExReps(e.target.value)} style={inputStyle} />
          </label>
          <label style={labelStyle}>
            {lu}
            <input type="number" inputMode="decimal" step="0.1" value={newExKg} onChange={(e) => setNewExKg(e.target.value)} style={inputStyle} placeholder="BW" />
          </label>
        </div>
        <UnitToggle value={newExUnit} onChange={setNewExUnit} />
        {newExError && (
          <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: 0 }}>{newExError}</p>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 4 }}>
          <button onClick={() => setNewExOpen(false)} style={outlineBtnStyle}>Cancel</button>
          <button
            onClick={handleCreateExercise}
            disabled={!newExName.trim() || newExBusy}
            style={{ ...goldBtnStyle, opacity: !newExName.trim() || newExBusy ? 0.5 : 1 }}
          >
            {newExBusy ? 'Saving…' : newExSlot !== null ? 'Add to slot' : 'Add exercise'}
          </button>
        </div>
      </Modal>

      {/* ── Edit exercise modal ── */}
      <Modal open={editOpen} onClose={() => setEditOpen(false)} title={editMode === 'merge' ? 'Merge exercise' : 'Edit exercise'}>
      {editMode === 'merge' ? (
        <>
          <p style={{ margin: 0, fontSize: 'var(--text-sm)' }}>
            <b>{editFrom}</b> has logged sets or is in a programme, so it can't just be deleted. Merge it into the exercise it duplicates: its sets, superset partners and programme slots move there, and this name is removed.
          </p>
          <input
            type="search"
            placeholder="Search for the exercise to keep…"
            value={mergeQuery}
            onChange={(e) => setMergeQuery(e.target.value)}
            style={inputStyle}
            autoFocus
          />
          <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
            {allEx
              .filter((n) => n !== editFrom && n.toLowerCase().includes(mergeQuery.trim().toLowerCase()))
              .map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setMergeInto(n)}
                  style={{
                    ...libRowBtnStyle,
                    padding: '10px 12px',
                    fontSize: 'var(--text-sm)',
                    backgroundColor: mergeInto === n ? 'var(--color-accent-light)' : 'transparent',
                    fontWeight: mergeInto === n ? 700 : 400,
                    borderTop: '1px solid var(--color-border)',
                  }}
                >
                  {n}
                </button>
              ))}
          </div>
          {editError && <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: 0 }}>{editError}</p>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <button onClick={() => { setEditMode('edit'); setMergeInto(null) }} disabled={editBusy} style={outlineBtnStyle}>Back</button>
            <button
              onClick={handleMerge}
              disabled={!mergeInto || editBusy}
              style={{ ...goldBtnStyle, opacity: !mergeInto || editBusy ? 0.5 : 1 }}
            >
              {editBusy ? 'Merging…' : mergeInto ? 'Merge' : 'Choose one'}
            </button>
          </div>
        </>
      ) : (
        <>
        <label style={labelStyle}>
          Name
          <input
            value={editName}
            onChange={(e) => { setEditName(e.target.value); setEditError('') }}
            maxLength={80}
            style={inputStyle}
            autoFocus
          />
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
          <label style={labelStyle}>
            Sets
            <input type="number" inputMode="numeric" value={editSets} onChange={(e) => setEditSets(e.target.value)} style={inputStyle} />
          </label>
          <label style={labelStyle}>
            {editUnit === 'seconds' ? 'Seconds' : 'Reps'}
            <input type="number" inputMode="numeric" value={editReps} onChange={(e) => setEditReps(e.target.value)} style={inputStyle} />
          </label>
          <label style={labelStyle}>
            {lu}
            <input type="number" inputMode="decimal" step="0.1" value={editKg} onChange={(e) => setEditKg(e.target.value)} style={inputStyle} placeholder="BW" />
          </label>
        </div>
        <UnitToggle value={editUnit} onChange={setEditUnit} />
        <div>
          <span style={{ ...labelStyle, display: 'block', marginBottom: 6 }}>Body parts</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {BODY_PARTS.map((p) => {
              const on = editParts.includes(p)
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setEditParts((cur) => (on ? cur.filter((x) => x !== p) : BODY_PARTS.filter((x) => x === p || cur.includes(x))))}
                  style={{ ...(on ? selectedChipStyle : chipStyle), padding: '4px 10px' }}
                >
                  {p}
                </button>
              )
            })}
          </div>
        </div>
        {editName.trim() !== editFrom && (
          <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: 0 }}>
            The new name is also applied to sets you have already logged and to your programmes.
          </p>
        )}
        <div>
          <button type="button" onClick={handleDeleteFromEdit} disabled={editBusy} style={{ ...linkBtnStyle, color: 'var(--color-text-muted)' }}>
            Delete this exercise
          </button>
        </div>
        {editError && (
          <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: 0 }}>{editError}</p>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 4 }}>
          <button onClick={() => setEditOpen(false)} style={outlineBtnStyle}>Cancel</button>
          <button
            onClick={handleSaveEdit}
            disabled={!editName.trim() || editBusy}
            style={{ ...goldBtnStyle, opacity: !editName.trim() || editBusy ? 0.5 : 1 }}
          >
            {editBusy ? 'Saving…' : 'Save'}
          </button>
        </div>
              </>
      )}
      </Modal>

      {/* ── Programmes modal ── */}
      <Modal open={progModalOpen} onClose={() => setProgModalOpen(false)} title="Programmes">
        <div style={{ maxHeight: 180, overflowY: 'auto' }}>
          {programmes.map((p) => (
            <button
              key={p.id}
              onClick={() => switchProgramme(p.id)}
              style={{ ...libRowBtnStyle, display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--color-border)' }}
            >
              <span>{p.name}</span>
              {p.id === programme?.id && (
                <span style={{ color: 'var(--color-accent-dark)', fontWeight: 700, fontSize: 'var(--text-xs)' }}>In use</span>
              )}
            </button>
          ))}
        </div>

        {programme && (
        <label style={labelStyle}>
          Rename current
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              maxLength={60}
              style={inputStyle}
            />
            <button onClick={handleRenameProgramme} style={{ ...outlineBtnStyle, marginTop: 4, padding: '8px 14px' }}>Save</button>
          </div>
        </label>
        )}

        <label style={labelStyle}>
          New programme name
          <input
            value={newProgName}
            onChange={(e) => setNewProgName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleCreateProgramme()}
            placeholder="e.g. Push / Pull / Legs"
            maxLength={60}
            style={inputStyle}
          />
        </label>
        <div style={labelStyle}>
          Days in the new programme
          {newDays.map((d, i) => (
            <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                value={d.name}
                onChange={(e) => setNewDays((prev) => prev.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                maxLength={40}
                placeholder={`Day ${i + 1} (e.g. Push, Back, Legs)`}
                aria-label={`Day ${i + 1} name`}
                style={inputStyle}
              />
              {newDays.length > 1 && (
                <button
                  onClick={() => setNewDays((prev) => prev.filter((_, j) => j !== i))}
                  style={clearBtnStyle}
                  aria-label={`Remove day ${i + 1}`}
                >
                  ×
                </button>
              )}
            </div>
          ))}
          {newDays.length < 7 && (
            <button
              onClick={() => setNewDays((prev) => [...prev, { name: `Day ${prev.length + 1}`, src: null }])}
              style={{ ...linkBtnStyle, marginTop: 6 }}
            >
              + Add day
            </button>
          )}
        </div>
        <label style={{ ...labelStyle, display: 'flex', gap: 8, alignItems: 'center' }}>
          <input type="checkbox" checked={keepExercises} onChange={(e) => setKeepExercises(e.target.checked)} />
          Keep the current exercises (otherwise they start empty)
        </label>
        <button
          onClick={handleCreateProgramme}
          disabled={!newProgName.trim()}
          style={{ ...goldBtnStyle, opacity: newProgName.trim() ? 1 : 0.5, cursor: newProgName.trim() ? 'pointer' : 'not-allowed' }}
        >
          Create programme
        </button>

        {programmes.length > 1 && (
          <button onClick={handleDeleteProgramme} style={{ ...linkBtnStyle, alignSelf: 'flex-start', marginTop: 4 }}>
            Delete current programme
          </button>
        )}
      </Modal>

      {/* ── Log modal ── */}
      <Modal open={!!logTarget} onClose={() => setLogTarget(null)} title={logTarget ?? ''}>
        {logTarget && (<>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
            <label style={labelStyle}>
              Weight ({lu})
              <input
                ref={kgRef}
                type="number"
                inputMode="decimal"
                step="0.1"
                value={logKg}
                onChange={(e) => setLogKg(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleLogSubmit()}
                style={inputStyle}
                placeholder="BW"
              />
            </label>
            <label style={labelStyle}>
              {unitOf(logTarget) === 'seconds' ? 'Seconds' : 'Reps'}
              <input
                type="number"
                inputMode="numeric"
                value={logReps}
                onChange={(e) => setLogReps(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleLogSubmit()}
                style={inputStyle}
              />
            </label>
          </div>

          <label style={labelStyle}>
            Sets
            <input
              type="number"
              inputMode="numeric"
              value={logSets}
              onChange={(e) => setLogSets(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleLogSubmit()}
              style={inputStyle}
            />
          </label>

          <label style={{ ...labelStyle, display: 'flex', gap: 8, alignItems: 'center', marginTop: 10 }}>
            <input type="checkbox" checked={logSingle} onChange={(e) => setLogSingle(e.target.checked)} />
            Single leg / one side
          </label>

          {/* Superset (optional): search by name, partner has its own weight */}
          <div style={{ marginTop: 10 }}>
            <span style={labelStyle}>Superset with (optional)</span>
            {logSuperset ? (
              <>
                <div style={{ ...inputStyle, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <span>{logSuperset}</span>
                  <button
                    onClick={() => { setLogSuperset(''); setLogSupersetKg(''); setLogSupersetReps(''); setSupersetQuery('') }}
                    style={clearBtnStyle}
                    aria-label="Remove superset"
                  >
                    ×
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 6 }}>
                  <label style={labelStyle}>
                    Weight ({lu})
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      value={logSupersetKg}
                      onChange={(e) => setLogSupersetKg(e.target.value)}
                      style={inputStyle}
                      placeholder="BW"
                    />
                  </label>
                  <label style={labelStyle}>
                    {unitOf(logSuperset) === 'seconds' ? 'Seconds' : 'Reps'}
                    <input
                      type="number"
                      inputMode="numeric"
                      value={logSupersetReps}
                      onChange={(e) => setLogSupersetReps(e.target.value)}
                      style={inputStyle}
                    />
                  </label>
                </div>
              </>
            ) : (
              <>
                <input
                  type="search"
                  value={supersetQuery}
                  onChange={(e) => setSupersetQuery(e.target.value)}
                  placeholder="Search exercises…"
                  style={inputStyle}
                />
                {supersetQuery.trim() && (
                  <div style={{ maxHeight: 150, overflowY: 'auto', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', marginTop: 4 }}>
                    {allEx
                      .filter((n) => n !== logTarget && n.toLowerCase().includes(supersetQuery.trim().toLowerCase()))
                      .slice(0, 8)
                      .map((n) => (
                        <button
                          key={n}
                          onClick={() => {
                            setLogSuperset(n)
                            setLogSupersetKg(showKg(meta[n]?.kg))
                            setLogSupersetReps(logReps)
                            setSupersetQuery('')
                          }}
                          style={{ ...libRowBtnStyle, padding: '10px 12px', fontSize: 'var(--text-sm)' }}
                        >
                          {n}
                        </button>
                      ))}
                  </div>
                )}
              </>
            )}
          </div>

          {logHint && (
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-accent-dark)', marginTop: 6, minHeight: 18 }}>
              {logHint}
            </p>
          )}

          {/* Logged sets today for this exercise */}
          {setsForExercise(logTarget).length > 0 && (
            <div style={{ marginTop: 10 }}>
              {setsForExercise(logTarget).map((s) => (
                <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderTop: '1px solid var(--color-border)', fontSize: 'var(--text-sm)' }}>
                  <span>{formatSetFull(s)}</span>
                  <button onClick={() => handleDeleteSet(s.id)} style={clearBtnStyle} aria-label="Remove set">×</button>
                </div>
              ))}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
            <button onClick={() => setLogTarget(null)} style={outlineBtnStyle}>Cancel</button>
            <button
              onClick={handleLogSubmit}
              disabled={loggingPending || !logReps}
              style={{ ...goldBtnStyle, opacity: loggingPending || !logReps ? 0.5 : 1, cursor: loggingPending || !logReps ? 'not-allowed' : 'pointer' }}
            >
              {loggingPending ? 'Saving…' : 'Add sets'}
            </button>
          </div>
        </>)}
      </Modal>

      {/* ── Exercise picker modal (empty slot tap) ── */}
      <Modal open={pickerOpen && pickerSlot !== null} onClose={() => setPickerOpen(false)} title="Choose exercise">
        <input
          type="search"
          placeholder="Search…"
          value={pickerQuery}
          onChange={(e) => setPickerQuery(e.target.value)}
          style={{ ...inputStyle, marginBottom: 8 }}
          autoFocus
        />
        <PartFilter value={pickerPart} onChange={setPickerPart} />
        <div style={{ maxHeight: 300, overflowY: 'auto' }}>
          {pickerQuery.trim() && !allEx.some((n) => n.toLowerCase() === pickerQuery.trim().toLowerCase()) && (
            <button
              onClick={() => openNewExercise(pickerQuery.trim(), pickerSlot)}
              style={{ ...libRowBtnStyle, color: 'var(--color-accent-dark)', fontWeight: 600 }}
            >
              + Create "{pickerQuery.trim()}"
            </button>
          )}
          {filteredPicker.map((name) => (
            <button
              key={name}
              onClick={() => {
                if (pickerSlot !== null) placeExercise(pickerSlot, name)
                setPickerOpen(false)
              }}
              style={libRowBtnStyle}
            >
              {name}
              {slots.includes(name) && (
                <span style={{ color: 'var(--color-accent-dark)', fontWeight: 700, fontSize: 'var(--text-xs)', marginLeft: 8 }}>
                  in workout
                </span>
              )}
              <small style={detailStyle}>{exerciseDetail(name)}</small>
            </button>
          ))}
          {filteredPicker.length === 0 && (
            <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '8px 0' }}>No exercises match.</p>
          )}
        </div>
      </Modal>

      {/* ── Exercise library ── */}
      <Card style={{ marginTop: 'var(--space-4)' }}>
        <div style={{ padding: '10px 0 4px' }}>
          <h2 style={panelTitleStyle}>Exercises</h2>
          <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', marginTop: 2 }}>
            Tap a name to log it. Pick a body part to narrow the list. Each shows when you last did it. Edit renames an exercise, changes its body parts, counts it in seconds or deletes it.
          </p>
          <button onClick={() => openNewExercise()} style={{ ...linkBtnStyle, marginTop: 6 }}>+ Add exercise</button>
        </div>

        <input
          type="search"
          placeholder="Search exercises…"
          value={libQuery}
          onChange={(e) => setLibQuery(e.target.value)}
          style={{ ...inputStyle, margin: '8px 0' }}
        />
        <PartFilter value={libPart} onChange={setLibPart} />

        <div style={{ maxHeight: 320, overflowY: 'auto' }}>
          {filteredLib.map((name) => (
            <div key={name} style={{ display: 'flex', alignItems: 'center', borderTop: '1px solid var(--color-border)' }}>
              <button
                style={libRowBtnStyle}
                onClick={() => openLog(name)}
              >
                {name}
                {slots.includes(name) && (
                  <span style={{ color: 'var(--color-accent-dark)', fontWeight: 700, fontSize: 'var(--text-xs)', marginLeft: 8 }}>
                    in workout
                  </span>
                )}
                <small style={detailStyle}>{exerciseDetail(name)}</small>
              </button>
              <button
                onClick={() => openEdit(name)}
                style={{ ...linkBtnStyle, padding: '0 8px' }}
                aria-label={`Edit ${name}`}
              >
                Edit
              </button>
              {customNames.has(name) && !usedNames.has(name) && (
                <button
                  onClick={() => handleDeleteExercise(customEx.find((e) => e.name === name)!)}
                  style={clearBtnStyle}
                  aria-label={`Delete ${name}`}
                >
                  ×
                </button>
              )}
            </div>
          ))}
          {filteredLib.length === 0 && (
            <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '8px 0' }}>No exercises match.</p>
          )}
        </div>
      </Card>
    </section>
  )
}

// ── Sub-components ─────────────────────────────────────────────────────────────

type PartFilterValue = BodyPart | 'untagged' | null

/** "3 days ago" style label for the date an exercise was last logged. */
function daysAgoLabel(date: string): string {
  const days = differenceInCalendarDays(new Date(), parseISO(date))
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 14) return `${days} days ago`
  if (days < 60) return `${Math.round(days / 7)} weeks ago`
  return `${Math.round(days / 30)} months ago`
}

/** Tap a body part to show only its exercises; tap it again to clear. */
function PartFilter({ value, onChange }: { value: PartFilterValue; onChange: (v: PartFilterValue) => void }) {
  const options: Array<{ key: PartFilterValue; label: string }> = [
    ...BODY_PARTS.map((p) => ({ key: p as PartFilterValue, label: p })),
    { key: 'untagged', label: 'No body part' },
  ]
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '0 0 8px' }} role="group" aria-label="Filter by body part">
      {options.map((o) => (
        <button
          key={o.label}
          type="button"
          onClick={() => onChange(value === o.key ? null : o.key)}
          aria-pressed={value === o.key}
          style={{ ...(value === o.key ? selectedChipStyle : chipStyle), padding: '4px 10px', fontSize: 'var(--text-xs)' }}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

const detailStyle: React.CSSProperties = {
  display: 'block',
  color: 'var(--color-text-muted)',
  fontSize: 'var(--text-xs)',
  marginTop: 2,
  fontWeight: 400,
}

function UnitToggle({ value, onChange }: { value: ExerciseUnit; onChange: (u: ExerciseUnit) => void }) {
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 'var(--text-sm)' }}>
      <span style={{ color: 'var(--color-text-secondary)' }}>Counted in</span>
      {(['reps', 'seconds'] as const).map((u) => (
        <button
          key={u}
          type="button"
          onClick={() => onChange(u)}
          style={value === u ? selectedChipStyle : chipStyle}
        >
          {u === 'reps' ? 'Reps' : 'Seconds'}
        </button>
      ))}
    </div>
  )
}

function SkeletonSlot() {
  return (
    <div style={{
      height: 52,
      borderTop: '1px solid var(--color-border)',
      animation: 'pulse 1.5s ease-in-out infinite',
    }} />
  )
}

function ErrorRow() {
  return (
    <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', padding: '12px 0' }}>
      Server not reachable — start the server and refresh.
    </p>
  )
}

// ── Styles ────────────────────────────────────────────────────────────────────

const panelTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 'var(--text-base)',
  fontWeight: 700,
}

const linkBtnStyle: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: 'var(--color-accent-dark)',
  fontSize: 'var(--text-sm)',
  fontWeight: 500,
  cursor: 'pointer',
  padding: 0,
}

const chipRowStyle: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  margin: '8px 0',
}

const chipStyle: React.CSSProperties = {
  border: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
  borderRadius: 'var(--radius-full)',
  padding: '6px 14px',
  fontSize: 'var(--text-sm)',
  cursor: 'pointer',
  color: 'var(--color-text-primary)',
}

const selectedChipStyle: React.CSSProperties = {
  ...chipStyle,
  background: 'var(--color-accent-light)',
  borderColor: 'var(--color-accent)',
  color: 'var(--color-accent-dark)',
  fontWeight: 600,
}

const slotRowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 0',
  borderTop: '1px solid var(--color-border)',
}

const slotNumStyle: React.CSSProperties = {
  width: 24,
  height: 24,
  flexShrink: 0,
  borderRadius: '50%',
  background: 'var(--color-bg)',
  color: 'var(--color-text-muted)',
  fontSize: 'var(--text-xs)',
  display: 'grid',
  placeItems: 'center',
}

const slotBtnStyle: React.CSSProperties = {
  flex: 1,
  textAlign: 'left',
  background: 'none',
  border: 0,
  padding: '4px 0',
  cursor: 'pointer',
  fontSize: 'var(--text-base)',
  color: 'var(--color-text-primary)',
  lineHeight: 1.3,
}

const logChipStyle: React.CSSProperties = {
  border: '1px solid var(--color-border)',
  background: 'var(--color-accent)',
  color: '#171717',
  borderRadius: 10,
  padding: '5px 11px',
  fontSize: 'var(--text-sm)',
  fontWeight: 500,
  cursor: 'pointer',
  flexShrink: 0,
}

const doneChipStyle: React.CSSProperties = {
  ...logChipStyle,
  background: 'var(--color-success-light)',
  color: 'var(--color-success)',
  border: '1px solid var(--color-success)',
}

const arrowBtnStyle: React.CSSProperties = {
  border: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
  color: 'var(--color-text-muted)',
  borderRadius: 8,
  fontSize: 11,
  width: 28,
  height: 28,
  padding: 0,
  cursor: 'pointer',
  flexShrink: 0,
}

const clearBtnStyle: React.CSSProperties = {
  border: 0,
  background: 'none',
  color: 'var(--color-text-muted)',
  fontSize: 20,
  padding: '0 4px',
  lineHeight: 1,
  cursor: 'pointer',
  flexShrink: 0,
}

const goldBtnStyle: React.CSSProperties = {
  border: 0,
  borderRadius: 'var(--radius-xl)',
  background: 'var(--color-accent)',
  color: '#171717',
  padding: '12px 16px',
  fontWeight: 500,
  fontSize: 'var(--text-sm)',
  cursor: 'pointer',
}

const outlineBtnStyle: React.CSSProperties = {
  borderRadius: 'var(--radius-xl)',
  border: '1.5px solid var(--color-accent)',
  color: 'var(--color-accent-dark)',
  background: 'none',
  padding: '12px 16px',
  fontWeight: 500,
  fontSize: 'var(--text-sm)',
  cursor: 'pointer',
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-base)',
  backgroundColor: 'var(--color-bg)',
  color: 'var(--color-text-primary)',
  outline: 'none',
  marginTop: 4,
}

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 'var(--text-sm)',
  color: 'var(--color-text-muted)',
  marginTop: 4,
}

const libRowBtnStyle: React.CSSProperties = {
  flex: 1,
  textAlign: 'left',
  background: 'none',
  border: 0,
  padding: '11px 0',
  fontSize: 'var(--text-base)',
  cursor: 'pointer',
  color: 'var(--color-text-primary)',
  width: '100%',
}
