import React, { useEffect, useState } from 'react'
import { Card } from './Card'
import { Modal } from './Modal'
import { getDrinks, addDrink, deleteDrink, getSavedDrinks, deleteSavedDrink } from '../api/drinks'
import { getDailyLogs, upsertLog } from '../api/logs'
import { btnGold, btnGoldOutline, btnGoldOutlineActive, cardTitle } from '../styles/buttons'
import { estimateDrinkKcal } from '../utils/drinkKcal'
import type { DrinkEntry, DrinksResponse, SavedDrink } from '../types'

interface AlcoholLogProps {
  date: string
  /** Called after drinks are added or removed, so calories elsewhere on the page can refresh. */
  onChange?: () => void
}
interface DrinkPreset {
  name: string
  ml: number
  abv: number
  /** Typical calories in one, including what beer, cider and wine add beyond the alcohol. */
  kcal: number
}

const PRESETS: DrinkPreset[] = [
  { name: 'Pint of beer',   ml: 568, abv: 4,   kcal: 180 },
  { name: 'Pint of lager',  ml: 568, abv: 5,   kcal: 215 },
  { name: 'Pint of cider',  ml: 568, abv: 4.5, kcal: 210 },
  { name: 'Bottle of beer', ml: 330, abv: 5,   kcal: 140 },
  { name: 'Glass of wine',  ml: 175, abv: 13,  kcal: 130 },
  { name: 'Prosecco',       ml: 125, abv: 11,  kcal: 90  },
  { name: 'Spirit',         ml: 25,  abv: 40,  kcal: 55  },
]

export function calcUnits(ml: number, abv: number): number {
  return (ml * abv) / 1000
}

export function AlcoholLog({ date, onChange }: AlcoholLogProps) {
  const [entries, setEntries] = useState<DrinkEntry[]>([])
  const [drinkFree, setDrinkFree] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  const dayUnits = entries.reduce((sum, e) => sum + e.units, 0)
  const dayKcal = Math.round(entries.reduce((sum, e) => sum + (e.kcal ?? 0), 0))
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
      onChange?.()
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

  async function handleSave(name: string, ml: number, abv: number, quantity: number, kcal?: number) {
    const units = calcUnits(ml, abv)
    const stamp = Date.now()
    const optimistic: DrinkEntry[] = Array.from({ length: quantity }, (_, i) => ({
      id: -(stamp + i), date, name, ml, abv, units, kcal: kcal ?? null,
created_at: new Date().toISOString(),
    }))
    if (drinkFree) {
      setDrinkFree(false)
      upsertLog({ date, habit_key: 'drink_free', value: 0 }).catch(() => {})
    }
    setEntries((prev) => [...prev, ...optimistic])
    setModalOpen(false)
    setSaving(true)
    try {
      await addDrink({ date, name, ml, abv, units, kcal, quantity })
      const res = await getDrinks(date)
      setEntries(res.entries)
      onChange?.()
    } catch {
      setEntries((prev) => prev.filter((e) => !optimistic.some((o) => o.id === e.id)))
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
              {dayUnits.toFixed(1)} units{dayKcal > 0 ? ` · ${dayKcal} kcal` : ''}
            </span>
          )}
        </div>

        {/* Logged drinks */}
        {entries.map((entry) => (
          <div key={entry.id} style={{ display: 'flex', alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--color-border)' }}>
            <span style={{ flex: 1, fontSize: 'var(--text-sm)' }}>{entry.name}</span>
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginRight: 8 }}>
              {entry.ml > 0 || entry.abv > 0
                ? `${entry.ml} ml, ${entry.abv}%, ${entry.units.toFixed(1)} u${entry.kcal != null ? `, ${entry.kcal} kcal` : ''}`
                : `${entry.units.toFixed(1)} u${entry.kcal != null ? `, ${entry.kcal} kcal` : ''}`}
            </span>
            <button onClick={() => handleDelete(entry.id)} aria-label={`Delete ${entry.name}`} style={deleteBtnStyle}>×</button>
          </div>
        ))}

        {/* Buttons */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 'auto', paddingTop: 10 }}>
          <button onClick={() => setModalOpen(true)} disabled={saving} style={{ ...btnGoldOutline, ...narrowButton, opacity: saving ? 0.6 : 1 }}>
            Drink
          </button>
          <button onClick={handleDrinkFreeToggle} disabled={saving} aria-pressed={drinkFree} style={{ ...(drinkFree ? btnGoldOutlineActive : btnGold), ...narrowButton, opacity: saving ? 0.6 : 1 }}>
            <DfdLabel on={drinkFree} />
          </button>
        </div>
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Add drink">
        <AddDrinkForm onSave={handleSave} onCancel={() => setModalOpen(false)} />
      </Modal>
    </>
  )
}

/** The buttons sit side by side in a half-width card, so on a small phone the text has to be a little smaller to fit. */
export const narrowButton: React.CSSProperties = { fontSize: 'var(--text-sm)', padding: '12px 2px' }
/** "DFD" (drink-free day), with a tick in front once the day is marked. The tick is drawn, not a font character, so every phone shows it. */
export function DfdLabel({ on }: { on: boolean }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
      {on && (
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" style={{ flexShrink: 0 }}>
          <path d="M2.5 7.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
      DFD
    </span>
  )
}
// ── Add drink form (inside Modal) ─────────────────────────────────────────────

const MAX_QUANTITY = 20

export function AddDrinkForm({ onSave, onCancel }: {
  onSave: (name: string, ml: number, abv: number, quantity: number, kcal?: number) => void
  onCancel: () => void
}) {
  const [selectedPreset, setSelectedPreset] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [ml, setMl] = useState('')
  const [abv, setAbv] = useState('')
  const [quantity, setQuantity] = useState(1)
  // Calories in one drink. Until you type or pick a value they are estimated from the size and strength.
  const [kcalText, setKcalText] = useState('')
  const [kcalAuto, setKcalAuto] = useState(true)
  const [saved, setSaved] = useState<SavedDrink[]>([])
  // True once a suggestion or chip has filled the fields, until the name is typed in again
  const [picked, setPicked] = useState(false)

  useEffect(() => {
    getSavedDrinks().then(setSaved).catch(() => { /* typing and the common drinks still work */ })
  }, [])

  // Matches appear under the name as you type, like the food log: drinks you have logged before, then common ones
  const query = name.trim().toLowerCase()
  const suggestions: Array<{ key: string; name: string; ml: number; abv: number; kcal?: number | null; savedId?: number }> = []
  if (query && !picked) {
    const seen = new Set<string>()
    const add = (d: { key: string; name: string; ml: number; abv: number; kcal?: number | null; savedId?: number }) => {
      const id = `${d.name.toLowerCase()}|${d.ml}|${d.abv}`
      if (!seen.has(id) && d.name.toLowerCase().includes(query)) { seen.add(id); suggestions.push(d) }
    }
    saved.forEach((d) => add({ key: `saved:${d.id}`, name: d.name, ml: d.ml, abv: d.abv, kcal: d.kcal, savedId: d.id }))
    PRESETS.forEach((p) => add({ key: `preset:${p.name}`, name: p.name, ml: p.ml, abv: p.abv, kcal: p.kcal }))
  }

  function fill(d: { name: string; ml: number; abv: number; kcal?: number | null }) {
    setName(d.name)
    setMl(String(d.ml))
    setAbv(String(d.abv))
    if (d.kcal != null) { setKcalText(String(d.kcal)); setKcalAuto(false) } else { setKcalText(''); setKcalAuto(true) }
    setPicked(true)
  }

  function handlePreset(i: number) {
    setSelectedPreset(i)
    fill(PRESETS[i])
  }

  function handleName(value: string) {
    setName(value)
    setPicked(false)
    setSelectedPreset(null)
  }

  function forget(id: number) {
    setSaved((cur) => cur.filter((x) => x.id !== id))
    deleteSavedDrink(id).catch(() => getSavedDrinks().then(setSaved).catch(() => {}))
  }

  function handleSubmit() {
    const mlNum = parseFloat(ml)
    const abvNum = parseFloat(abv)
    if (!name.trim() || isNaN(mlNum) || isNaN(abvNum)) return
    const kcalNum = parseFloat(kcalShown)
    onSave(name.trim(), mlNum, abvNum, quantity, Number.isFinite(kcalNum) ? kcalNum : undefined)
  }

  const perDrink = calcUnits(parseFloat(ml) || 0, parseFloat(abv) || 0)
  const estimate = estimateDrinkKcal(parseFloat(ml) || 0, parseFloat(abv) || 0)
  const kcalShown = kcalAuto ? (estimate > 0 ? String(estimate) : '') : kcalText
  const canSave = name.trim() !== '' && ml !== '' && abv !== ''
  const focusOn = (e: React.FocusEvent<HTMLInputElement>) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }
  const focusOff = (e: React.FocusEvent<HTMLInputElement>) => { e.currentTarget.style.borderColor = 'var(--color-border)' }

  return (
    <>
      {/* Common drinks: a short fixed set */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {PRESETS.map((p, i) => (
          <button
            key={p.name}
            type="button"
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

      <input
        type="text"
        placeholder="Drink name"
        value={name}
        onChange={(e) => handleName(e.target.value)}
        autoComplete="off"
        style={inputStyle}
        onFocus={focusOn}
        onBlur={focusOff}
      />
      {suggestions.length > 0 && (
        <div role="listbox" style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', overflow: 'hidden' }}>
          {suggestions.slice(0, 6).map((d, i) => (
            <div key={d.key} style={{ display: 'flex', alignItems: 'center', borderTop: i === 0 ? 'none' : '1px solid var(--color-border)', backgroundColor: 'var(--color-bg)' }}>
              <button type="button" role="option" aria-selected={false} onClick={() => fill(d)} style={suggestionStyle}>
                <span style={{ fontWeight: 600 }}>{d.name}</span>
                <span style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)', whiteSpace: 'nowrap' }}>{d.ml} ml · {d.abv}%{d.kcal != null ? ` · ${d.kcal} kcal` : ''}</span>
              </button>
              {d.savedId !== undefined && (
                <button type="button" onClick={() => forget(d.savedId as number)} aria-label={`Forget ${d.name}`} style={deleteBtnStyle}>×</button>
              )}
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <input type="number" placeholder="Volume (ml)" value={ml} onChange={(e) => setMl(e.target.value)} style={inputStyle} onFocus={focusOn} onBlur={focusOff} />
        <input type="number" placeholder="ABV (%)" value={abv} onChange={(e) => setAbv(e.target.value)} style={inputStyle} onFocus={focusOn} onBlur={focusOff} />
      </div>

      <input
        type="number"
        placeholder="Calories in one (kcal)"
        value={kcalShown}
        onChange={(e) => {
          const v = e.target.value
          setKcalText(v)
          setKcalAuto(v === '')
        }}
        style={inputStyle}
        onFocus={focusOn}
        onBlur={focusOff}
        aria-label="Calories in one drink"
      />
      {kcalAuto && kcalShown !== '' && (
        <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
          Estimated from the alcohol only. Beer, cider and wine have more from sugars, so change it if you know the figure. It is remembered with the drink.
        </p>
      )}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>How many</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button type="button" onClick={() => setQuantity((q) => Math.max(1, q - 1))} disabled={quantity <= 1} aria-label="One fewer" style={{ ...stepBtnStyle, opacity: quantity <= 1 ? 0.4 : 1 }}>−</button>
          <span style={{ minWidth: 24, textAlign: 'center', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }} aria-live="polite">{quantity}</span>
          <button type="button" onClick={() => setQuantity((q) => Math.min(MAX_QUANTITY, q + 1))} disabled={quantity >= MAX_QUANTITY} aria-label="One more" style={{ ...stepBtnStyle, opacity: quantity >= MAX_QUANTITY ? 0.4 : 1 }}>+</button>
        </div>
      </div>

      {(ml || abv) && (
        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-accent-dark)' }}>
          {quantity > 1
            ? `${(perDrink * quantity).toFixed(1)} units (${perDrink.toFixed(1)} each)`
            : `${perDrink.toFixed(1)} units`}
          {kcalShown !== '' && ` · ${Math.round((parseFloat(kcalShown) || 0) * quantity)} kcal`}
        </p>
      )}
      <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
        Drinks you add are remembered. Start typing a name to bring one back.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button onClick={onCancel} style={btnGoldOutline}>Cancel</button>
        <button onClick={handleSubmit} disabled={!canSave} style={{ ...btnGold, opacity: canSave ? 1 : 0.5, cursor: canSave ? 'pointer' : 'not-allowed' }}>
          {quantity > 1 ? `Add ${quantity} drinks` : 'Save'}
        </button>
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
const stepBtnStyle: React.CSSProperties = {
  width: 36, height: 36, borderRadius: '50%', border: '1.5px solid var(--color-accent)', background: 'var(--color-accent-light)',
  color: 'var(--color-accent-dark)', fontSize: 20, lineHeight: 1, cursor: 'pointer', fontFamily: 'var(--font-sans)',
}
const suggestionStyle: React.CSSProperties = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, padding: '10px 12px',
  border: 0, background: 'none', color: 'var(--color-text-primary)', fontSize: 'var(--text-sm)', fontFamily: 'var(--font-sans)', textAlign: 'left', cursor: 'pointer',
}
