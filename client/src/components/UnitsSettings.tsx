import React, { useState } from 'react'
import { useUnits } from './UnitsContext'
import { distanceUnitName, weightUnitName, DISTANCE_UNITS, WEIGHT_UNITS } from '../utils/units'
import type { DistanceUnit, WeightUnit } from '../utils/units'

/** Distance and weight units. Only how things are shown changes; saved data stays in km and kg. */
export function UnitsSettings() {
  const { distance, weight, setUnits } = useUnits()
  const [problem, setProblem] = useState(false)
  const save = (patch: { distance?: DistanceUnit; weight?: WeightUnit }) => {
    setProblem(false)
    setUnits(patch).catch(() => setProblem(true))
  }
  return (
    <div style={{ marginTop: 'var(--space-4)', display: 'grid', gap: 12 }}>
      <Row label="Distance" hint="Runs, walks and distance goals">
        <Segmented
          options={DISTANCE_UNITS.map((u) => ({ value: u, label: distanceUnitName[u] }))}
          value={distance}
          onChange={(v) => save({ distance: v as DistanceUnit })}
          name="Distance unit"
        />
      </Row>
      <Row label="Weight" hint="Body weight, weight goals and lifts (lifts use lb with stone)">
        <Segmented
          options={WEIGHT_UNITS.map((u) => ({ value: u, label: weightUnitName[u] }))}
          value={weight}
          onChange={(v) => save({ weight: v as WeightUnit })}
          name="Weight unit"
        />
      </Row>
      {problem && <p style={{ ...hintStyle, color: 'var(--color-danger)', margin: 0 }}>Could not save. Check the server and try again.</p>}
    </div>
  )
}

function Row({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <div>
      <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600 }}>{label}</span>
      <span style={{ display: 'block', ...hintStyle, margin: '0 0 6px' }}>{hint}</span>
      {children}
    </div>
  )
}

function Segmented({ options, value, onChange, name }: {
  options: Array<{ value: string; label: string }>
  value: string
  onChange: (v: string) => void
  name: string
}) {
  return (
    <div role="radiogroup" aria-label={name} style={{ display: 'grid', gridTemplateColumns: `repeat(${options.length}, 1fr)`, gap: 6 }}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            role="radio"
            aria-checked={on}
            onClick={() => { if (!on) onChange(o.value) }}
            style={{
              padding: '8px 6px', borderRadius: 'var(--radius-full)', cursor: 'pointer', fontFamily: 'var(--font-sans)',
              fontSize: 'var(--text-sm)', border: `1px solid ${on ? 'var(--color-accent)' : 'var(--color-border)'}`,
              backgroundColor: on ? 'var(--color-accent-light)' : 'var(--color-surface)',
              color: on ? 'var(--color-accent-dark)' : 'var(--color-text-primary)', fontWeight: on ? 700 : 500,
            }}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

const hintStyle: React.CSSProperties = { fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }
