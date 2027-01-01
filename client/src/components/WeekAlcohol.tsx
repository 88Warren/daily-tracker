import React, { useCallback, useEffect, useState } from 'react'
import { addDays, format } from 'date-fns'
import { Card } from './Card'
import { Modal } from './Modal'
import { ProgressBar } from './ProgressBar'
import { AddDrinkForm, DfdLabel, calcUnits, narrowButton } from './AlcoholLog'
import { addDrink, deleteDrink, getDrinkWeek } from '../api/drinks'
import { upsertLog } from '../api/logs'
import { btnGold, btnGoldOutline, btnGoldOutlineActive, cardTitle } from '../styles/buttons'
import type { DrinkWeekDay, DrinkWeekResponse } from '../types'

const iso = (d: Date) => format(d, 'yyyy-MM-dd')
const parse = (s: string) => new Date(s + 'T12:00:00')
const units1 = (n: number) => (Math.round(n * 10) / 10).toString()

/**
 * Alcohol for a whole week: totals against the weekly limit, a tile per day, and
 * tapping a day shows what is logged for it and lets you add or remove drinks.
 */
export function WeekAlcohol({ onChange }: { onChange?: () => void }) {
  const today = iso(new Date())
  const [anchor, setAnchor] = useState(today)
  const [week, setWeek] = useState<DrinkWeekResponse | null>(null)
  const [error, setError] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState(false)

  const load = useCallback(() => {
    return getDrinkWeek(anchor)
      .then((w) => { setWeek(w); setError(false) })
      .catch(() => setError(true))
  }, [anchor])

  useEffect(() => {
    let cancelled = false
    getDrinkWeek(anchor)
      .then((w) => { if (!cancelled) { setWeek(w); setError(false) } })
      .catch(() => { if (!cancelled) setError(true) })
    return () => { cancelled = true }
  }, [anchor])

  const selectedDay = week?.days.find((d) => d.date === selected) ?? null

  async function mutate(action: () => Promise<unknown>) {
    setBusy(true)
    setActionError(false)
    try {
      await action()
    } catch {
      setActionError(true)
    }
    await load()
    onChange?.()
    setBusy(false)
  }

  function closeDay() {
    setSelected(null)
    setAdding(false)
    setActionError(false)
  }

  function handleSave(name: string, ml: number, abv: number, quantity: number, kcal?: number) {
    if (!selectedDay) return
    const date = selectedDay.date
    const wasDrinkFree = selectedDay.drink_free
    setAdding(false)
    mutate(async () => {
      if (wasDrinkFree) await upsertLog({ date, habit_key: 'drink_free', value: 0 })
      await addDrink({ date, name, ml, abv, units: calcUnits(ml, abv), kcal, quantity })
    })
  }

  function handleDrinkFree() {
    if (!selectedDay) return
    const { date, drink_free } = selectedDay
    mutate(() => upsertLog({ date, habit_key: 'drink_free', value: drink_free ? 0 : 1 }))
  }

  if (error && !week) {
    return (
      <Card>
        <div style={{ padding: '10px 0 4px' }}><h2 style={cardTitle}>Alcohol</h2></div>
        <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '12px 0 4px' }}>
          Server not reachable — start the server and refresh.
        </p>
      </Card>
    )
  }

  if (!week) {
    return (
      <Card>
        <div style={{ padding: '10px 0 4px' }}><h2 style={cardTitle}>Alcohol</h2></div>
        <div style={{ height: 160, animation: 'pulse 1.5s ease-in-out infinite' }} />
      </Card>
    )
  }

  const isCurrentWeek = week.week_end >= today
  const remaining = week.weekly_target - week.total_units
  const status = remaining >= 0
    ? `${units1(remaining)} units left of your ${units1(week.weekly_target)} unit limit`
    : `${units1(-remaining)} units over your ${units1(week.weekly_target)} unit limit`

  return (
    <>
      <Card>
        {/* Header with week picker */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 0 12px' }}>
          <h2 style={cardTitle}>Alcohol</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              onClick={() => setAnchor(iso(addDays(parse(week.week_start), -7)))}
              aria-label="Previous week"
              style={navBtnStyle}
            >‹</button>
            <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', minWidth: 96, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
              {isCurrentWeek ? 'This week' : `${format(parse(week.week_start), 'd MMM')} – ${format(parse(week.week_end), 'd MMM')}`}
            </span>
            <button
              onClick={() => setAnchor(iso(addDays(parse(week.week_start), 7)))}
              disabled={isCurrentWeek}
              aria-label="Next week"
              style={{ ...navBtnStyle, opacity: isCurrentWeek ? 0.3 : 1, cursor: isCurrentWeek ? 'default' : 'pointer' }}
            >›</button>
          </div>
        </div>

        {/* Totals */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
          <Stat value={String(week.total_drinks)} label="Drinks" />
          <Stat value={units1(week.total_units)} label="Units" />
          <Stat value={String(week.drink_free_days)} label="Drink-free days" />
        </div>

        {/* Units against the weekly limit */}
        <div style={{ marginTop: 14 }}>
          <ProgressBar value={week.total_units} max={week.weekly_target} direction="below" />
          <div style={{ marginTop: 6, fontSize: 'var(--text-xs)', color: remaining < 0 ? 'var(--color-danger)' : 'var(--color-text-muted)' }}>
            {status}
          </div>
        </div>

        {/* Day tiles */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6, marginTop: 16 }}>
          {week.days.map((day) => (
            <DayTile
              key={day.date}
              day={day}
              isToday={day.date === today}
              future={day.date > today}
              onClick={() => setSelected(day.date)}
            />
          ))}
        </div>
        <p style={{ margin: '10px 0 0', fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
          Tap a day to see what is logged and add a missed drink.
        </p>
      </Card>

      <Modal
        open={selectedDay !== null}
        onClose={closeDay}
        title={selectedDay ? format(parse(selectedDay.date), 'EEEE d MMMM') : ''}
      >
        {selectedDay && (adding ? (
          <AddDrinkForm onSave={handleSave} onCancel={() => setAdding(false)} />
        ) : (
          <DayDetail
            day={selectedDay}
            busy={busy}
            actionError={actionError}
            weekUnits={week.total_units}
            onDelete={(id) => mutate(() => deleteDrink(id))}
            onAdd={() => setAdding(true)}
            onDrinkFree={handleDrinkFree}
          />
        ))}
      </Modal>
    </>
  )
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div style={{ backgroundColor: 'var(--color-bg)', borderRadius: 'var(--radius-md)', padding: '10px 4px', textAlign: 'center', minWidth: 0 }}>
      <div style={{ fontSize: 'var(--text-xl)', fontWeight: 700, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>{label}</div>
    </div>
  )
}

function DayTile({ day, isToday, future, onClick }: {
  day: DrinkWeekDay
  isToday: boolean
  future: boolean
  onClick: () => void
}) {
  const hasDrinks = day.units > 0 || day.drinks > 0
  let body: React.ReactNode = '+'
  let bg = 'transparent'
  let color = 'var(--color-text-muted)'
  if (day.drink_free) {
    body = 'DFD'
    bg = 'var(--color-on-track)'
    color = '#fff'
  } else if (hasDrinks) {
    body = units1(day.units)
    bg = 'var(--color-accent-light)'
    color = 'var(--color-accent-dark)'
  }
  const date = parse(day.date)
  return (
    <button
      onClick={onClick}
      disabled={future}
      aria-label={`${format(date, 'EEEE d MMMM')}: ${day.drink_free ? 'drink-free day' : hasDrinks ? `${units1(day.units)} units` : 'nothing logged'}`}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 4,
        padding: 0,
        border: 0,
        background: 'none',
        fontFamily: 'var(--font-sans)',
        cursor: future ? 'default' : 'pointer',
        opacity: future ? 0.4 : 1,
        minWidth: 0,
      }}
    >
      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>{format(date, 'EEE')}</span>
      <span style={{ fontSize: 'var(--text-xs)', fontWeight: isToday ? 700 : 400, color: isToday ? 'var(--color-accent-dark)' : 'var(--color-text-secondary)' }}>
        {format(date, 'd')}
      </span>
      <span
        style={{
          width: '100%',
          height: 40,
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 'var(--radius-md)',
          border: `1.5px solid ${isToday ? 'var(--color-accent)' : day.drink_free ? 'var(--color-on-track)' : 'var(--color-border)'}`,
          backgroundColor: bg,
          color,
          fontSize: day.drink_free ? 'var(--text-xs)' : 'var(--text-sm)',
          fontWeight: 600,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {body}
      </span>
    </button>
  )
}

function DayDetail({ day, busy, actionError, weekUnits, onDelete, onAdd, onDrinkFree }: {
  day: DrinkWeekDay
  busy: boolean
  actionError: boolean
  weekUnits: number
  onDelete: (id: number) => void
  onAdd: () => void
  onDrinkFree: () => void
}) {
  const hasDrinks = day.entries.length > 0
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
        <span>{day.drink_free ? 'Drink-free day' : `${units1(day.units)} units today`}</span>
        <span>{units1(weekUnits)} units this week</span>
      </div>

      {day.entries.map((e) => (
        <div key={e.id} style={{ display: 'flex', alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--color-border)' }}>
          <span style={{ flex: 1, fontSize: 'var(--text-sm)' }}>{e.name}</span>
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginRight: 8 }}>
            {(e.ml > 0 || e.abv > 0 ? `${e.ml} ml, ${e.abv}%, ${units1(e.units)} u` : `${units1(e.units)} u`) + (e.kcal != null ? `, ${e.kcal} kcal` : '')}
          </span>
          <button onClick={() => onDelete(e.id)} disabled={busy} aria-label={`Delete ${e.name}`} style={deleteBtnStyle}>×</button>
        </div>
      ))}

      {day.legacy_units > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--color-border)', fontSize: 'var(--text-sm)' }}>
          <span style={{ flex: 1 }}>Units entered without drinks</span>
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>{units1(day.legacy_units)} u</span>
        </div>
      )}

      {!hasDrinks && day.legacy_units === 0 && !day.drink_free && (
        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>Nothing logged for this day.</p>
      )}

      {actionError && (
        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-danger)' }}>That didn't save. Try again.</p>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, paddingTop: 4 }}>
        <button onClick={onAdd} disabled={busy} style={{ ...btnGoldOutline, ...narrowButton, opacity: busy ? 0.6 : 1 }}>Drink</button>
        <button
          onClick={onDrinkFree}
          disabled={busy || hasDrinks}
          title={hasDrinks ? 'Remove the drinks first' : undefined}
          aria-pressed={day.drink_free}
          style={{ ...(day.drink_free ? btnGoldOutlineActive : btnGold), ...narrowButton, opacity: busy || hasDrinks ? 0.5 : 1 }}
        >
          <DfdLabel on={day.drink_free} />
        </button>
      </div>
    </>
  )
}

const navBtnStyle: React.CSSProperties = {
  border: 0,
  background: 'none',
  fontSize: 24,
  lineHeight: 1,
  padding: '0 8px',
  color: 'var(--color-accent-dark)',
  cursor: 'pointer',
  fontFamily: 'var(--font-sans)',
}

const deleteBtnStyle: React.CSSProperties = {
  border: 0, background: 'none', color: 'var(--color-text-muted)', fontSize: 20, padding: '0 4px', lineHeight: 1, cursor: 'pointer',
}
