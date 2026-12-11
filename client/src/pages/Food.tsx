import React, { useEffect, useRef, useState } from 'react'
import { format } from 'date-fns'
import { Card } from '../components/Card'
import { Modal } from '../components/Modal'
import { getAllFood, addFood, updateFood, deleteFood } from '../api/food'
import { btnGold, btnGoldOutline } from '../styles/buttons'
import type { FoodEntry } from '../types'

const layoutStyle: React.CSSProperties = {
  maxWidth: 520,
  margin: '0 auto',
  padding: '16px 16px 24px',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-4)',
}

export function Food() {
  const [entries, setEntries] = useState<FoodEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [editEntry, setEditEntry] = useState<FoodEntry | null>(null)

  function load() {
    setLoading(true)
    setError(false)
    getAllFood()
      .then((r) => setEntries(r.entries))
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }

  useEffect(() => { load() }, [])

  async function handleAdd(fields: FoodFields) {
    const today = format(new Date(), 'yyyy-MM-dd')
    await addFood({ date: today, ...fields })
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

  async function handleLogToday(entry: FoodEntry) {
    const today = format(new Date(), 'yyyy-MM-dd')
    await addFood({
      date: today,
      name: entry.name,
      kcal: entry.kcal,
      protein_g: entry.protein_g,
      grams_qty: entry.grams_qty ?? undefined,
    })
  }

  return (
    <main style={layoutStyle}>
      <button onClick={() => setAddOpen(true)} style={btnGold}>
        Add food
      </button>

      {loading ? (
        <SkeletonCard />
      ) : error ? (
        <p style={mutedStyle}>Server not reachable — start the server and refresh.</p>
      ) : entries.length === 0 ? (
        <p style={mutedStyle}>No food saved yet. Add something above.</p>
      ) : (
        <Card>
          {entries.map((entry, i) => (
            <FoodRow
              key={entry.id}
              entry={entry}
              first={i === 0}
              onEdit={() => setEditEntry(entry)}
              onDelete={() => handleDelete(entry.id)}
              onLog={() => handleLogToday(entry)}
            />
          ))}
        </Card>
      )}

      {/* Add modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add food">
        <FoodForm onSave={handleAdd} onCancel={() => setAddOpen(false)} />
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

// ── Food row ──────────────────────────────────────────────────────────────────

function FoodRow({ entry, first, onEdit, onDelete, onLog }: {
  entry: FoodEntry
  first: boolean
  onEdit: () => void
  onDelete: () => void
  onLog: () => void
}) {
  return (
    <div style={{
      padding: '12px 0',
      borderTop: first ? 'none' : '1px solid var(--color-border)',
      display: 'flex',
      flexDirection: 'column',
      gap: 6,
    }}>
      {/* Name + actions */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ flex: 1, fontWeight: 600, fontSize: 'var(--text-base)' }}>{entry.name}</span>
        <button onClick={onLog} style={chipBtn} title="Log today">+ Today</button>
        <button onClick={onEdit} style={chipBtn} title="Edit">Edit</button>
        <button onClick={onDelete} style={deleteBtnStyle} aria-label="Delete">×</button>
      </div>
      {/* Macros */}
      <div style={{ display: 'flex', gap: 16, fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
        {entry.grams_qty != null && (
          <span>{entry.grams_qty} g</span>
        )}
        <span>{entry.kcal} kcal</span>
        <span>{entry.protein_g} g protein</span>
      </div>
    </div>
  )
}

// ── Food form ─────────────────────────────────────────────────────────────────

interface FoodFields {
  name: string
  grams_qty?: number
  kcal: number
  protein_g: number
}

function FoodForm({ initial, onSave, onCancel }: {
  initial?: FoodEntry
  onSave: (fields: FoodFields) => Promise<void>
  onCancel: () => void
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [grams, setGrams] = useState(initial?.grams_qty != null ? String(initial.grams_qty) : '')
  const [kcal, setKcal] = useState(initial?.kcal != null ? String(initial.kcal) : '')
  const [protein, setProtein] = useState(initial?.protein_g != null ? String(initial.protein_g) : '')
  const [saving, setSaving] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)

  useEffect(() => { nameRef.current?.focus() }, [])

  const canSave = name.trim() !== '' && kcal !== '' && protein !== ''

  async function handleSubmit() {
    if (!canSave || saving) return
    setSaving(true)
    try {
      await onSave({
        name: name.trim(),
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
      <input ref={nameRef} type="text" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={onKey} placeholder="Food name" style={inputStyle} onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }} onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }} />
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
