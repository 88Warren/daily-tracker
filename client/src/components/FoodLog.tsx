import React, { useEffect, useRef, useState } from 'react'
import { Card } from './Card'
import { Modal } from './Modal'
import { getFood, addFood, deleteFood } from '../api/food'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'
import type { FoodEntry } from '../types'

const KCAL_TARGET = 2200
const PROTEIN_TARGET = 140

interface FoodLogProps {
  date: string
}

export function FoodLog({ date }: FoodLogProps) {
  const [entries, setEntries] = useState<FoodEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [deletingIds, setDeletingIds] = useState<Set<number>>(new Set())

  useEffect(() => {
    setLoading(true)
    setError(false)
    setModalOpen(false)
    getFood(date)
      .then((r) => setEntries(r.entries))
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [date])

  async function handleAdd(name: string, kcal: number, protein_g: number) {
    const tempId = -Date.now()
    const optimistic: FoodEntry = {
      id: tempId, date, name, kcal, protein_g, grams_qty: null,
      created_at: new Date().toISOString(),
    }
    setEntries((prev) => [...prev, optimistic])
    setModalOpen(false)
    try {
      const saved = await addFood({ date, name, kcal, protein_g })
      setEntries((prev) => prev.map((e) => (e.id === tempId ? saved : e)))
    } catch {
      setEntries((prev) => prev.filter((e) => e.id !== tempId))
    }
  }

  async function handleDelete(id: number) {
    if (deletingIds.has(id)) return
    setDeletingIds((s) => new Set(s).add(id))
    setEntries((prev) => prev.filter((e) => e.id !== id))
    try {
      await deleteFood(id)
    } catch {
      getFood(date).then((r) => setEntries(r.entries)).catch(() => {})
    } finally {
      setDeletingIds((s) => { const n = new Set(s); n.delete(id); return n })
    }
  }

  const totalKcal = entries.reduce((sum, e) => sum + e.kcal, 0)
  const totalProtein = entries.reduce((sum, e) => sum + e.protein_g, 0)
  const kcalPct = Math.min(100, (totalKcal / KCAL_TARGET) * 100)
  const proteinPct = Math.min(100, (totalProtein / PROTEIN_TARGET) * 100)

  return (
    <>
      <Card>
        <div style={panelHeaderStyle}>
          <h2 style={panelTitleStyle}>Food</h2>
        </div>

        {loading ? (
          <>
            <SkeletonSummaryRow />
            <SkeletonSummaryRow />
          </>
        ) : error ? (
          <p style={errorStyle}>Server not reachable</p>
        ) : (
          <>
            <SummaryRow label="Calories" total={totalKcal} target={KCAL_TARGET} unit="kcal" pct={kcalPct} />
            <SummaryRow label="Protein"  total={totalProtein} target={PROTEIN_TARGET} unit="g" pct={proteinPct} />

            {entries.map((entry) => (
              <EntryRow
                key={entry.id}
                entry={entry}
                isDeleting={deletingIds.has(entry.id)}
                onDelete={() => handleDelete(entry.id)}
              />
            ))}

            <button onClick={() => setModalOpen(true)} style={{ ...btnGold, marginTop: 10 }}>
              Add food
            </button>
          </>
        )}
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Add food">
        <AddFoodForm onSave={handleAdd} onCancel={() => setModalOpen(false)} />
      </Modal>
    </>
  )
}

// ── Summary row ───────────────────────────────────────────────────────────────

function SummaryRow({ label, total, target, unit, pct }: {
  label: string; total: number; target: number; unit: string; pct: number
}) {
  return (
    <div style={{ padding: '10px 0', borderTop: '1px solid var(--color-border)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
        <span style={{ fontSize: 'var(--text-base)', fontWeight: 700 }}>{label}</span>
        <span style={{ fontSize: 'var(--text-sm)', fontVariantNumeric: 'tabular-nums' }}>
          <span style={{ fontWeight: 700 }}>{total}</span>
          <span style={{ color: 'var(--color-text-muted)' }}> / {target} {unit}</span>
        </span>
      </div>
      <div style={progressTrackStyle}>
        <div style={{ height: '100%', width: `${pct}%`, backgroundColor: 'var(--color-accent)', borderRadius: 3, transition: 'width var(--transition-fast)' }} />
      </div>
    </div>
  )
}

// ── Entry row ─────────────────────────────────────────────────────────────────

function EntryRow({ entry, isDeleting, onDelete }: {
  entry: FoodEntry; isDeleting: boolean; onDelete: () => void
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--color-border)', opacity: isDeleting ? 0.5 : 1, transition: 'opacity var(--transition-fast)' }}>
      <span style={{ flex: 1, fontSize: 'var(--text-base)' }}>{entry.name}</span>
      <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)', marginRight: 4 }}>
        {entry.kcal} kcal, {entry.protein_g} g
      </span>
      <button onClick={onDelete} disabled={isDeleting} aria-label={`Remove ${entry.name}`} style={deleteBtnStyle}>×</button>
    </div>
  )
}

// ── Add food form (rendered inside Modal) ─────────────────────────────────────

function AddFoodForm({ onSave, onCancel }: { onSave: (name: string, kcal: number, protein_g: number) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [kcal, setKcal] = useState('')
  const [protein, setProtein] = useState('')
  const nameRef = useRef<HTMLInputElement>(null)

  useEffect(() => { nameRef.current?.focus() }, [])

  function handleSubmit() {
    const kcalNum = parseFloat(kcal)
    const proteinNum = parseFloat(protein)
    if (!name.trim() || isNaN(kcalNum) || isNaN(proteinNum)) return
    onSave(name.trim(), kcalNum, proteinNum)
  }

  const canSave = name.trim() !== '' && kcal !== '' && protein !== ''

  return (
    <>
      <input ref={nameRef} type="text" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSubmit()} placeholder="Food name" style={inputStyle} onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }} onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }} />
      <input type="number" value={kcal} onChange={(e) => setKcal(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSubmit()} placeholder="Calories (kcal)" min={0} style={inputStyle} onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }} onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }} />
      <input type="number" value={protein} onChange={(e) => setProtein(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSubmit()} placeholder="Protein (g)" min={0} style={inputStyle} onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }} onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button onClick={onCancel} style={btnGoldOutline}>Cancel</button>
        <button onClick={handleSubmit} disabled={!canSave} style={{ ...btnGold, opacity: canSave ? 1 : 0.5, cursor: canSave ? 'pointer' : 'not-allowed' }}>Save</button>
      </div>
    </>
  )
}

// ── Skeleton ──────────────────────────────────────────────────────────────────

function SkeletonSummaryRow() {
  return <div style={{ height: 52, borderTop: '1px solid var(--color-border)', animation: 'pulse 1.5s ease-in-out infinite' }} />
}

// ── Styles ────────────────────────────────────────────────────────────────────

const panelHeaderStyle: React.CSSProperties = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '10px 0 4px',
}
const panelTitleStyle = cardTitle
const progressTrackStyle: React.CSSProperties = {
  height: 6, borderRadius: 3, backgroundColor: 'var(--color-border)', overflow: 'hidden',
}
const deleteBtnStyle: React.CSSProperties = {
  border: 0, background: 'none', color: 'var(--color-text-muted)', fontSize: 20, cursor: 'pointer', padding: '0 4px', lineHeight: 1,
}
const inputStyle: React.CSSProperties = {
  width: '100%', padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-base)', backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', outline: 'none', boxSizing: 'border-box', fontFamily: 'var(--font-sans)', transition: 'border-color var(--transition-fast)',
}
const errorStyle: React.CSSProperties = {
  padding: '10px 0', borderTop: '1px solid var(--color-border)', color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: 0,
}
