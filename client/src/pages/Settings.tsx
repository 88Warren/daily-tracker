import React, { useEffect, useRef, useState } from 'react'
import { Card } from '../components/Card'
import { Modal } from '../components/Modal'
import { getYearlyGoals, getWeeklyGoals, updateYearlyTarget, updateWeeklyTarget, stopTrackingGoal, getUntrackedGoals, trackGoalAgain } from '../api/goals'
import type { UntrackedGoal } from '../api/goals'
import { getSettings, updateSettings } from '../api/settings'
import { NotificationSettings } from '../components/NotificationSettings'
import { GarminSettings } from '../components/GarminSettings'
import { AppleHealthSettings } from '../components/AppleHealthSettings'
import { UnitsSettings } from '../components/UnitsSettings'
import { useUnits } from '../components/UnitsContext'
import { fromMiles, toMiles, isMilesUnit, distanceLabel, formatWeight } from '../utils/units'
import type { WeightUnit } from '../utils/units'
import { useWeightEntry } from '../components/WeightInput'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { useAuth } from '../components/AuthContext'
import { TrackersSettings } from '../components/TrackersSettings'
import { BuiltInTrackersSettings } from '../components/BuiltInTrackersSettings'
import { useTrackers } from '../components/TrackersContext'
import { AddGoalFlow } from '../components/AddGoalFlow'
import { ACCENTS, DEFAULT_ACCENT, applyAccent, deriveCustomAccent, isAccent, isHexColour } from '../utils/accents'
import type { AccentKey } from '../utils/accents'
import { FitnessGoalsSettings } from '../components/FitnessGoals'
import { ExtrasFields, NO_EXTRAS, extrasValid } from '../components/GoalExtras'
import { ReminderFields } from '../components/ReminderFields'
import { getBackupInfo, runBackupNow } from '../api/backup'
import type { BackupInfo } from '../api/backup'
import { getCustomGoals, createCustomGoal, updateCustomGoal, deleteCustomGoal, getGoalSources } from '../api/customGoals'
import type { GoalSource } from '../api/customGoals'
import { useLayout } from '../components/LayoutContext'
import { cardsFor } from '../cardCatalog'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'
import type {
  YearlyGoal, WeeklyGoal, AppSettings, CustomGoal, CustomGoalInput,
  GoalPeriod, GoalInputType, GoalDisplay, GoalDirection,
} from '../types'

type SaveState = 'idle' | 'saving' | 'saved' | 'error'
type YearlyEdit = { target: string; q1: string; q2: string; q3: string; q4: string }

type CardKey = 'goals' | 'builtin' | 'year'

const PERIOD_NOUN: Record<GoalPeriod, string> = { day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly' }

function formatBackupTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function Settings() {
  const { user } = useAuth()
  // Push reminders and Garmin belong to the owner's account only
  const notOwner = !!user && !user.isOwner
  // Run and walk targets are kept in miles; they are shown and typed in the chosen distance unit
  const units = useUnits()
  const shownTarget = (unit: string, n: number) => (isMilesUnit(unit) ? Math.round(fromMiles(n, units.distance) * 100) / 100 : n)
  const savedTarget = (unit: string, n: number) => (isMilesUnit(unit) ? toMiles(n, units.distance) : n)
  const shownUnit = (unit: string) => (isMilesUnit(unit) && units.distance === 'km' ? 'km' : unit)
  const [backup, setBackup] = useState<BackupInfo | null>(null)
  const [backupBusy, setBackupBusy] = useState(false)
  const [backupError, setBackupError] = useState(false)
  useEffect(() => { getBackupInfo().then(setBackup).catch(() => {}) }, [])

  async function handleBackupNow() {
    setBackupBusy(true)
    setBackupError(false)
    try {
      setBackup(await runBackupNow())
    } catch {
      setBackupError(true)
    } finally {
      setBackupBusy(false)
    }
  }

  const year = new Date().getFullYear()
  // Which year's goals the yearly card is editing: this year or next (to set up in advance)
  const [goalYear, setGoalYear] = useState(year)
  // Goals from earlier years that are not tracked in goalYear
  const [untracked, setUntracked] = useState<UntrackedGoal[]>([])
  // ── Built-in goal state ─────────────────────────────────────────────────────
  const [yearlyGoals, setYearlyGoals] = useState<YearlyGoal[]>([])
  const [weeklyGoals, setWeeklyGoals] = useState<WeeklyGoal[]>([])
  const [yearlyEdits, setYearlyEdits] = useState<Record<string, YearlyEdit>>({})
  const [weeklyEdits, setWeeklyEdits] = useState<Record<string, string>>({})
  const [appSettings, setAppSettings] = useState<AppSettings>({
    kcal_target: 2200,
    protein_target: 140,
    water_target: 2500,
    pressups_target: 50,
    alcohol_weekly_target: 14,
    theme: 'light',
  })
  // null clears a goal that can be removed
  const [appEdits, setAppEdits] = useState<{ [K in keyof AppSettings]?: AppSettings[K] | null }>({})

  // ── Custom goal state ───────────────────────────────────────────────────────
  const [customGoals, setCustomGoals] = useState<CustomGoal[]>([])
  const [customEdits, setCustomEdits] = useState<Record<number, CustomGoalInput>>({})
  const [addPeriod, setAddPeriod] = useState<GoalPeriod | null>(null)

  const layout = useLayout()
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set())
  const trackers = useTrackers()
  // Bumped when a built-in tracker is added, changed or removed, so lists that show them reload
  const [builtInVersion, setBuiltInVersion] = useState(0)
  const [fitnessVersion, setFitnessVersion] = useState(0)
  // The saved list is taken again whenever it changes, so adding a tracker is never undone by a later Save
  useEffect(() => { if (layout.ready) setHiddenIds(new Set(layout.hidden)) }, [layout.ready, layout.hidden])

  function toggleHidden(id: string) {
    setHiddenIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [status, setStatus] = useState<Record<CardKey, SaveState>>({ goals: 'idle', builtin: 'idle', year: 'idle' })

  function setCardStatus(period: CardKey, state: SaveState) {
    setStatus((s) => ({ ...s, [period]: state }))
    if (state === 'saved') setTimeout(() => setStatus((s) => ({ ...s, [period]: 'idle' })), 2500)
  }

  // ── Load ────────────────────────────────────────────────────────────────────
  async function reloadCustom() {
    const r = await getCustomGoals()
    setCustomGoals(r.goals)
  }

  function editsFor(goals: YearlyGoal[]): Record<string, YearlyEdit> {
    const ye: Record<string, YearlyEdit> = {}
    for (const g of goals) {
      const v = (n: number | null) => (n === null ? '' : String(shownTarget(g.unit, n)))
      ye[g.goal_key] = {
        target: v(g.target),
        q1: v(g.q1 ?? null),
        q2: v(g.q2 ?? null),
        q3: v(g.q3 ?? null),
        q4: v(g.q4 ?? null),
      }
    }
    return ye
  }

  async function loadGoalYear(y: number) {
    try {
      const [r, un] = await Promise.all([getYearlyGoals(y), getUntrackedGoals(y)])
      setGoalYear(y)
      setYearlyGoals(r.goals)
      setYearlyEdits(editsFor(r.goals))
      setUntracked(un)
      setCardStatus('year', 'idle')
    } catch {
      setCardStatus('year', 'error')
    }
  }

  async function chooseGoalYear(y: number) {
    if (y === goalYear) return
    await loadGoalYear(y)
  }

  // Stop tracking from this year on: the goal disappears from the tracker for goalYear and later,
  // while everything logged and the earlier years' targets stay.
  async function stopGoal(goal: { goal_key: string; label: string }) {
    if (!window.confirm(`Stop tracking ${goal.label} from ${goalYear}? Everything you've logged and your earlier years' goals are kept.`)) return
    try {
      await stopTrackingGoal(goal.goal_key, goalYear)
      await loadGoalYear(goalYear)
    } catch {
      setCardStatus('year', 'error')
    }
  }

  async function trackAgain(goalKey: string) {
    try {
      await trackGoalAgain(goalKey, goalYear)
      await loadGoalYear(goalYear)
    } catch {
      setCardStatus('year', 'error')
    }
  }

  async function setCustomStopped(id: number, stoppedYear: number | null) {
    try {
      await updateCustomGoal(id, { stopped_year: stoppedYear })
      await reloadCustom()
    } catch {
      setCardStatus('year', 'error')
    }
  }

  useEffect(() => {
    Promise.all([getYearlyGoals(year), getWeeklyGoals(), getSettings(), getCustomGoals()])
      .then(([yearly, weekly, appData, custom]) => {
        setYearlyGoals(yearly.goals)
        setWeeklyGoals(weekly.goals)
        setAppSettings(appData.settings)
        setCustomGoals(custom.goals)

        setYearlyEdits(editsFor(yearly.goals))
        getUntrackedGoals(year).then(setUntracked).catch(() => { /* optional */ })

        setWeeklyEdits(weeklyEditsFor(weekly.goals))

        document.documentElement.dataset.theme = appData.settings.theme
        applyAccent(appData.settings.accent, appData.settings.accent_custom)
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [])

  function weeklyEditsFor(goals: WeeklyGoal[]): Record<string, string> {
    const we: Record<string, string> = {}
    for (const g of goals) we[g.goal_key] = String(shownTarget(g.unit, g.target))
    return we
  }
  // The distance unit can arrive after the goals, or be changed on this page: show the targets in it
  useEffect(() => {
    setWeeklyEdits(weeklyEditsFor(weeklyGoals))
    setYearlyEdits(editsFor(yearlyGoals))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units.distance])

  // ── Custom goal helpers ─────────────────────────────────────────────────────
  const merged = (g: CustomGoal): CustomGoal => ({ ...g, ...customEdits[g.id] })
  const goalsFor = (period: GoalPeriod) => customGoals.filter((g) => g.period === period).map(merged)
  // Only goals that add up amounts can fill in a yearly goal
  const feeders = customGoals.filter((g) => g.period !== 'year' && ['counter', 'toggle', 'value'].includes(g.input_type))
  // Steps and sleep come from Garmin, which is for the owner's account only
  const rowsFor = (group: 'day' | 'week' | 'month') => cardsFor(group)
    .filter((c) => !notOwner || !['day:steps', 'day:sleep', 'week:steps', 'week:sleep'].includes(c.id))
    .map((c) => ({ id: c.id, label: distanceLabel(c.label, units.distance) }))

  async function removeGoal(g: CustomGoal) {
    const kept = g.input_type === 'weight' ? 'Your logged weights are kept.' : 'Everything logged for it is deleted too.'
    if (!window.confirm(`Delete "${g.label}"? ${kept}`)) return
    try {
      await deleteCustomGoal(g.id)
      setCustomEdits((prev) => { const next = { ...prev }; delete next[g.id]; return next })
      await reloadCustom()
    } catch {
      window.alert("Couldn't delete the goal. Try again.")
    }
  }
  function editGoal(id: number, patch: CustomGoalInput) {
    setCustomEdits((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }))
  }

  async function saveCustom(periods: GoalPeriod[]) {
    const jobs = customGoals
      .filter((g) => periods.includes(g.period) && customEdits[g.id])
      .map((g) => updateCustomGoal(g.id, customEdits[g.id]))
    await Promise.all(jobs)
    setCustomEdits((prev) => {
      const next = { ...prev }
      for (const g of customGoals) if (periods.includes(g.period)) delete next[g.id]
      return next
    })
    await reloadCustom()
  }
  // The add-goal flow can make several goals at once (a goal and the shorter goals that fill it in), so it
  // creates them one by one and the page is refreshed once at the end
  const handleCreate = createCustomGoal
  async function handleAddDone() {
    setAddPeriod(null)
    setFitnessVersion((v) => v + 1)
    await Promise.all([reloadCustom(), refreshBuiltIns()])
  }
  /** After a built-in tracker was switched on, changed or off: its cards, trackers and yearly goals have changed on the server. */
  async function refreshBuiltIns() {
    await Promise.all([layout.reload(), trackers.refresh(), loadGoalYear(goalYear)])
    setBuiltInVersion((v) => v + 1)
  }
  // ── Save handlers (one per card) ────────────────────────────────────────────
  /** Your own daily, weekly and monthly goals, and which of them show on the dashboard. */
  async function saveGoals() {
    setCardStatus('goals', 'saving')
    try {
      await saveCustom(['day', 'week', 'month'])
      await layout.setHidden([...hiddenIds])
      setCardStatus('goals', 'saved')
    } catch {
      setCardStatus('goals', 'error')
    }
  }
  /** The original account's built-in targets and cards. */
  async function saveBuiltIn() {
    setCardStatus('builtin', 'saving')
    try {
      // Units are saved by their own control, so an older copy here must not overwrite them
      const { distance_unit: _d, weight_unit: _w, ...rest } = { ...appSettings, ...appEdits }
      void _d; void _w
      const result = await updateSettings(rest)
      setAppSettings(result.settings)
      setAppEdits({})
      document.documentElement.dataset.theme = result.settings.theme
      applyAccent(result.settings.accent, result.settings.accent_custom)
      await Promise.all(
        weeklyGoals.map((g) => {
          const typed = parseFloat(weeklyEdits[g.goal_key])
          return updateWeeklyTarget(g.goal_key, typed > 0 ? savedTarget(g.unit, typed) : g.target, year)
        }),
      )
      await layout.setHidden([...hiddenIds])
      setCardStatus('builtin', 'saved')
    } catch {
      setCardStatus('builtin', 'error')
    }
  }
  async function saveYearly() {
    setCardStatus('year', 'saving')
    try {
      await Promise.all(
        yearlyGoals.map((g) => {
          const e = yearlyEdits[g.goal_key]
          if (!e) return Promise.resolve()
          const num = (s: string) => { const n = parseFloat(s); return n ? savedTarget(g.unit, n) : undefined }
          return updateYearlyTarget(g.goal_key, {
            target: num(e.target) ?? g.target,
            q1: num(e.q1),
            q2: num(e.q2),
            q3: num(e.q3),
            q4: num(e.q4),
            label: g.label,
            unit: g.unit,
          }, goalYear)
        }),
      )
      await saveCustom(['year'])
      await layout.setHidden([...hiddenIds])
      setCardStatus('year', 'saved')
    } catch {
      setCardStatus('year', 'error')
    }
  }

  // ── Theme / daily fields ────────────────────────────────────────────────────
  const currentTheme = appSettings.theme
  const customHex = isHexColour(appSettings.accent_custom) ? appSettings.accent_custom : null
  // A colour of your own only counts once one has been picked
  const currentAccent: AccentKey = isAccent(appSettings.accent) && (appSettings.accent !== 'custom' || customHex) ? appSettings.accent : DEFAULT_ACCENT
  async function chooseAccent(next: AccentKey, hex?: string) {
    const prev = currentAccent
    const prevHex = customHex
    if (next === prev && next !== 'custom') return
    const colour = hex ?? customHex ?? undefined
    applyAccent(next, colour)
    setAppSettings((a) => ({ ...a, accent: next, ...(colour ? { accent_custom: colour } : {}) }))
    try {
      await updateSettings({ accent: next, ...(next === 'custom' && colour ? { accent_custom: colour } : {}) })
    } catch {
      // could not save: put the old colour back
      applyAccent(prev, prevHex)
      setAppSettings((a) => ({ ...a, accent: prev, ...(prevHex ? { accent_custom: prevHex } : {}) }))
    }
  }
  // Dragging in the colour picker changes the page straight away and saves once it has settled
  const pickTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  function pickColour(hex: string) {
    applyAccent('custom', hex)
    setAppSettings((a) => ({ ...a, accent: 'custom', accent_custom: hex }))
    if (pickTimer.current) clearTimeout(pickTimer.current)
    pickTimer.current = setTimeout(() => { void chooseAccent('custom', hex) }, 500)
  }
  async function toggleTheme() {
    const prev = currentTheme
    const next = prev === 'light' ? 'dark' : 'light'
    document.documentElement.dataset.theme = next
    setAppSettings((a) => ({ ...a, theme: next }))
    try {
      await updateSettings({ theme: next })
    } catch {
      // could not save: put the old theme back
      document.documentElement.dataset.theme = prev
      setAppSettings((a) => ({ ...a, theme: prev }))
    }
  }
  const dailyFields: Array<{ key: 'kcal_target' | 'protein_target' | 'water_target' | 'pressups_target'; label: string; unit: string }> = [
    { key: 'kcal_target',     label: 'Calories',   unit: 'kcal' },
    { key: 'protein_target',  label: 'Protein',    unit: 'g'    },
    { key: 'water_target',    label: 'Water',      unit: 'ml'   },
    { key: 'pressups_target', label: 'Press-ups',  unit: 'reps' },
  ]

  function appField(key: keyof AppSettings) {
    if (key in appEdits) return appEdits[key] == null ? '' : String(appEdits[key])
    return String(appSettings[key] ?? '')
  }

  /** Steps and sleep goals: empty means no goal of your own (steps then follow Garmin's goal). */
  function setOptionalField(key: 'steps_target' | 'sleep_target', val: string) {
    const n = parseFloat(val)
    setAppEdits((prev) => ({ ...prev, [key]: val.trim() === '' || !(n > 0) ? null : n }))
  }

  function setAppField(key: keyof Omit<AppSettings, 'theme'>, val: string) {
    setAppEdits((prev) => ({ ...prev, [key]: parseFloat(val) || 0 }))
  }

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <main style={layoutStyle}>
      <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: 0 }}>
        {notOwner ? 'Add your own goals for each period.' : 'Set your targets and add your own goals for each period.'}
      </p>

      {notOwner && <TrackersSettings />}
      {loading ? (
        <div style={{ height: 200, backgroundColor: 'var(--color-surface)', borderRadius: 'var(--radius-xl)', animation: 'pulse 1.5s ease-in-out infinite' }} />
      ) : error ? (
        <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)' }}>
          Server not reachable — start the server and refresh.
        </p>
      ) : (
        <>
          {/* ── Your goals ── */}
          <Card>
            <h2 style={titleStyle}>Your goals</h2>
            <p style={{ ...mutedXs, fontSize: 'var(--text-sm)', margin: '0 0 var(--space-3)', lineHeight: 1.5 }}>
              Daily, weekly and monthly goals. Tap a goal to edit it.
            </p>
            <CustomGoalList
              goals={[...goalsFor('day'), ...goalsFor('week'), ...goalsFor('month')]}
              feeders={feeders}
              onChange={editGoal}
              onDelete={removeGoal}
              hidden={hiddenIds}
              onToggleHidden={toggleHidden}
              emptyText="No goals yet. Add your first one."
            />
            <FitnessGoalsSettings version={fitnessVersion} />
            <CardActions noun="goals" status={status.goals} onAdd={() => setAddPeriod('day')} onSave={saveGoals} />
          </Card>
          {/* ── Built-in trackers this account has switched on ── */}
          {notOwner && <BuiltInTrackersSettings version={builtInVersion} onChanged={refreshBuiltIns} />}
          {/* ── Built-in targets and cards (the original account) ── */}
          {!notOwner && (
            <Card>
              <h2 style={titleStyle}>Built-in targets and cards</h2>
              <div style={{ ...labelStyle, fontWeight: 700, marginBottom: 'var(--space-2)' }}>Daily</div>
              <div style={fieldGrid}>
                {dailyFields.map(({ key, label, unit }) => (
                  <label key={key} style={fieldStyle}>
                    <span style={labelStyle}>{label} <span style={mutedXs}>({unit})</span></span>
                    <input
                      type="number"
                      value={appField(key)}
                      onChange={(e) => setAppField(key, e.target.value)}
                      style={inputStyle}
                      onFocus={focusIn}
                      onBlur={focusOut}
                    />
                  </label>
                ))}
              </div>
              <div style={{ ...fieldGrid, marginTop: 'var(--space-3)' }}>
                <label style={fieldStyle}>
                  <span style={labelStyle}>Steps <span style={mutedXs}>(a day, from Garmin)</span></span>
                  <input type="number" inputMode="numeric" min={0} step={500} value={appField('steps_target')} placeholder="Garmin's goal"
                    onChange={(e) => setOptionalField('steps_target', e.target.value)} style={inputStyle} onFocus={focusIn} onBlur={focusOut} />
                </label>
                <label style={fieldStyle}>
                  <span style={labelStyle}>Sleep <span style={mutedXs}>(hours a night)</span></span>
                  <input type="number" inputMode="decimal" min={0} step={0.5} value={appField('sleep_target')} placeholder="No goal"
                    onChange={(e) => setOptionalField('sleep_target', e.target.value)} style={inputStyle} onFocus={focusIn} onBlur={focusOut} />
                </label>
              </div>
              <VisibilityList rows={rowsFor('day')} hidden={hiddenIds} onToggle={toggleHidden} />
              <div style={{ ...labelStyle, fontWeight: 700, margin: 'var(--space-5) 0 var(--space-2)' }}>Weekly</div>
              {weeklyGoals.length > 0 && (
                <div style={fieldGrid}>
                  {weeklyGoals.map((goal) => (
                    <label key={goal.goal_key} style={fieldStyle}>
                      <span style={labelStyle}>{distanceLabel(goal.label, isMilesUnit(goal.unit) ? units.distance : 'mi')} <span style={mutedXs}>({shownUnit(goal.unit)})</span></span>
                      <input
                        type="number"
                        value={weeklyEdits[goal.goal_key] ?? ''}
                        onChange={(e) => setWeeklyEdits((prev) => ({ ...prev, [goal.goal_key]: e.target.value }))}
                        style={inputStyle}
                        onFocus={focusIn}
                        onBlur={focusOut}
                      />
                    </label>
                  ))}
                </div>
              )}
              <VisibilityList rows={rowsFor('week')} hidden={hiddenIds} onToggle={toggleHidden} />
              <div style={{ ...labelStyle, fontWeight: 700, margin: 'var(--space-5) 0 var(--space-2)' }}>Monthly</div>
              <VisibilityList rows={rowsFor('month')} hidden={hiddenIds} onToggle={toggleHidden} />
              <CardActions noun="built-in targets and cards" status={status.builtin} onSave={saveBuiltIn} />
            </Card>
          )}
          {/* ── Yearly ── */}
          <Card>
            <h2 style={titleStyle}>{goalYear} goals</h2>
            <div style={{ display: 'flex', gap: 8, marginBottom: 'var(--space-3)' }}>
              {[year, year + 1].map((y) => (
                <button
                  key={y}
                  onClick={() => chooseGoalYear(y)}
                  style={{
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-full)',
                    padding: '6px 14px',
                    fontSize: 'var(--text-sm)',
                    cursor: 'pointer',
                    background: y === goalYear ? 'var(--color-accent-light)' : 'var(--color-surface)',
                    borderColor: y === goalYear ? 'var(--color-accent)' : 'var(--color-border)',
                    color: y === goalYear ? 'var(--color-accent-dark)' : 'var(--color-text-primary)',
                    fontWeight: y === goalYear ? 600 : 400,
                  }}
                >
                  {y}
                </button>
              ))}
            </div>
            {goalYear > year && (
              <p style={{ ...mutedXs, margin: '0 0 var(--space-4)' }}>
                Started from your {goalYear - 1} targets. Change what you like and press Save.
              </p>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
              {yearlyGoals.map((goal) => {
                const e = yearlyEdits[goal.goal_key] ?? { target: '', q1: '', q2: '', q3: '', q4: '' }
                return (
                  <div key={goal.goal_key}>
                    <div style={{ ...labelStyle, fontWeight: 600, marginBottom: 'var(--space-2)', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                      <span>
                        {isMilesUnit(goal.unit) ? distanceLabel(goal.label, units.distance) : goal.label}
                        <span style={{ ...mutedXs, marginLeft: 'var(--space-2)' }}>
                          ({goal.direction === 'below' ? 'stay under' : 'reach'} {shownUnit(goal.unit)})
                        </span>
                      </span>
                      <button
                        onClick={() => stopGoal(goal)}
                        style={{ border: 0, background: 'none', color: 'var(--color-accent-dark)', fontSize: 'var(--text-xs)', cursor: 'pointer', padding: 0, flexShrink: 0 }}
                      >
                        Stop tracking in {goalYear}
                      </button>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 'var(--space-2)' }}>
                      {(['target', 'q1', 'q2', 'q3', 'q4'] as const).map((field) => (
                        <label key={field} style={fieldStyle}>
                          <span style={{ ...mutedXs, textTransform: 'uppercase' }}>{field === 'target' ? 'Year' : field.toUpperCase()}</span>
                          <input
                            type="number"
                            value={e[field]}
                            onChange={(ev) =>
                              setYearlyEdits((prev) => ({ ...prev, [goal.goal_key]: { ...e, [field]: ev.target.value } }))
                            }
                            style={inputStyle}
                            onFocus={focusIn}
                            onBlur={focusOut}
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
            {(untracked.length > 0 || goalsFor('year').length > 0) && (
              <div style={{ marginTop: 'var(--space-5)', borderTop: '1px solid var(--color-border)', paddingTop: 'var(--space-4)' }}>
                {goalsFor('year').map((g) => {
                  const tracked = g.stopped_year == null || goalYear < g.stopped_year
                  return (
                    <div key={`own-${g.id}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '6px 0', fontSize: 'var(--text-sm)' }}>
                      <span style={{ color: tracked ? 'var(--color-text-primary)' : 'var(--color-text-muted)' }}>
                        {g.label}{!tracked && ` (not tracked from ${g.stopped_year})`}
                      </span>
                      <button
                        onClick={() => (tracked ? setCustomStopped(g.id, goalYear) : setCustomStopped(g.id, null))}
                        style={{ border: 0, background: 'none', color: 'var(--color-accent-dark)', fontSize: 'var(--text-xs)', cursor: 'pointer', padding: 0 }}
                      >
                        {tracked ? `Stop tracking in ${goalYear}` : 'Track again'}
                      </button>
                    </div>
                  )
                })}
                {untracked.map((g) => (
                  <div key={g.goal_key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '6px 0', fontSize: 'var(--text-sm)' }}>
                    <span style={{ color: 'var(--color-text-muted)' }}>{g.label} (not tracked in {goalYear})</span>
                    <button
                      onClick={() => trackAgain(g.goal_key)}
                      style={{ border: 0, background: 'none', color: 'var(--color-accent-dark)', fontSize: 'var(--text-xs)', cursor: 'pointer', padding: 0 }}
                    >
                      Track again
                    </button>
                  </div>
                ))}
              </div>
            )}
            <CustomGoalList
              title="Your yearly goals"
              goals={goalsFor('year')}
              feeders={feeders}
              onChange={editGoal}
              onDelete={removeGoal}
              hidden={hiddenIds}
              onToggleHidden={toggleHidden}
            />
            <CardActions noun="yearly goals" status={status.year} onAdd={() => setAddPeriod('year')} onSave={saveYearly} />
          </Card>
        </>
      )}

      {/* ── Profile ── */}
      {user && (
        <Link to="/profile" style={{ textDecoration: 'none', color: 'inherit' }}>
          <Card style={{ padding: '16px 16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <h2 style={{ ...cardTitle, margin: '0 0 4px' }}>Profile</h2>
                <div style={{ ...mutedXs, fontSize: 'var(--text-sm)', overflowWrap: 'anywhere' }}>{user.email}</div>
              </div>
              <ChevronRight size={20} color="var(--color-text-muted)" style={{ flexShrink: 0 }} />
            </div>
          </Card>
        </Link>
      )}
      {/* ── Appearance ── */}
      <Card>
        <h2 style={titleStyle}>Appearance</h2>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <span style={labelStyle}>Theme</span>
            <span style={{ display: 'block', ...mutedXs }}>{currentTheme === 'light' ? 'Light mode' : 'Dark mode'}</span>
          </div>
          <button
            onClick={toggleTheme}
            style={{
              width: 52, height: 28, borderRadius: 'var(--radius-full)', border: 'none', position: 'relative', flexShrink: 0,
              backgroundColor: currentTheme === 'dark' ? 'var(--color-accent)' : 'var(--color-border)',
              cursor: 'pointer', transition: 'background-color var(--transition-fast)',
            }}
            aria-label={`Switch to ${currentTheme === 'light' ? 'dark' : 'light'} mode`}
          >
            <span style={{
              position: 'absolute', top: 3, left: currentTheme === 'dark' ? 27 : 3, width: 22, height: 22,
              borderRadius: '50%', backgroundColor: '#fff', transition: 'left var(--transition-fast)',
              boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
            }} />
          </button>
        </div>

        <div style={{ marginTop: 'var(--space-4)' }}>
          <span style={labelStyle}>Colour</span>
          <span style={{ display: 'block', ...mutedXs, marginBottom: 'var(--space-2)' }}>
            {currentAccent === 'custom' ? `Your own colour, ${customHex}` : ACCENTS.find((a) => a.key === currentAccent)?.label}
          </span>
          <div role="radiogroup" aria-label="Colour" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
            {ACCENTS.map((a) => (
              <button
                key={a.key} type="button" role="radio" aria-checked={a.key === currentAccent} aria-label={a.label} title={a.label}
                onClick={() => chooseAccent(a.key)}
                style={swatchStyle(a.swatch, a.key === currentAccent)}
              />
            ))}
            {/* Any colour: a swatch that opens the device's colour picker. It shows the colour once one has been picked. */}
            <label
              title="Pick your own colour" aria-label="Pick your own colour"
              style={{
                ...swatchStyle(customHex ? deriveCustomAccent(customHex).accent : 'transparent', currentAccent === 'custom'),
                position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
                background: customHex ? deriveCustomAccent(customHex).accent : 'conic-gradient(#e66, #ec6, #8c6, #6cc, #68e, #c6c, #e66)',
              }}
            >
              <input
                type="color" value={customHex ?? '#C6A15B'} onChange={(e) => pickColour(e.target.value.toUpperCase())}
                aria-label="Your own colour" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer', padding: 0, border: 0 }}
              />
            </label>
          </div>
          {currentAccent === 'custom' && (
            <span style={{ display: 'block', ...mutedXs, marginTop: 'var(--space-2)' }}>
              Very light or very dark colours are nudged so text and rings stay easy to read.
            </span>
          )}
        </div>
        <UnitsSettings />
      </Card>

      {/* ── Notifications ── */}
      <NotificationSettings />
      {/* ── Garmin ── */}
      {!notOwner && <GarminSettings />}
      {/* ── Apple Health: every account makes its own token ── */}
      <AppleHealthSettings />
      {/* ── Your data ── */}
      <Card>
        <h2 style={titleStyle}>Your data</h2>
        <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '0 0 var(--space-4)' }}>
          Download everything as a zip of CSV files, one per goal or area: alcohol, running and walking, parkruns,
          weights, food, body metrics, books and more. Past data can be added back from History.
        </p>
        <a href="/api/export" download style={{ ...btnGold, textDecoration: 'none', boxSizing: 'border-box' }}>
          Download all data
        </a>
      </Card>
      {/* ── Backup ── */}
      <Card>
        <h2 style={titleStyle}>Backup</h2>
        <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '0 0 var(--space-3)' }}>
          The app copies your whole database over a single backup file once a day, so there is always one recent
          copy and it never grows. It is kept on the same server, so download a copy now and then to keep it somewhere else.
        </p>
        <p style={{ fontSize: 'var(--text-sm)', margin: '0 0 var(--space-4)' }}>
          {backup === null
            ? 'Checking…'
            : backup.exists && backup.updated_at
              ? `Last backup: ${formatBackupTime(backup.updated_at)} (${Math.max(1, Math.round(backup.size_bytes / 1024))} KB)`
              : 'No backup yet.'}
        </p>
        {backupError && (
          <p style={{ color: 'var(--color-danger)', fontSize: 'var(--text-sm)', margin: '0 0 var(--space-3)' }}>
            The backup did not work. Check the server and try again.
          </p>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <button onClick={handleBackupNow} disabled={backupBusy} style={{ ...btnGoldOutline, opacity: backupBusy ? 0.6 : 1 }}>
            {backupBusy ? 'Backing up…' : 'Back up now'}
          </button>
          <a href="/api/backup/download" download style={{ ...btnGold, textDecoration: 'none', boxSizing: 'border-box' }}>
            Download
          </a>
        </div>
      </Card>

      <Modal open={addPeriod !== null} onClose={() => setAddPeriod(null)} title="New goal">
        {addPeriod && (
          <AddGoalFlow period={addPeriod} feeders={feeders} hasWeightGoal={customGoals.some((g) => g.input_type === 'weight')} onCreate={handleCreate} onDone={handleAddDone} onCancel={() => setAddPeriod(null)} />
        )}
      </Modal>
    </main>
  )
}

// ── Card footer: Add goal + Save ──────────────────────────────────────────────

function CardActions({ noun, status, onAdd, onSave }: {
  noun: string
  status: SaveState
  onAdd?: () => void
  onSave: () => void
}) {
  return (
    <div style={{ marginTop: 'var(--space-5)' }}>
      <div style={{ display: 'grid', gridTemplateColumns: onAdd ? '1fr 1fr' : '1fr', gap: 10 }}>
        {onAdd && <button onClick={onAdd} style={btnGoldOutline}>Add goal</button>}
        <button
          onClick={onSave}
          disabled={status === 'saving'}
          style={{ ...btnGold, opacity: status === 'saving' ? 0.7 : 1, cursor: status === 'saving' ? 'not-allowed' : 'pointer' }}
        >
          {status === 'saving' ? 'Saving…' : 'Save'}
        </button>
      </div>
      {status === 'saved' && <p style={{ ...savedStyle, color: 'var(--color-success)' }}>Saved</p>}
      {status === 'error' && (
        <p style={{ ...savedStyle, color: 'var(--color-warning)' }}>
          Couldn't save your {noun}. Check the server is running and try again.
        </p>
      )}
    </div>
  )
}

// ── Show / hide goals on the dashboards ───────────────────────────────────────

function VisibilityList({ rows, hidden, onToggle }: {
  rows: Array<{ id: string; label: string }>
  hidden: Set<string>
  onToggle: (id: string) => void
}) {
  if (rows.length === 0) return null
  return (
    <div style={{ marginTop: 'var(--space-5)' }}>
      <div style={{ ...labelStyle, fontWeight: 700 }}>Show on dashboard</div>
      <div style={{ ...mutedXs, margin: '2px 0 var(--space-3)' }}>
        Hiding a goal only removes its card. Everything you've logged is kept.
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px var(--space-3)' }}>
        {rows.map((r) => (
          <label key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--text-sm)', cursor: 'pointer' }}>
            <input type="checkbox" checked={!hidden.has(r.id)} onChange={() => onToggle(r.id)} />
            {r.label}
          </label>
        ))}
      </div>
    </div>
  )
}

// ── Custom goal list + editor ─────────────────────────────────────────────────

function CustomGoalList({ title, goals, feeders, onChange, onDelete, hidden, onToggleHidden, emptyText }: {
  title?: string
  goals: CustomGoal[]
  feeders: CustomGoal[]
  onChange: (id: number, patch: CustomGoalInput) => void
  onDelete: (goal: CustomGoal) => void
  hidden: Set<string>
  onToggleHidden: (id: string) => void
  emptyText?: string
}) {
  if (goals.length === 0) {
    return emptyText ? <p style={{ ...mutedXs, fontSize: 'var(--text-sm)', margin: '0 0 var(--space-3)' }}>{emptyText}</p> : null
  }
  return (
    <div style={{ marginTop: title ? 'var(--space-5)' : 0, marginBottom: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      {title && <div style={{ ...labelStyle, fontWeight: 700 }}>{title}</div>}
      {goals.map((g) => (
        <GoalRow
          key={g.id} goal={g} feeders={feeders} onChange={(patch) => onChange(g.id, patch)} onDelete={() => onDelete(g)}
          shown={!hidden.has(`custom:${g.id}`)} onToggleShown={() => onToggleHidden(`custom:${g.id}`)}
        />
      ))}
    </div>
  )
}
const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** One line about a goal: how often, what it asks for, and whether it has a reminder. */
function goalSummary(g: CustomGoal, shown: boolean, weightUnit: WeightUnit): string {
  const n = (v: number) => String(Math.round(v * 10) / 10)
  const unit = g.unit ? ` ${g.unit}` : ''
  const what =
    g.input_type === 'quit' ? `${n(g.target)} day goal`
    : g.input_type === 'mood' ? 'Mood'
    : g.input_type === 'weight' ? `${g.direction === 'below' ? 'Lose to' : 'Gain to'} ${formatWeight(g.target, weightUnit)}`
    : g.input_type === 'toggle' ? `${n(g.target)} ${g.period === 'day' ? 'done' : 'days done'}`
    : g.input_type === 'both' ? `${n(g.target)} ${g.unit || 'sessions'} and ${n(g.amount_target ?? 0)}${g.amount_unit ? ` ${g.amount_unit}` : ''}`
    : `${g.direction === 'below' ? 'Under ' : ''}${n(g.target)}${unit}${g.source_label ? ` from ${g.source_label}` : ''}`
  const when = g.input_type === 'quit' || g.input_type === 'mood' ? '' : `${PERIOD_NOUN[g.period][0].toUpperCase()}${PERIOD_NOUN[g.period].slice(1)} · `
  const parts = [`${when}${what}`]
  if (g.fed_by_id !== null) parts.push('added up from a shorter goal')
  if (g.remind_time) parts.push(`reminder ${g.remind_time}${g.period === 'day' && g.remind_days ? ` (${g.remind_days.split(',').map((d) => DAYS_SHORT[Number(d)]).join(' ')})` : ''}`)
  if (!shown) parts.push('hidden')
  return parts.join(' · ')
}
/** Let the watch fill in an amount goal, or go back to typing it in. Only offered once a watch is connected. */
function SourceField({ goal, onChange }: { goal: CustomGoal; onChange: (patch: CustomGoalInput) => void }) {
  const [sources, setSources] = useState<GoalSource[]>([])
  useEffect(() => { getGoalSources().then(setSources).catch(() => {}) }, [])
  // Workouts can fill in a goal that counts, ticks or adds up an amount. The watch fills in amounts only.
  const usable = sources.filter((s) => goal.input_type === 'value' || s.key.startsWith('sessions:'))
  if (usable.length === 0 && !goal.source) return null
  const current = goal.source ?? ''
  // A source this account no longer reports is still listed, so the goal can be unlinked
  const options = usable.some((s) => s.key === current) || !current ? usable : [...usable, { key: current, label: goal.source_label ?? current, unit: '' }]
  return (
    <Field label="Filled in by">
      <select value={current} onChange={(e) => onChange({ source: e.target.value || null })} style={inputStyle}>
        <option value="">Nothing, I log it myself</option>
        {options.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
      </select>
    </Field>
  )
}
/** The details a count and amount goal asks for. Edited as a draft and only saved while every choice is complete. */
function ExtrasEditor({ goal, onChange }: { goal: CustomGoal; onChange: (patch: CustomGoalInput) => void }) {
  const [draft, setDraft] = useState(goal.extras ?? NO_EXTRAS)
  const ok = extrasValid(draft)
  return (
    <div>
      <ExtrasFields value={draft} onChange={(next) => { setDraft(next); if (extrasValid(next)) onChange({ extras: next }) }} />
      {!ok && <p style={{ ...mutedXs, color: 'var(--color-warning)', margin: '6px 0 0' }}>Not saved yet: every choice needs a name and two different options.</p>}
    </div>
  )
}
/** A body weight goal's target, typed in the chosen unit and saved in kg. */
function WeightTargetField({ kg, onChange }: { kg: number; onChange: (kg: number) => void }) {
  const entry = useWeightEntry(kg)
  const label = entry.unit === 'st' ? 'Target weight (st, lb)' : `Target weight (${entry.unit})`
  useEffect(() => {
    if (entry.kg !== null && entry.kg >= 20 && entry.kg <= 400 && Math.abs(entry.kg - kg) > 0.001) onChange(entry.kg)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.kg])
  return <Field label={label}>{entry.fields({ style: inputStyle, label: 'Target weight' })}</Field>
}

/** A goal as one line. Tap it to open it for editing. */
function GoalRow({ goal, feeders, onChange, onDelete, shown, onToggleShown }: {
  goal: CustomGoal
  feeders: CustomGoal[]
  onChange: (patch: CustomGoalInput) => void
  onDelete: () => void
  shown: boolean
  onToggleShown: () => void
}) {
  const [open, setOpen] = useState(false)
  const { weight } = useUnits()
  return (
    <div style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
      <button
        type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, width: '100%', padding: '12px 14px', border: 0, background: 'none', textAlign: 'left', cursor: 'pointer', fontFamily: 'var(--font-sans)', color: 'var(--color-text-primary)' }}
      >
        <span style={{ minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 'var(--text-base)', fontWeight: 600, overflowWrap: 'anywhere' }}>{goal.label || 'Untitled goal'}</span>
          <span style={{ display: 'block', ...mutedXs, marginTop: 2 }}>{goalSummary(goal, shown, weight)}</span>
        </span>
        <span aria-hidden style={{ color: 'var(--color-text-muted)', flexShrink: 0, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform var(--transition-fast)' }}>▾</span>
      </button>
      {open && (
        <div style={{ padding: '0 14px 14px' }}>
          <GoalEditor goal={goal} feeders={feeders} onChange={onChange} shown={shown} onToggleShown={onToggleShown} />
          <button
            type="button" onClick={onDelete}
            style={{ marginTop: 12, background: 'none', border: 0, padding: 0, fontFamily: 'var(--font-sans)', fontSize: 'var(--text-sm)', color: 'var(--color-warning)', textDecoration: 'underline', cursor: 'pointer' }}
          >
            Delete this goal
          </button>
        </div>
      )}
    </div>
  )
}
const PERIOD_RANK: Record<GoalPeriod, number> = { day: 0, week: 1, month: 2, year: 3 }

function GoalEditor({ goal, feeders, onChange, shown, onToggleShown }: {
  goal: CustomGoal
  feeders: CustomGoal[]
  onChange: (patch: CustomGoalInput) => void
  shown: boolean
  onToggleShown: () => void
}) {
  const isYear = goal.period === 'year'
  const fed = goal.fed_by_id !== null
  // A goal can be filled in by goals with a shorter period
  const shorter = feeders.filter((f) => PERIOD_RANK[f.period] < PERIOD_RANK[goal.period] && f.id !== goal.id)
  // Quit, mood and body weight goals have their own cards and are tracked day by day
  const special = goal.input_type === 'quit' || goal.input_type === 'mood' || goal.input_type === 'weight'
  const isBoth = goal.input_type === 'both'
  const adds = !special && !fed && !isBoth // counter, yes/no and amount goals
  return (
    <div style={{ ...editorBox, border: 0, padding: 0, backgroundColor: 'transparent' }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          type="text"
          value={goal.label}
          onChange={(e) => onChange({ label: e.target.value })}
          style={{ ...inputStyle, fontWeight: 600 }}
          aria-label="Goal name"
          onFocus={focusIn}
          onBlur={focusOut}
        />
      </div>
      {goal.input_type !== 'mood' && (
        <div style={fieldGrid}>
          {goal.input_type === 'weight' ? (
            <WeightTargetField kg={goal.target} onChange={(kg) => onChange({ target: kg })} />
          ) : (
            <Field label={goal.input_type === 'quit' ? 'Goal (days)' : isBoth ? 'Sessions' : 'Target'}>
              <NumInput value={goal.target} onChange={(n) => n !== null && n > 0 && (!isBoth || Number.isInteger(n)) && onChange({ target: n })} />
            </Field>
          )}
          {!special && (
            <Field label="Unit">
              <input type="text" value={goal.unit} maxLength={20} onChange={(e) => onChange({ unit: e.target.value })} style={inputStyle} onFocus={focusIn} onBlur={focusOut} />
            </Field>
          )}
        </div>
      )}
      {isBoth && (
        <div style={fieldGrid}>
          <Field label="Amount to reach">
            <NumInput value={goal.amount_target ?? 0} onChange={(n) => n !== null && n > 0 && onChange({ amount_target: n })} />
          </Field>
          <Field label="Amount unit">
            <input type="text" value={goal.amount_unit ?? ''} maxLength={20} onChange={(e) => onChange({ amount_unit: e.target.value })} style={inputStyle} onFocus={focusIn} onBlur={focusOut} />
          </Field>
        </div>
      )}
      {['counter', 'toggle', 'value', 'both'].includes(goal.input_type) && !fed && <SourceField goal={goal} onChange={onChange} />}
      {isBoth && <ExtrasEditor goal={goal} onChange={onChange} />}
      {goal.input_type === 'quit' && (
        <Field label="I stopped on">
          <input
            type="date" value={goal.quit_since ?? ''} max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => e.target.value && onChange({ quit_since: e.target.value })}
            style={inputStyle} onFocus={focusIn} onBlur={focusOut}
          />
        </Field>
      )}
      {goal.input_type === 'weight' && (
        <Field label="How often I weigh in">
          <Chips<GoalPeriod>
            value={goal.period}
            onChange={(v) => onChange({ period: v, remind_days: null })}
            options={[{ value: 'day', label: 'Daily' }, { value: 'week', label: 'Weekly' }, { value: 'month', label: 'Monthly' }, { value: 'year', label: 'Yearly' }]}
          />
        </Field>
      )}
      {goal.input_type === 'weight' && (
        <Field label="I want to">
          <Chips<GoalDirection>
            value={goal.direction}
            // The name follows, unless you have given the goal a name of your own
            onChange={(v) => onChange({ direction: v, ...(goal.label.trim().toLowerCase() === (v === 'below' ? 'gain weight' : 'lose weight') ? { label: v === 'below' ? 'Lose weight' : 'Gain weight' } : {}) })}
            options={[{ value: 'below', label: 'Lose weight' }, { value: 'above', label: 'Gain weight' }]}
          />
        </Field>
      )}
      {adds && !goal.source && (
        <Field label="Logged as">
          <Chips<GoalInputType>
            value={goal.input_type}
            onChange={(v) => onChange({ input_type: v })}
            options={[
              { value: 'counter', label: 'Counter' },
              { value: 'toggle',  label: 'Yes / no' },
              { value: 'value',   label: 'Type a value' },
            ]}
          />
        </Field>
      )}
      {adds && goal.input_type === 'counter' && (
        <Field label="Amount per tap">
          <NumInput value={goal.step} onChange={(n) => n !== null && n > 0 && onChange({ step: n })} />
        </Field>
      )}
      {adds && goal.input_type !== 'toggle' && (
        <Field label="Goal type">
          <Chips<GoalDirection>
            value={goal.direction}
            onChange={(v) => onChange({ direction: v })}
            options={[
              { value: 'above', label: 'Reach at least' },
              { value: 'below', label: 'Stay under' },
            ]}
          />
        </Field>
      )}
      {adds && (
        <Field label="Shown as">
          <Chips<GoalDisplay>
            value={goal.display}
            onChange={(v) => onChange({ display: v })}
            options={[
              { value: 'ring',   label: 'Ring' },
              { value: 'bar',    label: 'Bar' },
              { value: 'number', label: 'Number' },
            ]}
          />
        </Field>
      )}
      {goal.period === 'day' && !special && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--text-sm)', cursor: 'pointer' }}>
          <input type="checkbox" checked={goal.rollup} onChange={(e) => onChange({ rollup: e.target.checked })} />
          Show the weekly total on the Week page
        </label>
      )}
      {goal.period !== 'day' && !special && !isBoth && (shorter.length > 0 || fed) && (
        <Field label="Filled in by">
          <select
            value={goal.fed_by_id ?? ''}
            onChange={(e) => onChange({ fed_by_id: e.target.value === '' ? null : Number(e.target.value) })}
            style={inputStyle}
          >
            <option value="">Nothing, I log it myself</option>
            {shorter.map((f) => (
              <option key={f.id} value={f.id}>{f.label} ({PERIOD_NOUN[f.period]})</option>
            ))}
          </select>
        </Field>
      )}
      {isYear && goal.input_type !== 'weight' && (
        <Field label="Quarter targets (optional)">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
            {(['q1', 'q2', 'q3', 'q4'] as const).map((q) => (
              <NumInput key={q} value={goal[q]} allowEmpty placeholder={q.toUpperCase()} onChange={(n) => onChange({ [q]: n })} />
            ))}
          </div>
        </Field>
      )}
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--text-sm)', cursor: 'pointer' }}>
        <input type="checkbox" checked={shown} onChange={onToggleShown} />
        Show on the dashboard
      </label>
      <ReminderFields
        period={goal.period}
        value={{ time: goal.remind_time ?? null, days: goal.remind_days ?? null }}
        onChange={(r) => onChange({ remind_time: r.time, remind_days: r.days })}
      />
    </div>
  )
}
// ── Add goal form (in modal) ──────────────────────────────────────────────────

// ── Small form pieces ─────────────────────────────────────────────────────────

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={fieldStyle}>
      <span style={{ ...mutedXs, fontWeight: 500 }}>{label}</span>
      {children}
    </label>
  )
}

function Chips<T extends string>({ value, options, onChange }: {
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (v: T) => void
}) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)} style={o.value === value ? chipOn : chipOff}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Number input that lets you clear and retype without snapping back. */
function NumInput({ value, onChange, allowEmpty = false, placeholder }: {
  value: number | null
  onChange: (n: number | null) => void
  allowEmpty?: boolean
  placeholder?: string
}) {
  const [text, setText] = useState(value === null ? '' : String(value))

  useEffect(() => {
    const parsed = parseFloat(text)
    const current = isNaN(parsed) ? null : parsed
    if (current !== value) setText(value === null ? '' : String(value))
  }, [value])

  return (
    <input
      type="number"
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        setText(e.target.value)
        const n = parseFloat(e.target.value)
        if (!isNaN(n)) onChange(n)
        else if (allowEmpty && e.target.value === '') onChange(null)
      }}
      style={inputStyle}
      onFocus={focusIn}
      onBlur={focusOut}
    />
  )
}

// ── Styles ────────────────────────────────────────────────────────────────────

const focusIn = (e: React.FocusEvent<HTMLInputElement>) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }
const focusOut = (e: React.FocusEvent<HTMLInputElement>) => { e.currentTarget.style.borderColor = 'var(--color-border)' }

const layoutStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  maxWidth: 520,
  margin: '0 auto',
  padding: '16px 16px 24px',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-4)',
}

const titleStyle: React.CSSProperties = { ...cardTitle, margin: '10px 0 var(--space-4)' }

const fieldGrid: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 'var(--space-3)',
}

const fieldStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4 }

const labelStyle: React.CSSProperties = { fontSize: 'var(--text-sm)', fontWeight: 500 }

const mutedXs: React.CSSProperties = { fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }

const savedStyle: React.CSSProperties = { fontSize: 'var(--text-sm)', fontWeight: 500, margin: '8px 0 0' }

const inputStyle: React.CSSProperties = {
  padding: '8px 10px',
  border: '1.5px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-sm)',
  backgroundColor: 'var(--color-bg)',
  color: 'var(--color-text-primary)',
  outline: 'none',
  width: '100%',
  boxSizing: 'border-box',
  fontFamily: 'var(--font-sans)',
  transition: 'border-color var(--transition-fast)',
}

const editorBox: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-3)',
  padding: 'var(--space-3)',
  backgroundColor: 'var(--color-bg)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-lg)',
}

const chipOff: React.CSSProperties = {
  border: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
  borderRadius: 'var(--radius-full)',
  padding: '6px 12px',
  fontSize: 'var(--text-sm)',
  cursor: 'pointer',
  color: 'var(--color-text-primary)',
  fontFamily: 'var(--font-sans)',
}

const chipOn: React.CSSProperties = {
  ...chipOff,
  background: 'var(--color-accent-light)',
  borderColor: 'var(--color-accent)',
  color: 'var(--color-accent-dark)',
  fontWeight: 600,
}

/** A round colour button in Settings > Appearance */
function swatchStyle(colour: string, selected: boolean): React.CSSProperties {
  return {
    width: 34, height: 34, borderRadius: '50%', backgroundColor: colour, cursor: 'pointer', padding: 0, flexShrink: 0,
    border: selected ? '3px solid var(--color-text-primary)' : '3px solid transparent',
    boxShadow: selected ? '0 0 0 2px var(--color-surface) inset' : 'none',
  }
}
