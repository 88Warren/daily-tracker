import React, { useEffect, useState } from 'react'
import { Card } from '../components/Card'
import { Modal } from '../components/Modal'
import { getYearlyGoals, getWeeklyGoals, updateYearlyTarget, updateWeeklyTarget, stopTrackingGoal, getUntrackedGoals, trackGoalAgain } from '../api/goals'
import type { UntrackedGoal } from '../api/goals'
import { getSettings, updateSettings } from '../api/settings'
import { NotificationSettings } from '../components/NotificationSettings'
import { GarminSettings } from '../components/GarminSettings'
import { getBackupInfo, runBackupNow } from '../api/backup'
import type { BackupInfo } from '../api/backup'
import { getCustomGoals, createCustomGoal, updateCustomGoal } from '../api/customGoals'
import { useLayout } from '../components/LayoutContext'
import { cardsFor } from '../cardCatalog'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'
import type {
  YearlyGoal, WeeklyGoal, AppSettings, CustomGoal, CustomGoalInput,
  GoalPeriod, GoalInputType, GoalDisplay, GoalDirection,
} from '../types'

type SaveState = 'idle' | 'saving' | 'saved' | 'error'
type YearlyEdit = { target: string; q1: string; q2: string; q3: string; q4: string }

type CardKey = GoalPeriod | 'month'

const PERIOD_NOUN: Record<GoalPeriod, string> = { day: 'daily', week: 'weekly', year: 'yearly' }

function formatBackupTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function Settings() {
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
  const [appEdits, setAppEdits] = useState<Partial<AppSettings>>({})

  // ── Custom goal state ───────────────────────────────────────────────────────
  const [customGoals, setCustomGoals] = useState<CustomGoal[]>([])
  const [customEdits, setCustomEdits] = useState<Record<number, CustomGoalInput>>({})
  const [addPeriod, setAddPeriod] = useState<GoalPeriod | null>(null)

  const layout = useLayout()
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set())
  useEffect(() => { if (layout.ready) setHiddenIds(new Set(layout.hidden)) }, [layout.ready])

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
  const [status, setStatus] = useState<Record<CardKey, SaveState>>({ day: 'idle', week: 'idle', month: 'idle', year: 'idle' })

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
      ye[g.goal_key] = {
        target: String(g.target),
        q1: String(g.q1 ?? ''),
        q2: String(g.q2 ?? ''),
        q3: String(g.q3 ?? ''),
        q4: String(g.q4 ?? ''),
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

        const we: Record<string, string> = {}
        for (const g of weekly.goals) we[g.goal_key] = String(g.target)
        setWeeklyEdits(we)

        document.documentElement.dataset.theme = appData.settings.theme
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [])

  // ── Custom goal helpers ─────────────────────────────────────────────────────
  const merged = (g: CustomGoal): CustomGoal => ({ ...g, ...customEdits[g.id] })
  const goalsFor = (period: GoalPeriod) => customGoals.filter((g) => g.period === period).map(merged)
  const feeders = customGoals.filter((g) => g.period !== 'year')
  const rowsFor = (group: 'day' | 'week' | 'month') => [
    ...cardsFor(group).map((c) => ({ id: c.id, label: c.label })),
    ...(group === 'month' ? [] : goalsFor(group).map((g) => ({ id: `custom:${g.id}`, label: g.label }))),
  ]

  function editGoal(id: number, patch: CustomGoalInput) {
    setCustomEdits((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }))
  }

  async function saveCustom(period: GoalPeriod) {
    const jobs = customGoals
      .filter((g) => g.period === period && customEdits[g.id])
      .map((g) => updateCustomGoal(g.id, customEdits[g.id]))
    await Promise.all(jobs)
    setCustomEdits((prev) => {
      const next = { ...prev }
      for (const g of customGoals) if (g.period === period) delete next[g.id]
      return next
    })
    await reloadCustom()
  }

  async function handleCreate(input: CustomGoalInput & { period: GoalPeriod; label: string; target: number }) {
    await createCustomGoal(input)
    setAddPeriod(null)
    await reloadCustom()
  }

  // ── Save handlers (one per card) ────────────────────────────────────────────
  async function saveDaily() {
    setCardStatus('day', 'saving')
    try {
      const result = await updateSettings({ ...appSettings, ...appEdits })
      setAppSettings(result.settings)
      setAppEdits({})
      document.documentElement.dataset.theme = result.settings.theme
      await saveCustom('day')
      await layout.setHidden([...hiddenIds])
      setCardStatus('day', 'saved')
    } catch {
      setCardStatus('day', 'error')
    }
  }

  async function saveWeekly() {
    setCardStatus('week', 'saving')
    try {
      await Promise.all(
        weeklyGoals.map((g) => updateWeeklyTarget(g.goal_key, parseFloat(weeklyEdits[g.goal_key]) || g.target, year)),
      )
      await saveCustom('week')
      await layout.setHidden([...hiddenIds])
      setCardStatus('week', 'saved')
    } catch {
      setCardStatus('week', 'error')
    }
  }

  async function saveYearly() {
    setCardStatus('year', 'saving')
    try {
      await Promise.all(
        yearlyGoals.map((g) => {
          const e = yearlyEdits[g.goal_key]
          if (!e) return Promise.resolve()
          return updateYearlyTarget(g.goal_key, {
            target: parseFloat(e.target) || g.target,
            q1: parseFloat(e.q1) || undefined,
            q2: parseFloat(e.q2) || undefined,
            q3: parseFloat(e.q3) || undefined,
            q4: parseFloat(e.q4) || undefined,
            label: g.label,
            unit: g.unit,
          }, goalYear)
        }),
      )
      await saveCustom('year')
      await layout.setHidden([...hiddenIds])
      setCardStatus('year', 'saved')
    } catch {
      setCardStatus('year', 'error')
    }
  }

  async function saveMonth() {
    setCardStatus('month', 'saving')
    try {
      await layout.setHidden([...hiddenIds])
      setCardStatus('month', 'saved')
    } catch {
      setCardStatus('month', 'error')
    }
  }

  // ── Theme / daily fields ────────────────────────────────────────────────────
  const currentTheme = appSettings.theme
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
    return String(appEdits[key] ?? appSettings[key] ?? '')
  }

  function setAppField(key: keyof Omit<AppSettings, 'theme'>, val: string) {
    setAppEdits((prev) => ({ ...prev, [key]: parseFloat(val) || 0 }))
  }

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <main style={layoutStyle}>
      <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: 0 }}>
        Set your targets and add your own goals for each period.
      </p>

      {loading ? (
        <div style={{ height: 200, backgroundColor: 'var(--color-surface)', borderRadius: 'var(--radius-xl)', animation: 'pulse 1.5s ease-in-out infinite' }} />
      ) : error ? (
        <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)' }}>
          Server not reachable — start the server and refresh.
        </p>
      ) : (
        <>
          {/* ── Daily ── */}
          <Card>
            <h2 style={titleStyle}>Daily goals</h2>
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

            <VisibilityList rows={rowsFor('day')} hidden={hiddenIds} onToggle={toggleHidden} />
            <CustomGoalList
              period="day"
              goals={goalsFor('day')}
              feeders={feeders}
              onChange={editGoal}
            />
            <CardActions noun="daily goals" status={status.day} onAdd={() => setAddPeriod('day')} onSave={saveDaily} />
          </Card>

          {/* ── Weekly ── */}
          <Card>
            <h2 style={titleStyle}>Weekly goals</h2>
            <div style={fieldGrid}>
              {weeklyGoals.map((goal) => (
                <label key={goal.goal_key} style={fieldStyle}>
                  <span style={labelStyle}>{goal.label} <span style={mutedXs}>({goal.unit})</span></span>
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
            <VisibilityList rows={rowsFor('week')} hidden={hiddenIds} onToggle={toggleHidden} />
            <CustomGoalList
              period="week"
              goals={goalsFor('week')}
              feeders={feeders}
              onChange={editGoal}
            />
            <CardActions noun="weekly goals" status={status.week} onAdd={() => setAddPeriod('week')} onSave={saveWeekly} />
          </Card>

          {/* ── Monthly cards ── */}
          <Card>
            <h2 style={titleStyle}>Monthly cards</h2>
            <VisibilityList rows={rowsFor('month')} hidden={hiddenIds} onToggle={toggleHidden} />
            <CardActions noun="monthly cards" status={status.month} onSave={saveMonth} />
          </Card>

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
                        {goal.label}
                        <span style={{ ...mutedXs, marginLeft: 'var(--space-2)' }}>
                          ({goal.direction === 'below' ? 'stay under' : 'reach'} {goal.unit})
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
              period="year"
              goals={goalsFor('year')}
              feeders={feeders}
              onChange={editGoal}
            />
            <CardActions noun="yearly goals" status={status.year} onAdd={() => setAddPeriod('year')} onSave={saveYearly} />
          </Card>
        </>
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

      </Card>

      {/* ── Notifications ── */}
      <NotificationSettings />
      {/* ── Garmin ── */}
      <GarminSettings />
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

      <Modal open={addPeriod !== null} onClose={() => setAddPeriod(null)} title={addPeriod ? `Add ${PERIOD_NOUN[addPeriod]} goal` : ''}>
        {addPeriod && (
          <NewGoalForm period={addPeriod} feeders={feeders} onCreate={handleCreate} onCancel={() => setAddPeriod(null)} />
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

function CustomGoalList({ period, goals, feeders, onChange }: {
  period: GoalPeriod
  goals: CustomGoal[]
  feeders: CustomGoal[]
  onChange: (id: number, patch: CustomGoalInput) => void
}) {
  if (goals.length === 0) return null
  return (
    <div style={{ marginTop: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <div style={{ ...labelStyle, fontWeight: 700 }}>Your {PERIOD_NOUN[period]} goals</div>
      {goals.map((g) => (
        <GoalEditor key={g.id} goal={g} feeders={feeders} onChange={(patch) => onChange(g.id, patch)} />
      ))}
    </div>
  )
}

function GoalEditor({ goal, feeders, onChange }: {
  goal: CustomGoal
  feeders: CustomGoal[]
  onChange: (patch: CustomGoalInput) => void
}) {
  const isYear = goal.period === 'year'
  const fed = isYear && goal.fed_by_id !== null

  return (
    <div style={editorBox}>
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

      <div style={fieldGrid}>
        <Field label="Target"><NumInput value={goal.target} onChange={(n) => n !== null && n > 0 && onChange({ target: n })} /></Field>
        <Field label="Unit">
          <input type="text" value={goal.unit} maxLength={20} onChange={(e) => onChange({ unit: e.target.value })} style={inputStyle} onFocus={focusIn} onBlur={focusOut} />
        </Field>
      </div>

      {!fed && (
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

      {!fed && goal.input_type === 'counter' && (
        <Field label="Amount per tap">
          <NumInput value={goal.step} onChange={(n) => n !== null && n > 0 && onChange({ step: n })} />
        </Field>
      )}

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

      {goal.period === 'day' && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--text-sm)', cursor: 'pointer' }}>
          <input type="checkbox" checked={goal.rollup} onChange={(e) => onChange({ rollup: e.target.checked })} />
          Show the weekly total on the Week page
        </label>
      )}

      {isYear && (
        <>
          <Field label="Fed by">
            <select
              value={goal.fed_by_id ?? ''}
              onChange={(e) => onChange({ fed_by_id: e.target.value === '' ? null : Number(e.target.value) })}
              style={inputStyle}
            >
              <option value="">Manual (log it on the Month page)</option>
              {feeders.map((f) => (
                <option key={f.id} value={f.id}>{f.label} ({PERIOD_NOUN[f.period]})</option>
              ))}
            </select>
          </Field>
          <Field label="Quarter targets (optional)">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              {(['q1', 'q2', 'q3', 'q4'] as const).map((q) => (
                <NumInput key={q} value={goal[q]} allowEmpty placeholder={q.toUpperCase()} onChange={(n) => onChange({ [q]: n })} />
              ))}
            </div>
          </Field>
        </>
      )}
    </div>
  )
}

// ── Add goal form (in modal) ──────────────────────────────────────────────────

function NewGoalForm({ period, feeders, onCreate, onCancel }: {
  period: GoalPeriod
  feeders: CustomGoal[]
  onCreate: (input: CustomGoalInput & { period: GoalPeriod; label: string; target: number }) => Promise<void>
  onCancel: () => void
}) {
  const [label, setLabel] = useState('')
  const [unit, setUnit] = useState('')
  const [target, setTarget] = useState('1')
  const [inputType, setInputType] = useState<GoalInputType>('counter')
  const [step, setStep] = useState('1')
  const [fedBy, setFedBy] = useState('')
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)

  const targetNum = parseFloat(target)
  const stepNum = parseFloat(step)
  const canSave = label.trim() !== '' && targetNum > 0 && (inputType !== 'counter' || stepNum > 0)
  const fedGoal = period === 'year' && fedBy !== ''

  async function submit() {
    if (!canSave || saving) return
    setSaving(true)
    setFailed(false)
    try {
      await onCreate({
        period,
        label: label.trim(),
        unit: unit.trim(),
        target: targetNum,
        ...(fedGoal ? { fed_by_id: Number(fedBy) } : { input_type: inputType, step: inputType === 'counter' ? stepNum : 1 }),
      })
    } catch {
      setFailed(true)
      setSaving(false)
    }
  }

  return (
    <>
      <input
        type="text" value={label} autoFocus placeholder="Goal name, e.g. Stretching"
        onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()}
        style={inputStyle} onFocus={focusIn} onBlur={focusOut}
      />
      <div style={fieldGrid}>
        <Field label={`Target per ${period === 'day' ? 'day' : period === 'week' ? 'week' : 'year'}`}>
          <input type="number" value={target} min={0} onChange={(e) => setTarget(e.target.value)} style={inputStyle} onFocus={focusIn} onBlur={focusOut} />
        </Field>
        <Field label="Unit (optional)">
          <input type="text" value={unit} maxLength={20} placeholder="min, pages…" onChange={(e) => setUnit(e.target.value)} style={inputStyle} onFocus={focusIn} onBlur={focusOut} />
        </Field>
      </div>

      {period === 'year' && (
        <Field label="Fed by">
          <select value={fedBy} onChange={(e) => setFedBy(e.target.value)} style={inputStyle}>
            <option value="">Manual (log it on the Month page)</option>
            {feeders.map((f) => (
              <option key={f.id} value={f.id}>{f.label} ({PERIOD_NOUN[f.period]})</option>
            ))}
          </select>
        </Field>
      )}

      {!fedGoal && (
        <Field label="Logged as">
          <Chips<GoalInputType>
            value={inputType}
            onChange={setInputType}
            options={[
              { value: 'counter', label: 'Counter' },
              { value: 'toggle',  label: 'Yes / no' },
              { value: 'value',   label: 'Type a value' },
            ]}
          />
        </Field>
      )}

      {!fedGoal && inputType === 'counter' && (
        <Field label="Amount per tap">
          <input type="number" value={step} min={0} onChange={(e) => setStep(e.target.value)} style={inputStyle} onFocus={focusIn} onBlur={focusOut} />
        </Field>
      )}

      {failed && <p style={{ ...savedStyle, color: 'var(--color-warning)', margin: 0 }}>Couldn't add the goal. Try again.</p>}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button onClick={onCancel} disabled={saving} style={btnGoldOutline}>Cancel</button>
        <button
          onClick={submit}
          disabled={!canSave || saving}
          style={{ ...btnGold, opacity: canSave && !saving ? 1 : 0.5, cursor: canSave && !saving ? 'pointer' : 'not-allowed' }}
        >
          {saving ? 'Adding…' : 'Add goal'}
        </button>
      </div>
    </>
  )
}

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
