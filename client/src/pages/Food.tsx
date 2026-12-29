import React, { useEffect, useRef, useState } from 'react'
import { format } from 'date-fns'
import { Card } from '../components/Card'
import { Modal } from '../components/Modal'
import { getFood, getFoodLibrary, addFood, updateFood, deleteFood, setFoodDayConfirmed } from '../api/food'
import { getDrinks } from '../api/drinks'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'
import { RING_SIZE } from '../components/ProgressRing'
import { MealsPanel } from '../components/MealsPanel'
import { CounterCard, WATER, useDailyHabits } from '../components/DailyHabits'
import { useTrackers, TrackerOff } from '../components/TrackersContext'
import { BarcodeScan } from '../components/BarcodeScan'
import type { ScanResult } from '../components/BarcodeScan'
import { saveProduct } from '../api/barcode'
import { FoodSearch } from '../components/FoodSearch'
import type { FoodSearchResult } from '../api/foodSearch'
import type { FoodEntry, FoodLibraryItem } from '../types'

const gridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gridAutoRows: '1fr',
  gap: 'var(--space-4)',
}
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

function capitalise(name: string): string {
  const t = name.trim()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

type FoodTab = 'today' | 'meals' | 'recipes'
const TABS: Array<{ key: FoodTab; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'meals', label: 'Meals' },
  { key: 'recipes', label: 'Recipes' },
]

export function Food() {
  const trackers = useTrackers()
  const [tab, setTab] = useState<FoodTab>('today')
  const today = format(new Date(), 'yyyy-MM-dd')
  // Water is part of the day's food log: it sits with the food and is locked when the day is saved
  const habits = useDailyHabits(today)
  const [entries, setEntries] = useState<FoodEntry[]>([])
  const [library, setLibrary] = useState<FoodLibraryItem[]>([])
  const [confirmed, setConfirmed] = useState(false)
  // Drinks logged today count towards the day's calories
  const [drinks, setDrinks] = useState({ count: 0, kcal: 0 })
const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [editEntry, setEditEntry] = useState<FoodEntry | null>(null)
  const [busy, setBusy] = useState(false)

  function load() {
    setError(false)
    Promise.all([getFood(today), getFoodLibrary(), getDrinks(today).catch(() => null)])
      .then(([day, lib, drinkDay]) => {
        setEntries(day.entries)
        setConfirmed(day.confirmed)
        setLibrary(lib.entries)
        setDrinks({ count: drinkDay?.entries.length ?? 0, kcal: drinkDay?.kcal_total ?? 0 })
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }

  useEffect(() => { load() }, [])

  async function handleAdd(fields: FoodFields) {
    const existing = entries.find((e) => sameName(e.name, fields.name))
    if (existing) {
      // Already logged today: update that entry instead of adding a second one
      await updateFood(existing.id, fields)
    } else {
      await addFood({ date: today, ...fields })
    }
    setAddOpen(false)
    load()
  }

  async function handleUpdate(fields: FoodFields) {
    if (!editEntry) return
    await updateFood(editEntry.id, fields)
    setEditEntry(null)
    load()
  }

  async function handleDelete(id: number) {
    await deleteFood(id)
    setEntries((prev) => prev.filter((e) => e.id !== id))
  }

  async function handleConfirm(next: boolean) {
    setBusy(true)
    try {
      await setFoodDayConfirmed(today, next)
      setConfirmed(next)
    } finally {
      setBusy(false)
    }
  }

  if (!trackers.food && !trackers.water) return <TrackerOff name="Food and water" />
  // Water on its own: no food log, meals or recipes
  if (!trackers.food) {
    return (
      <main style={layoutStyle}>
        <div style={gridStyle}>
          {habits.error ? (
            <p style={mutedStyle}>Water could not be loaded. Check the server and refresh.</p>
          ) : (
            <CounterCard
              def={WATER}
              target={habits.targets[WATER.key]}
              value={habits.valueOf(WATER.key)}
              isPending={habits.pendingKeys.has(WATER.key) || habits.loading}
              onChange={(step) => habits.changeCounter(WATER.key, step)}
            />
          )}
        </div>
      </main>
    )
  }
  return (
    <main style={layoutStyle}>
      <div role="tablist" aria-label="Food" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            style={tab === t.key ? tabActiveStyle : tabStyle}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab !== 'today' && (
        <>
          {confirmed && <p style={{ ...mutedStyle, margin: 0 }}>Today is saved. Reopen the day on the Today tab to add food.</p>}
          <MealsPanel
            kind={tab === 'meals' ? 'meal' : 'recipe'}
            date={today}
            locked={confirmed}
            onLogged={() => { load(); setTab('today') }}
          />
        </>
      )}

      {tab === 'today' && (<>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button onClick={() => setAddOpen(true)} disabled={confirmed} style={{ ...btnGold, opacity: confirmed ? 0.5 : 1, cursor: confirmed ? 'not-allowed' : 'pointer' }}>
          Add food
        </button>
        {confirmed ? (
          <button onClick={() => handleConfirm(false)} disabled={busy} style={btnGoldOutline}>Reopen day</button>
        ) : (
          <button onClick={() => handleConfirm(true)} disabled={busy || loading || error || entries.length === 0} style={{ ...btnGoldOutline, opacity: busy || loading || error || entries.length === 0 ? 0.5 : 1, cursor: busy || loading || error || entries.length === 0 ? 'not-allowed' : 'pointer' }}>
            Save day
          </button>
        )}
      </div>
      {confirmed && <p style={{ ...mutedStyle, margin: 0 }}>Today is saved. Reopen the day to make changes.</p>}

      {loading ? (
        <SkeletonCard />
      ) : error ? (
        <p style={mutedStyle}>Server not reachable — start the server and refresh.</p>
      ) : (
        <>
        {/* The day's totals: food plus drinks */}
        {(entries.length > 0 || drinks.kcal > 0) && (
          <p style={{ ...mutedStyle, margin: 0 }}>
            Today: <b style={{ color: 'var(--color-text-primary)' }}>{Math.round(entries.reduce((s, e) => s + e.kcal, 0) + drinks.kcal)} kcal</b>
            {drinks.kcal > 0 && ` (${drinks.kcal} from drinks)`}
            {' · '}
            <b style={{ color: 'var(--color-text-primary)' }}>{Math.round(entries.reduce((s, e) => s + e.protein_g, 0) * 10) / 10} g protein</b>
            {macroTotal(entries, 'fat_g')}
            {macroTotal(entries, 'carbs_g')}
          </p>
        )}
        <div style={gridStyle}>
          {trackers.water && !habits.error && (
            <CounterCard
              def={WATER}
              target={habits.targets[WATER.key]}
              value={habits.valueOf(WATER.key)}
              isPending={habits.pendingKeys.has(WATER.key) || habits.loading}
              locked={confirmed}
              onChange={(step) => habits.changeCounter(WATER.key, step)}
            />
          )}
          {drinks.count > 0 && (
            <Card style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <div style={{ padding: '10px 0 12px' }}>
                <span style={cardTitle}>Alcohol</span>
              </div>
              <div style={{ minHeight: RING_SIZE + 6, display: 'flex', flexDirection: 'column', gap: 2, fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
                <span>{drinks.count} {drinks.count === 1 ? 'drink' : 'drinks'}</span>
                <span>{drinks.kcal} kcal</span>
                <span style={{ marginTop: 'auto', fontSize: 'var(--text-xs)' }}>Counted in today's calories. Change drinks on the Today page.</span>
              </div>
            </Card>
          )}
          {entries.map((entry) => (
            <FoodCard
              key={entry.id}
              entry={entry}
              locked={confirmed}
              onEdit={() => setEditEntry(entry)}
              onDelete={() => handleDelete(entry.id)}
            />
          ))}
        </div>
        {habits.error && <p style={mutedStyle}>Water could not be loaded. Check the server and refresh.</p>}
        {entries.length === 0 && <p style={mutedStyle}>No food logged today. Add something above.</p>}
        </>
      )}

      </>)}

      {/* Add modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add food">
        <FoodForm library={library} loggedToday={entries} onSave={handleAdd} onCancel={() => setAddOpen(false)} />
      </Modal>

      {/* Edit modal */}
      <Modal open={editEntry !== null} onClose={() => setEditEntry(null)} title="Edit food">
        {editEntry && (
          <FoodForm
            initial={editEntry}
            onSave={handleUpdate}
            onCancel={() => setEditEntry(null)}
          />
        )}
      </Modal>
    </main>
  )
}

/** " · 52 g fat" for the day, or nothing if no food today has it. Foods without it (older entries, meals) are left out. */
function macroTotal(entries: FoodEntry[], key: 'fat_g' | 'carbs_g') {
  const known = entries.filter((e) => e[key] != null)
  if (known.length === 0) return null
  const total = Math.round(known.reduce((s, e) => s + (e[key] as number), 0) * 10) / 10
  return (
    <>
      {' · '}
      <b style={{ color: 'var(--color-text-primary)' }}>{total} g {key === 'fat_g' ? 'fat' : 'carbs'}</b>
    </>
  )
}

// ── Food card ─────────────────────────────────────────────────────────────────

function FoodCard({ entry, locked, onEdit, onDelete }: {
  entry: FoodEntry
  locked: boolean
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <Card style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      {/* Same title row and body height as the dashboard cards */}
      <div style={{ padding: '10px 0 12px', display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span style={{ ...cardTitle, flex: 1, overflowWrap: 'anywhere' }}>{capitalise(entry.name)}</span>
        {!locked && <button onClick={onDelete} style={deleteBtnStyle} aria-label={`Delete ${entry.name}`}>×</button>}
      </div>
      <div style={{ minHeight: RING_SIZE + 6, flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
          {entry.grams_qty != null && <span>{entry.grams_qty} g</span>}
          <span>{entry.kcal} kcal</span>
          <span>{entry.protein_g} g protein</span>
          {entry.fat_g != null && <span>{entry.fat_g} g fat</span>}
          {entry.carbs_g != null && <span>{entry.carbs_g} g carbs</span>}
        </div>
        {!locked && (
          <div>
            <button onClick={onEdit} style={chipBtn} title="Edit">Edit</button>
          </div>
        )}
      </div>
    </Card>
  )
}

// ── Food form ─────────────────────────────────────────────────────────────────

interface FoodFields {
  name: string
  grams_qty?: number
  kcal: number
  protein_g: number
  /** null when left empty */
  fat_g: number | null
  carbs_g: number | null
}

const r1 = (n: number) => Math.round(n * 10) / 10
/** An amount for the grams eaten from a per-100 g value, as text for an input ('' when the product does not say). */
const scaled = (per100g: number | null | undefined, g: number) => (per100g == null ? '' : String(r1((per100g * g) / 100)))

function FoodForm({ initial, library, loggedToday, onSave, onCancel }: {
  initial?: FoodEntry
  library?: FoodLibraryItem[]
  loggedToday?: FoodEntry[]
  onSave: (fields: FoodFields) => Promise<void>
  onCancel: () => void
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [grams, setGrams] = useState(initial?.grams_qty != null ? String(initial.grams_qty) : '')
  const [kcal, setKcal] = useState(initial?.kcal != null ? String(initial.kcal) : '')
  const [protein, setProtein] = useState(initial?.protein_g != null ? String(initial.protein_g) : '')
  const [fat, setFat] = useState(initial?.fat_g != null ? String(initial.fat_g) : '')
  const [carbs, setCarbs] = useState(initial?.carbs_g != null ? String(initial.carbs_g) : '')
  const [saving, setSaving] = useState(false)
  const [picked, setPicked] = useState(false)
  // A scanned product: its barcode, and its values per 100 g so the amount eaten can change them
  const [scanOpen, setScanOpen] = useState(false)
  const [barcode, setBarcode] = useState<string | null>(null)
  const [per100, setPer100] = useState<{ kcal: number; protein: number; fat: number | null; carbs: number | null } | null>(null)
  const [servingG, setServingG] = useState<number | null>(null)
  // A food found by searching: where it came from, and portions to pick instead of typing a quantity
  const [searchOpen, setSearchOpen] = useState(false)
  const [from, setFrom] = useState<'scan' | 'search' | null>(null)
  const [portions, setPortions] = useState<Array<{ label: string; grams: number }>>([])
  const nameRef = useRef<HTMLInputElement>(null)

  useEffect(() => { nameRef.current?.focus() }, [])

  const query = name.trim().toLowerCase()
  const suggestions = !library || picked || from !== null || query === ''
    ? []
    : library.filter((f) => f.name.toLowerCase().includes(query)).slice(0, 6)

  function pick(f: FoodLibraryItem) {
    setName(capitalise(f.name))
    setGrams(f.grams_qty != null ? String(f.grams_qty) : '')
    setKcal(String(f.kcal))
    setProtein(String(f.protein_g))
    setFat(f.fat_g != null ? String(f.fat_g) : '')
    setCarbs(f.carbs_g != null ? String(f.carbs_g) : '')
    setPicked(true)
  }

  function handleScan(r: ScanResult) {
    setFrom('scan')
    setPortions([])
    setBarcode(r.barcode)
    const p = r.product
    if (p?.name) setName(capitalise(p.name))
    setServingG(p?.serving_g ?? null)
    if (p && p.kcal_per_100g !== null && p.protein_per_100g !== null) {
      const amount = p.serving_g ?? 100
      setPer100({ kcal: p.kcal_per_100g, protein: p.protein_per_100g, fat: p.fat_per_100g ?? null, carbs: p.carbs_per_100g ?? null })
      setGrams(String(amount))
      setKcal(String(Math.round((p.kcal_per_100g * amount) / 100)))
      setProtein(String(Math.round(((p.protein_per_100g * amount) / 100) * 10) / 10))
      setFat(scaled(p.fat_per_100g, amount))
      setCarbs(scaled(p.carbs_per_100g, amount))
    } else {
      setPer100(null)
    }
  }

  /** A food picked from the search: its values per 100 g, and its serving if it has one. */
  function handlePick(r: FoodSearchResult) {
    setFrom('search')
    setPicked(false)
    setBarcode(r.barcode)
    const withBrand = r.brand && !r.name.toLowerCase().includes(r.brand.toLowerCase()) ? `${r.name} (${r.brand})` : r.name
    setName(capitalise(withBrand))
    setServingG(r.serving_g)
    setPer100({ kcal: r.kcal_per_100g, protein: r.protein_per_100g, fat: r.fat_per_100g, carbs: r.carbs_per_100g })
    const serving = r.serving_g
    const servingLabel = r.serving_label ? r.serving_label.replace(/^per\s+/i, '') : serving ? `1 serving (${serving} g)` : ''
    setPortions([
      ...(serving ? [{ label: servingLabel, grams: serving }, { label: '2 servings', grams: Math.round(serving * 2 * 10) / 10 }] : []),
      { label: '100 g', grams: 100 },
    ])
    const amount = serving ?? 100
    setGrams(String(amount))
    setKcal(String(Math.round((r.kcal_per_100g * amount) / 100)))
    setProtein(String(Math.round(((r.protein_per_100g * amount) / 100) * 10) / 10))
    setFat(scaled(r.fat_per_100g, amount))
    setCarbs(scaled(r.carbs_per_100g, amount))
  }

  // Changing the amount eaten re-works the calories and protein from the scanned product
  function changeGrams(value: string) {
    setGrams(value)
    const g = parseFloat(value)
    if (per100 && g > 0) {
      setKcal(String(Math.round((per100.kcal * g) / 100)))
      setProtein(String(Math.round(((per100.protein * g) / 100) * 10) / 10))
      setFat(scaled(per100.fat, g))
      setCarbs(scaled(per100.carbs, g))
    }
  }

  function clearPick() {
    setPicked(false)
    setFrom(null)
    setPortions([])
    setBarcode(null)
    setPer100(null)
    setName('')
    setGrams('')
    setKcal('')
    setProtein('')
    setFat('')
    setCarbs('')
    nameRef.current?.focus()
  }

  const alreadyLogged = !initial && name.trim() !== '' && (loggedToday ?? []).some((e) => sameName(e.name, name))

  const canSave = name.trim() !== '' && kcal !== '' && protein !== ''

  async function handleSubmit() {
    if (!canSave || saving) return
    setSaving(true)
    try {
      await onSave({
        name: capitalise(name),
        grams_qty: grams !== '' ? parseFloat(grams) : undefined,
        kcal: parseFloat(kcal),
        protein_g: parseFloat(protein),
        fat_g: fat.trim() === '' ? null : parseFloat(fat),
        carbs_g: carbs.trim() === '' ? null : parseFloat(carbs),
      })
      // Remember the product so the next scan finds it, with any values you corrected
      const g = parseFloat(grams)
      if (barcode && (per100 || g > 0)) {
        await saveProduct({
          barcode,
          name: capitalise(name),
          kcal_per_100g: per100?.kcal ?? Math.round(((parseFloat(kcal) / g) * 100) * 10) / 10,
          protein_per_100g: per100?.protein ?? Math.round(((parseFloat(protein) / g) * 100) * 10) / 10,
          // Fat and carbs per 100 g: from the product, or worked out from what you typed
          fat_per_100g: per100 ? per100.fat : fat.trim() !== '' && g > 0 ? r1((parseFloat(fat) / g) * 100) : null,
          carbs_per_100g: per100 ? per100.carbs : carbs.trim() !== '' && g > 0 ? r1((parseFloat(carbs) / g) * 100) : null,
          serving_g: servingG,
        }).catch(() => { /* the food is saved; the barcode just is not remembered */ })
      }
    } finally {
      setSaving(false)
    }
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'Enter') handleSubmit()
  }

  return (
    <>
      {!initial && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <button type="button" onClick={() => setScanOpen(true)} style={btnGoldOutline}>
            {from === 'scan' ? 'Scan another' : 'Scan a barcode'}
          </button>
          <button type="button" onClick={() => setSearchOpen(true)} style={btnGoldOutline}>
            {from === 'search' ? 'Search again' : 'Search foods'}
          </button>
        </div>
      )}
      {from === 'scan' && barcode && (
        <p style={{ ...mutedStyle, margin: 0 }}>
          Barcode {barcode}.{per100 ? ' Change the quantity and the calories and protein follow.' : ' Enter the calories and protein by hand and they will be remembered for this barcode.'}
        </p>
      )}
      {from === 'search' && (
        <p style={{ ...mutedStyle, margin: 0 }}>
          Pick a portion or change the quantity, and the calories and protein follow. It is remembered for next time.
        </p>
      )}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input ref={nameRef} type="text" value={name} readOnly={picked} onChange={(e) => setName(e.target.value)} onKeyDown={onKey} placeholder="Food name" autoComplete="off" style={{ ...inputStyle, ...(picked ? { opacity: 0.75 } : {}) }} onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }} onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }} />
        {picked && <button type="button" onClick={clearPick} style={chipBtn}>Change</button>}
      </div>
      {suggestions.length > 0 && (
        <div role="listbox" style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', overflow: 'hidden' }}>
          {suggestions.map((f, i) => (
            <button key={f.id} type="button" role="option" aria-selected={false} onClick={() => pick(f)} style={{ ...suggestionStyle, borderTop: i === 0 ? 'none' : '1px solid var(--color-border)' }}>
              <span style={{ fontWeight: 600 }}>{capitalise(f.name)}</span>
              <span style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)' }}>
                {f.grams_qty != null ? `${f.grams_qty} g · ` : ''}{f.kcal} kcal · {f.protein_g} g protein
              </span>
            </button>
          ))}
        </div>
      )}
      {alreadyLogged && (
        <p style={{ ...mutedStyle, margin: 0, color: 'var(--color-accent-dark)' }}>
          Already logged today. Saving will update that entry.
        </p>
      )}
      {per100 && portions.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }} role="group" aria-label="Portion">
          {portions.map((pt) => {
            const on = parseFloat(grams) === pt.grams
            return (
              <button key={pt.label} type="button" onClick={() => changeGrams(String(pt.grams))} aria-pressed={on}
                style={{ ...chipBtn, padding: '5px 12px', fontSize: 'var(--text-sm)', ...(on ? { background: 'var(--color-accent-light)', fontWeight: 700 } : {}) }}>
                {pt.label}
              </button>
            )
          })}
        </div>
      )}
      <input type="number" value={grams} onChange={(e) => changeGrams(e.target.value)} onKeyDown={onKey} placeholder="Quantity (g) — optional" min={0} style={inputStyle} onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }} onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }} />
      <input type="number" value={kcal} onChange={(e) => { setKcal(e.target.value); setPer100(null) }} onKeyDown={onKey} placeholder="Calories (kcal)" min={0} style={inputStyle} onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }} onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }} />
      <input type="number" value={protein} onChange={(e) => { setProtein(e.target.value); setPer100(null) }} onKeyDown={onKey} placeholder="Protein (g)" min={0} style={inputStyle} onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }} onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <input type="number" value={fat} onChange={(e) => { setFat(e.target.value); setPer100(null) }} onKeyDown={onKey} placeholder="Fat (g), optional" aria-label="Fat in grams" min={0} style={inputStyle} onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }} onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }} />
        <input type="number" value={carbs} onChange={(e) => { setCarbs(e.target.value); setPer100(null) }} onKeyDown={onKey} placeholder="Carbs (g), optional" aria-label="Carbohydrate in grams" min={0} style={inputStyle} onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }} onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button onClick={onCancel} disabled={saving} style={btnGoldOutline}>Cancel</button>
        <button onClick={handleSubmit} disabled={!canSave || saving} style={{ ...btnGold, opacity: canSave && !saving ? 1 : 0.5, cursor: canSave && !saving ? 'pointer' : 'not-allowed' }}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
      <BarcodeScan open={scanOpen} onClose={() => setScanOpen(false)} onResult={handleScan} />
      <FoodSearch open={searchOpen} initialQuery={picked ? '' : name} onClose={() => setSearchOpen(false)} onPick={handlePick} />
    </>
  )
}

// ── Skeleton ──────────────────────────────────────────────────────────────────

function SkeletonCard() {
  return (
    <div style={{ height: 200, backgroundColor: 'var(--color-surface)', borderRadius: 'var(--radius-xl)', border: '1px solid var(--color-border)', animation: 'pulse 1.5s ease-in-out infinite' }} />
  )
}

// ── Styles ────────────────────────────────────────────────────────────────────

const tabStyle: React.CSSProperties = {
  border: '1px solid var(--color-border)', borderRadius: 'var(--radius-full)', background: 'var(--color-surface)',
  color: 'var(--color-text-secondary)', padding: '8px 4px', fontSize: 'var(--text-sm)', fontWeight: 500,
  cursor: 'pointer', fontFamily: 'var(--font-sans)',
}
const tabActiveStyle: React.CSSProperties = {
  ...tabStyle, background: 'var(--color-accent-light)', borderColor: 'var(--color-accent)', color: 'var(--color-accent-dark)', fontWeight: 700,
}
const mutedStyle: React.CSSProperties = {
  color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)',
}
const inputStyle: React.CSSProperties = {
  width: '100%', padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-base)', backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', outline: 'none', boxSizing: 'border-box', fontFamily: 'var(--font-sans)', transition: 'border-color var(--transition-fast)',
}
const deleteBtnStyle: React.CSSProperties = {
  border: 0, background: 'none', color: 'var(--color-text-muted)', fontSize: 20, cursor: 'pointer', padding: '0 4px', lineHeight: 1,
}
const chipBtn: React.CSSProperties = {
  border: '1px solid var(--color-accent)', borderRadius: 'var(--radius-full)', background: 'none', color: 'var(--color-accent-dark)', padding: '3px 10px', fontSize: 'var(--text-xs)', fontWeight: 500, cursor: 'pointer', fontFamily: 'var(--font-sans)', whiteSpace: 'nowrap',
}
const suggestionStyle: React.CSSProperties = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, width: '100%', padding: '10px 12px', border: 0, background: 'var(--color-bg)', color: 'var(--color-text-primary)', fontSize: 'var(--text-base)', fontFamily: 'var(--font-sans)', textAlign: 'left', cursor: 'pointer',
}
