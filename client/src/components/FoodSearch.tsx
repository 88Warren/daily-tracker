import React, { useEffect, useRef, useState } from 'react'
import { Modal } from './Modal'
import { searchFoods } from '../api/foodSearch'
import type { FoodSearchResult, FoodSearchResponse } from '../api/foodSearch'
import { btnGold } from '../styles/buttons'

const num1 = (n: number) => String(Math.round(n * 10) / 10)

/**
 * Find a food by name when there is no barcode to scan: your saved products first, then Open Food Facts.
 * It searches when you press Search (not on every letter), because Open Food Facts allows only a few searches a minute.
 */
export function FoodSearch({ open, initialQuery = '', onClose, onPick }: {
  open: boolean
  initialQuery?: string
  onClose: () => void
  onPick: (r: FoodSearchResult) => void
}) {
  return (
    <Modal open={open} onClose={onClose} title="Search foods">
      {open && <SearchBody initialQuery={initialQuery} onPick={(r) => { onPick(r); onClose() }} />}
    </Modal>
  )
}

function SearchBody({ initialQuery, onPick }: { initialQuery: string; onPick: (r: FoodSearchResult) => void }) {
  const [q, setQ] = useState(initialQuery)
  const [busy, setBusy] = useState(false)
  const [data, setData] = useState<FoodSearchResponse | null>(null)
  const [failed, setFailed] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  const latest = useRef(0)
  const canSearch = q.trim().length >= 2 && !busy

  useEffect(() => {
    ref.current?.focus()
    if (initialQuery.trim().length >= 2) run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function run() {
    const query = q.trim()
    if (query.length < 2) return
    const id = ++latest.current
    setBusy(true); setFailed(false)
    try {
      const r = await searchFoods(query)
      if (id === latest.current) setData(r)
    } catch {
      if (id === latest.current) { setFailed(true); setData(null) }
    } finally {
      if (id === latest.current) setBusy(false)
    }
  }

  const note = failed
    ? 'Search did not work. Check the server, or scan the barcode or type the food in yourself.'
    : data?.online === 'busy'
      ? 'Too many searches in the last minute. Try again in a moment. Only your saved foods are shown.'
      : data?.online === 'unavailable'
        ? 'Open Food Facts did not answer. Only your saved foods are shown.'
        : null

  return (
    <>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          ref={ref} type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') run() }}
          placeholder="e.g. Warburtons toastie, banana" aria-label="Food to search for" autoComplete="off" enterKeyHint="search"
          style={inputStyle}
        />
        <button onClick={run} disabled={!canSearch} style={{ ...btnGold, width: 'auto', padding: '10px 16px', opacity: canSearch ? 1 : 0.5 }}>
          {busy ? '…' : 'Search'}
        </button>
      </div>
      {note && <p style={{ ...muted, margin: 0, color: failed ? 'var(--color-danger)' : 'var(--color-text-muted)' }}>{note}</p>}
      {busy && !data && <div style={{ height: 120, animation: 'pulse 1.5s ease-in-out infinite' }} />}
      {data && data.results.length === 0 && !note && (
        <p style={{ ...muted, margin: 0 }}>Nothing found for “{data.query}”. Try fewer or different words, or type the food in yourself.</p>
      )}
      {data && data.results.length > 0 && (
        <div role="listbox" aria-label="Results" style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', overflow: 'hidden', maxHeight: '50vh', overflowY: 'auto', opacity: busy ? 0.6 : 1 }}>
          {data.results.map((r, i) => (
            <button
              key={`${r.barcode ?? r.name}-${i}`} type="button" role="option" aria-selected={false} onClick={() => onPick(r)}
              style={{ ...rowStyle, borderTop: i === 0 ? 'none' : '1px solid var(--color-border)' }}
            >
              <span style={{ fontWeight: 600 }}>
                {r.name}
                {r.source === 'saved' && <span style={savedTag}>Saved</span>}
              </span>
              {r.brand && <span style={muted}>{r.brand}</span>}
              <span style={muted}>
                {num1(r.kcal_per_100g)} kcal · {num1(r.protein_per_100g)} g protein
                {r.fat_per_100g != null ? ` · ${num1(r.fat_per_100g)} g fat` : ''}
                {r.carbs_per_100g != null ? ` · ${num1(r.carbs_per_100g)} g carbs` : ''} per 100 g
                {r.serving_g ? ` · serving ${num1(r.serving_g)} g` : ''}
              </span>
            </button>
          ))}
        </div>
      )}
      {data && data.results.length > 0 && (
        <p style={{ ...muted, margin: 0, fontSize: 'var(--text-xs)' }}>
          Values from <a href="https://world.openfoodfacts.org" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--color-accent-dark)' }}>Open Food Facts</a> are added by its users. Check them against the packet if you can.
        </p>
      )}
    </>
  )
}

const muted: React.CSSProperties = { color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)' }
const inputStyle: React.CSSProperties = {
  flex: 1, minWidth: 0, padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-base)',
  backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', outline: 'none', boxSizing: 'border-box', fontFamily: 'var(--font-sans)',
}
const rowStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2, width: '100%', padding: '10px 12px', border: 0,
  background: 'var(--color-bg)', color: 'var(--color-text-primary)', fontSize: 'var(--text-base)', fontFamily: 'var(--font-sans)', textAlign: 'left', cursor: 'pointer',
}
const savedTag: React.CSSProperties = {
  marginLeft: 8, fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-accent-dark)', border: '1px solid var(--color-accent)',
  borderRadius: 'var(--radius-full)', padding: '0 6px',
}
