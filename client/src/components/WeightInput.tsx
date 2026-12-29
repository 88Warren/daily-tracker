import React, { useEffect, useRef, useState } from 'react'
import { useUnits } from './UnitsContext'
import { fromStoneLb, toKg, toStoneLb, fromKg, trim } from '../utils/units'
import type { WeightUnit } from '../utils/units'

/**
 * Typing a body weight in the chosen unit: one box for kg or lb, two for stone and pounds.
 * kg is the weight in kg (null while empty or not a number). Inputs are uncontrolled from outside: call clear() after saving.
 */
export function useWeightEntry(initialKg: number | null = null) {
  const { weight: unit } = useUnits()
  const start = (kg: number | null, u: WeightUnit) => {
    if (kg == null) return { a: '', b: '' }
    if (u === 'st') { const { st, lb } = toStoneLb(kg); return { a: String(st), b: trim(lb) } }
    return { a: trim(fromKg(kg, u)), b: '' }
  }
  const [a, setA] = useState(() => start(initialKg, unit).a)
  const [b, setB] = useState(() => start(initialKg, unit).b)

  let kg: number | null = null
  if (unit === 'st') {
    const st = a.trim() === '' ? NaN : parseFloat(a)
    const lb = b.trim() === '' ? 0 : parseFloat(b)
    if (Number.isFinite(st) && Number.isFinite(lb) && st >= 0 && lb >= 0 && lb < 14) kg = fromStoneLb(st, lb)
  } else {
    const v = parseFloat(a)
    if (Number.isFinite(v)) kg = toKg(v, unit)
  }

  // If the unit changes while something is typed, show the same weight in the new unit
  const lastKg = useRef<number | null>(kg)
  const lastUnit = useRef(unit)
  useEffect(() => {
    if (lastUnit.current !== unit) {
      lastUnit.current = unit
      const s = start(lastKg.current, unit)
      setA(s.a); setB(s.b)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unit])
  // On the render where the unit has just changed, kg is read from the old boxes in the new unit, so it is not kept
  if (unit === lastUnit.current) lastKg.current = kg
  const clear = () => { setA(''); setB('') }
  const set = (value: number | null) => { const s = start(value, unit); setA(s.a); setB(s.b) }
  const empty = a.trim() === '' && b.trim() === ''

  /** The input boxes. Call it as a function (entry.fields({...})), not as a component, so typing keeps focus. */
  function fields({ style, onEnter, disabled, label = 'Weight', placeholder }: {
    style: React.CSSProperties
    onEnter?: () => void
    disabled?: boolean
    label?: string
    placeholder?: string
  }) {
    const key = (e: React.KeyboardEvent) => { if (e.key === 'Enter') onEnter?.() }
    if (unit !== 'st') {
      return (
        <input
          type="number" inputMode="decimal" step="0.1" value={a} onChange={(e) => setA(e.target.value)} onKeyDown={key}
          placeholder={placeholder ?? (unit === 'kg' ? 'kg, e.g. 80.5' : 'lb, e.g. 177.5')} aria-label={`${label} in ${unit}`}
          disabled={disabled} style={style}
        />
      )
    }
    return (
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        <input
          type="number" inputMode="numeric" step="1" value={a} onChange={(e) => setA(e.target.value)} onKeyDown={key}
          placeholder="st" aria-label={`${label}, stone`} disabled={disabled} style={style}
        />
        <input
          type="number" inputMode="decimal" step="0.5" value={b} onChange={(e) => setB(e.target.value)} onKeyDown={key}
          placeholder="lb" aria-label={`${label}, pounds`} disabled={disabled} style={style}
        />
      </div>
    )
  }

  return { kg, empty, clear, set, unit, fields }
}
