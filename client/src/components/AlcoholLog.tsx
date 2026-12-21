import React, { useEffect, useState } from 'react'
import { Card } from './Card'
import { Modal } from './Modal'
import { getDrinks, addDrink, deleteDrink } from '../api/drinks'
import { getDailyLogs, upsertLog } from '../api/logs'
import { btnGold, btnGoldOutline, btnGoldOutlineActive, cardTitle } from '../styles/buttons'
import type { DrinkEntry, DrinksResponse } from '../types'

interface AlcoholLogProps {
  date: string
}

interface DrinkPreset {
  name: string
  ml: number
  abv: number
}

const PRESETS: DrinkPreset[] = [
  { name: 'Pint of beer',   ml: 568, abv: 4   },
  { name: 'Pint of lager',  ml: 568, abv: 5   },
  { name: 'Pint of cider',  ml: 568, abv: 4.5 },
  { name: 'Bottle of beer', ml: 330, abv: 5   },
  { name: 'Glass of wine',  ml: 175, abv: 13  },
  { name: 'Prosecco',       ml: 125, abv: 11  },
  { name: 'Spirit',         ml: 25,  abv: 40  },
]

export function calcUnits(ml: number, abv: number): number {
  return (ml * abv) / 1000
}

export function AlcoholLog({ date }: AlcoholLogProps) {
  const [entries, setEntries] = useState<DrinkEntry[]>([])
  const [drinkFree, setDrinkFree] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  const dayUnits = entries.reduce((sum, e) => sum + e.units, 0)

  useEffect(() => {
    setLoading(true)
    setError(false)
    Promise.all([getDrinks(date), getDailyLogs(date)])
      .then(([drinksRes, logsRes]: [DrinksResponse, { date: string; logs: { id: number; date: string; habit_key: string; value: number; note?: string; created_at: string }[] }]) => {
        setEntries(drinksRes.entries)
        const dfLog = logsRes.logs.find((l) => l.habit_key === 'drink_free')
        setDrinkFree(dfLog?.value === 1)
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [date])

  async function handleDelete(id: number) {
    setEntries((prev) => prev.filter((e) => e.id !== id))
    try {
      await deleteDrink(id)
      const res = await getDrinks(date)
      setEntries(res.entries)
    } catch {
      const res = await getDrinks(date).catch(() => null)
      if (res) setEntries(res.entries)
    }
  }

  async function handleDrinkFreeToggle() {
    const newValue = drinkFree ? 0 : 1
    setDrinkFree(!drinkFree)
    try {
      await upsertLog({ date, habit_key: 'drink_free', value: newValue })
    } catch {
      setDrinkFree(drinkFree)
    }
  }

  async function handleSave(name: string, ml: number, abv: number) {
    const units = calcUnits(ml, abv)
    const optimistic: DrinkEntry = {
      id: -Date.now(), date, name, ml, abv, units,
      created_at: new Date().toISOString(),
    }
    if (drinkFree) {
      setDrinkFree(false)
      upsertLog({ date, habit_key: 'drink_free', value: 0 }).catch(() => {})
    }
    setEntries((prev) => [...prev, optimistic])
    setModalOpen(false)
    setSaving(true)
    try {
      await addDrink({ date, name, ml, abv, units })
      const res = await getDrinks(date)
      setEntries(res.entries)
    } catch {
      setEntries((prev) => prev.filter((e) => e.id !== optimistic.id))
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <Card>
        <div style={panelHeaderStyle}><h2 style={panelTitleStyle}>Alcohol</h2></div>
        <div style={{ height: 80, animation: 'pulse 1.5s ease-in-out infinite' }} />
      </Card>
    )
  }

  if (error) {
    return (
      <Card>
        <div style={panelHeaderStyle}><h2 style={panelTitleStyle}>Alcohol</h2></div>
        <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '12px 0 4px' }}>
          Server not reachable — start the server and refresh.
        </p>
      </Card>
    )
  }

  return (
    <>
      <Card style={{ height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column' }}>
        {/* Header */}
        <div style={panelHeaderStyle}>
          <h2 style={panelTitleStyle}>Alcohol</h2>
          {dayUnits > 0 && (
            <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
              {dayUnits.toFixed(1)} units
            </span>
          )}
        </div>

        {/* Logged drinks */}
        {entries.map((entry) => (
          <div key={entry.id} style={{ display: 'flex', alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--color-border)' }}>
            <span style={{ flex: 1, fontSize: 'var(--text-sm)' }}>{entry.name}</span>
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginRight: 8 }}>
              {entry.ml > 0 || entry.abv > 0
                ? `${entry.ml} ml, ${entry.abv}%, ${entry.units.toFixed(1)} u`
                : `${entry.units.toFixed(1)} u`}
            </span>
            <button onClick={() => handleDelete(entry.id)} aria-label={`Delete ${entry.name}`} style={deleteBtnStyle}>×</button>
          </div>
        ))}

        {/* Buttons */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 'auto', paddingTop: 10 }}>
          <button onClick={() => setModalOpen(true)} disabled={saving} style={{ ...btnGold, opacity: saving ? 0.6 : 1 }}>
            Drink
          </button>
          <button onClick={handleDrinkFreeToggle} disabled={saving} style={{ ...(drinkFree ? btnGoldOutlineActive : btnGoldOutline), opacity: saving ? 0.6 : 1 }}>
            DFD{drinkFree ? ' ✓' : ''}
          </button>
        </div>
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Add drink">
        <AddDrinkForm onSave={handleSave} onCancel={() => setModalOpen(false)} />
      </Modal>
    </>
  )
}

// ── Add drink form (inside Modal) ─────────────────────────────────────────────

export function AddDrinkForm({ onSave, onCancel }: {
  onSave: (name: string, ml: number, abv: number) => void
  onCancel: () => void
}) {
  const [selectedPreset, setSelectedPreset] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [ml, setMl] = useState('')
  const [abv, setAbv] = useState('')

  function handlePreset(i: number) {
    const p = PRESETS[i]
    setSelectedPreset(i)
    setName(p.name)
    setMl(String(p.ml))
    setAbv(String(p.abv))
  }

  function handleSubmit() {
    const mlNum = parseFloat(ml)
    const abvNum = parseFloat(abv)
    if (!name.trim() || isNaN(mlNum) || isNaN(abvNum)) return
    onSave(name.trim(), mlNum, abvNum)
  }

  const units = calcUnits(parseFloat(ml) || 0, parseFloat(abv) || 0)
  const canSave = name.trim() !== '' && ml !== '' && abv !== ''

  return (
    <>
      {/* Preset chips */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {PRESETS.map((p, i) => (
          <button
            key={p.name}
            onClick={() => handlePreset(i)}
            style={{
              border: `1px solid ${selectedPreset === i ? 'var(--color-accent)' : 'var(--color-border)'}`,
              backgroundColor: selectedPreset === i ? 'var(--color-accent-light)' : 'var(--color-surface)',
              color: selectedPreset === i ? 'var(--color-accent-dark)' : 'var(--color-text-primary)',
              borderRadius: 'var(--radius-full)',
              padding: '6px 12px',
              fontSize: 'var(--text-sm)',
              cursor: 'pointer',
              fontFamily: 'var(--font-sans)',
            }}
          >
            {p.name}
          </button>
        ))}
      </div>

      <input type="text" placeholder="Drink name" value={name} onChange={(e) => setName(e.target.value)} style={inputStyle} onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }} onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <input type="number" placeholder="Volume (ml)" value={ml} onChange={(e) => setMl(e.target.value)} style={inputStyle} onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }} onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }} />
        <input type="number" placeholder="ABV (%)" value={abv} onChange={(e) => setAbv(e.target.value)} style={inputStyle} onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }} onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }} />
      </div>

      {(ml || abv) && (
        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-accent-dark)' }}>
          {units.toFixed(1)} units
        </p>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button onClick={onCancel} style={btnGoldOutline}>Cancel</button>
        <button onClick={handleSubmit} disabled={!canSave} style={{ ...btnGold, opacity: canSave ? 1 : 0.5, cursor: canSave ? 'pointer' : 'not-allowed' }}>Save</button>
      </div>
    </>
  )
}

// ── Styles ────────────────────────────────────────────────────────────────────

const panelHeaderStyle: React.CSSProperties = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '10px 0 4px',
}
const panelTitleStyle = cardTitle
const deleteBtnStyle: React.CSSProperties = {
  border: 0, background: 'none', color: 'var(--color-text-muted)', fontSize: 20, padding: '0 4px', lineHeight: 1, cursor: 'pointer',
}
const inputStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', outline: 'none', transition: 'border-color var(--transition-fast)', fontFamily: 'var(--font-sans)',
}
