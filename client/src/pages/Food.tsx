import React, { useEffect, useRef, useState } from 'react'
import { format } from 'date-fns'
import { Card } from '../components/Card'
import { Modal } from '../components/Modal'
import { getFood, getFoodLibrary, addFood, updateFood, deleteFood, setFoodDayConfirmed } from '../api/food'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'
import { RING_SIZE } from '../components/ProgressRing'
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

export function Food() {
  const today = format(new Date(), 'yyyy-MM-dd')
  const [entries, setEntries] = useState<FoodEntry[]>([])
  const [library, setLibrary] = useState<FoodLibraryItem[]>([])
  const [confirmed, setConfirmed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [editEntry, setEditEntry] = useState<FoodEntry | null>(null)
  const [busy, setBusy] = useState(false)

  function load() {
    setError(false)
    Promise.all([getFood(today), getFoodLibrary()])
      .then(([day, lib]) => {
        setEntries(day.entries)
        setConfirmed(day.confirmed)
        setLibrary(lib.entries)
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

  return (
    <main style={layoutStyle}>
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
      ) : entries.length === 0 ? (
        <p style={mutedStyle}>Nothing logged today. Add something above.</p>
      ) : (
        <div style={gridStyle}>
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
      )}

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
}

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
  const [saving, setSaving] = useState(false)
  const [picked, setPicked] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)

  useEffect(() => { nameRef.current?.focus() }, [])

  const query = name.trim().toLowerCase()
  const suggestions = !library || picked || query === ''
    ? []
    : library.filter((f) => f.name.toLowerCase().includes(query)).slice(0, 6)

  function pick(f: FoodLibraryItem) {
    setName(capitalise(f.name))
    setGrams(f.grams_qty != null ? String(f.grams_qty) : '')
    setKcal(String(f.kcal))
    setProtein(String(f.protein_g))
    setPicked(true)
  }

  function clearPick() {
    setPicked(false)
    setName('')
    setGrams('')
    setKcal('')
    setProtein('')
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
      })
    } finally {
      setSaving(false)
    }
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'Enter') handleSubmit()
  }

  return (
    <>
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
      <input type="number" value={grams} onChange={(e) => setGrams(e.target.value)} onKeyDown={onKey} placeholder="Quantity (g) — optional" min={0} style={inputStyle} onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }} onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }} />
      <input type="number" value={kcal} onChange={(e) => setKcal(e.target.value)} onKeyDown={onKey} placeholder="Calories (kcal)" min={0} style={inputStyle} onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }} onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }} />
      <input type="number" value={protein} onChange={(e) => setProtein(e.target.value)} onKeyDown={onKey} placeholder="Protein (g)" min={0} style={inputStyle} onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }} onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button onClick={onCancel} disabled={saving} style={btnGoldOutline}>Cancel</button>
        <button onClick={handleSubmit} disabled={!canSave || saving} style={{ ...btnGold, opacity: canSave && !saving ? 1 : 0.5, cursor: canSave && !saving ? 'pointer' : 'not-allowed' }}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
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
