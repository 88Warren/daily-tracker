import React, { useEffect, useMemo, useState } from 'react'
import { Card } from './Card'
import { Modal } from './Modal'
import {
  getMeals, getMeal, createMeal, updateMeal, deleteMeal, getIngredientSuggestions, logMeal,
} from '../api/meals'
import { BarcodeScan } from './BarcodeScan'
import type { ScanResult } from './BarcodeScan'
import { saveProduct } from '../api/barcode'
import { FoodSearch } from './FoodSearch'
import type { FoodSearchResult } from '../api/foodSearch'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'
import type { IngredientSuggestion, IngredientUnit, Meal, MealKind, MealSummary } from '../types'

const WORDS: Record<MealKind, { one: string; many: string; create: string; empty: string }> = {
  meal: {
    one: 'meal', many: 'Meals', create: 'Create meal',
    empty: 'No saved meals yet. Create one to log it in a tap instead of entering every ingredient.',
  },
  recipe: {
    one: 'recipe', many: 'Recipes', create: 'Create recipe',
    empty: 'No recipes yet. Save one with its ingredients and method to cook from it here.',
  },
}

const num1 = (n: number) => String(Math.round(n * 10) / 10)
const servingsLabel = (n: number) => `${num1(n)} ${n === 1 ? 'serving' : 'servings'}`

/** Amounts scale with the servings you are cooking for, so show whole numbers once they are large. */
const amountNum = (n: number) => (n >= 10 ? String(Math.round(n)) : num1(n))
const amountLabel = (n: number, unit: IngredientUnit) => (unit === 'each' ? `× ${amountNum(n)}` : `${amountNum(n)} ${unit}`)

const UNIT_OPTIONS: Array<{ value: IngredientUnit; label: string }> = [
  { value: 'g', label: 'g' },
  { value: 'ml', label: 'ml' },
  { value: 'each', label: 'items' },
]
/** Calories and protein are typed per 100 g or 100 ml, or per single item. */
const basisLabel = (unit: IngredientUnit) => (unit === 'each' ? 'each' : `/100${unit}`)

interface MealsPanelProps {
  kind: MealKind
  /** The day the food log is showing, and whether it is saved (locked). */
  date: string
  locked: boolean
  /** Called after a portion is added to the day. */
  onLogged: () => void
}

/** Saved meals or recipes: a list to log from, a page to cook from, and an editor. */
export function MealsPanel({ kind, date, locked, onLogged }: MealsPanelProps) {
  const words = WORDS[kind]
  const [meals, setMeals] = useState<MealSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [query, setQuery] = useState('')
  const [viewId, setViewId] = useState<number | null>(null)
  const [editing, setEditing] = useState<Meal | 'new' | null>(null)
  const [logTarget, setLogTarget] = useState<{ id: number; name: string; kcal: number; protein: number } | null>(null)

  function load() {
    return getMeals(kind)
      .then((m) => { setMeals(m); setError(false) })
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }

  useEffect(() => { setLoading(true); load() }, [kind]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = meals.filter((m) => m.name.toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <>
      <button onClick={() => setEditing('new')} style={btnGold}>{words.create}</button>

      {meals.length > 4 && (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search ${words.many.toLowerCase()}…`}
          style={inputStyle}
        />
      )}

      {loading ? (
        <div style={{ height: 120, backgroundColor: 'var(--color-surface)', borderRadius: 'var(--radius-xl)', border: '1px solid var(--color-border)', animation: 'pulse 1.5s ease-in-out infinite' }} />
      ) : error ? (
        <p style={mutedStyle}>Server not reachable — start the server and refresh.</p>
      ) : meals.length === 0 ? (
        <p style={mutedStyle}>{words.empty}</p>
      ) : shown.length === 0 ? (
        <p style={mutedStyle}>Nothing matches “{query}”.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {shown.map((m) => (
            <Card key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px 10px 16px' }}>
              <button onClick={() => setViewId(m.id)} style={rowBtnStyle}>
                <span style={{ ...cardTitle, display: 'block', overflowWrap: 'anywhere' }}>{m.name}</span>
                <span style={{ display: 'block', ...mutedStyle, marginTop: 2 }}>
                  {m.kcal_per_serving} kcal · {num1(m.protein_per_serving)} g protein · {servingsLabel(m.servings)}
                </span>
              </button>
              <button
                onClick={() => setLogTarget({ id: m.id, name: m.name, kcal: m.kcal_per_serving, protein: m.protein_per_serving })}
                disabled={locked}
                aria-label={`Add ${m.name} to today`}
                title={locked ? 'Today is saved. Reopen it to add food.' : 'Add to today'}
                style={{ ...plusBtnStyle, opacity: locked ? 0.4 : 1, cursor: locked ? 'not-allowed' : 'pointer' }}
              >
                +
              </button>
            </Card>
          ))}
        </div>
      )}

      {/* Ingredients, method and cooking amounts */}
      <Modal open={viewId !== null} onClose={() => setViewId(null)} title="">
        {viewId !== null && (
          <MealDetail
            key={viewId}
            id={viewId}
            locked={locked}
            noun={words.one}
            onClose={() => setViewId(null)}
            onEdit={(m) => { setViewId(null); setEditing(m) }}
            onLog={(m) => setLogTarget({ id: m.id, name: m.name, kcal: m.kcal_per_serving, protein: m.protein_per_serving })}
            onDeleted={() => { setViewId(null); load() }}
          />
        )}
      </Modal>

      {/* Create or edit */}
      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' || editing === null ? words.create : `Edit ${words.one}`}
      >
        {editing !== null && (
          <MealEditor
            kind={kind}
            initial={editing === 'new' ? null : editing}
            onCancel={() => setEditing(null)}
            onSaved={() => { setEditing(null); load() }}
          />
        )}
      </Modal>

      {/* Add portions to today (last, so it sits above the detail view) */}
      <Modal open={logTarget !== null} onClose={() => setLogTarget(null)} title={logTarget ? `Add ${logTarget.name}` : ''}>
        {logTarget && (
          <LogForm
            target={logTarget}
            onCancel={() => setLogTarget(null)}
            onSave={async (portions) => {
              await logMeal(logTarget.id, date, portions)
              setLogTarget(null)
              setViewId(null)
              onLogged()
            }}
          />
        )}
      </Modal>
    </>
  )
}

// ── Log portions ──────────────────────────────────────────────────────────────

function LogForm({ target, onCancel, onSave }: {
  target: { name: string; kcal: number; protein: number }
  onCancel: () => void
  onSave: (portions: number) => Promise<void>
}) {
  const [portions, setPortions] = useState('1')
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const n = parseFloat(portions)
  const valid = Number.isFinite(n) && n > 0 && n <= 50

  async function submit() {
    if (!valid || saving) return
    setSaving(true)
    setFailed(false)
    try {
      await onSave(n)
    } catch {
      setFailed(true)
      setSaving(false)
    }
  }

  return (
    <>
      <label style={labelStyle}>
        Portions eaten
        <input
          type="number"
          inputMode="decimal"
          step="0.25"
          min={0}
          value={portions}
          onChange={(e) => setPortions(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
          style={inputStyle}
          autoFocus
        />
      </label>
      {valid && (
        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-accent-dark)' }}>
          {Math.round(target.kcal * n)} kcal · {num1(target.protein * n)} g protein
        </p>
      )}
      <p style={{ ...mutedStyle, margin: 0 }}>
        This adds one line to today. Changing the recipe later will not change it.
      </p>
      {failed && <p style={{ ...mutedStyle, margin: 0, color: 'var(--color-danger)' }}>Could not add it. Check the server and try again.</p>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button onClick={onCancel} disabled={saving} style={btnGoldOutline}>Cancel</button>
        <button onClick={submit} disabled={!valid || saving} style={{ ...btnGold, opacity: valid && !saving ? 1 : 0.5 }}>
          {saving ? 'Adding…' : 'Add to today'}
        </button>
      </div>
    </>
  )
}

// ── Detail: check the ingredients, cook from it ───────────────────────────────

function MealDetail({ id, locked, noun, onClose, onEdit, onLog, onDeleted }: {
  id: number
  locked: boolean
  noun: string
  onClose: () => void
  onEdit: (m: Meal) => void
  onLog: (m: Meal) => void
  onDeleted: () => void
}) {
  const [meal, setMeal] = useState<Meal | null>(null)
  const [error, setError] = useState(false)
  const [cookFor, setCookFor] = useState('')

  useEffect(() => {
    getMeal(id)
      .then((m) => { setMeal(m); setCookFor(num1(m.servings)) })
      .catch(() => setError(true))
  }, [id])

  if (error) return <p style={mutedStyle}>Could not load this {noun}.</p>
  if (!meal) return <div style={{ height: 160, animation: 'pulse 1.5s ease-in-out infinite' }} />

  const cook = parseFloat(cookFor)
  const factor = Number.isFinite(cook) && cook > 0 ? cook / meal.servings : 1

  async function handleDelete() {
    if (!meal || !window.confirm(`Delete "${meal.name}"? Days you have already logged it on keep their numbers.`)) return
    try {
      await deleteMeal(meal.id)
      onDeleted()
    } catch {
      setError(true)
    }
  }

  return (
    <>
      <h2 style={{ ...cardTitle, fontSize: 'var(--text-xl)', overflowWrap: 'anywhere' }}>{meal.name}</h2>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <Stat value={`${meal.kcal_per_serving}`} label="kcal per serving" />
        <Stat value={`${num1(meal.protein_per_serving)} g`} label="protein per serving" />
      </div>
      <p style={{ ...mutedStyle, margin: 0 }}>
        Whole {noun}: {meal.kcal_total} kcal, {num1(meal.protein_total)} g protein, makes {servingsLabel(meal.servings)}.
      </p>

      <label style={labelStyle}>
        Cooking for (servings)
        <input
          type="number"
          inputMode="decimal"
          step="0.5"
          min={0}
          value={cookFor}
          onChange={(e) => setCookFor(e.target.value)}
          style={inputStyle}
        />
      </label>

      <div>
        <span style={{ ...labelStyle, display: 'block', marginBottom: 4 }}>Ingredients</span>
        {meal.ingredients.length === 0 && <p style={mutedStyle}>No ingredients saved.</p>}
        {meal.ingredients.map((i, idx) => (
          <div key={i.id ?? idx} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderTop: '1px solid var(--color-border)', fontSize: 'var(--text-sm)' }}>
            <span style={{ overflowWrap: 'anywhere' }}>{i.name}</span>
            <span style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{amountLabel(i.amount * factor, i.unit)}</span>
          </div>
        ))}
      </div>

      {meal.method && (
        <div>
          <span style={{ ...labelStyle, display: 'block', marginBottom: 4 }}>Method</span>
          <p style={{ margin: 0, fontSize: 'var(--text-sm)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{meal.method}</p>
        </div>
      )}

      {meal.source_url && (
        <a href={meal.source_url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-accent-dark)', overflowWrap: 'anywhere' }}>
          Open the original recipe
        </a>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 4 }}>
        <button onClick={() => onEdit(meal)} style={btnGoldOutline}>Edit</button>
        <button
          onClick={() => onLog(meal)}
          disabled={locked}
          style={{ ...btnGold, opacity: locked ? 0.5 : 1, cursor: locked ? 'not-allowed' : 'pointer' }}
        >
          Add to today
        </button>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <button onClick={handleDelete} style={linkBtnStyle}>Delete {noun}</button>
        <button onClick={onClose} style={linkBtnStyle}>Close</button>
      </div>
    </>
  )
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div style={{ backgroundColor: 'var(--color-bg)', borderRadius: 'var(--radius-md)', padding: '10px 4px', textAlign: 'center' }}>
      <div style={{ fontSize: 'var(--text-xl)', fontWeight: 700, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>{label}</div>
    </div>
  )
}

// ── Editor ────────────────────────────────────────────────────────────────────

interface IngredientDraft {
  key: number
  name: string
  amount: string
  unit: IngredientUnit
  kcal: string
  protein: string
  /** Set when the product was scanned, so its values are remembered for the next scan. */
  barcode: string | null
}

let draftKey = 0
const blankIngredient = (): IngredientDraft => ({ key: ++draftKey, name: '', amount: '', unit: 'g', kcal: '', protein: '', barcode: null })

function MealEditor({ kind, initial, onCancel, onSaved }: {
  kind: MealKind
  initial: Meal | null
  onCancel: () => void
  onSaved: () => void
}) {
  const words = WORDS[kind]
  const [name, setName] = useState(initial?.name ?? '')
  const [servings, setServings] = useState(initial ? num1(initial.servings) : '')
  const [rows, setRows] = useState<IngredientDraft[]>(() =>
    initial && initial.ingredients.length > 0
      ? initial.ingredients.map((i) => ({
          key: ++draftKey,
          name: i.name,
          amount: String(i.amount),
          unit: i.unit,
          kcal: String(i.kcal),
          protein: String(i.protein),
          barcode: null,
        }))
      : [blankIngredient()],
  )
  const [method, setMethod] = useState(initial?.method ?? '')
  const [url, setUrl] = useState(initial?.source_url ?? '')
  const [suggestions, setSuggestions] = useState<IngredientSuggestion[]>([])
  const [focusKey, setFocusKey] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [scanKey, setScanKey] = useState<number | null>(null)
  const [searchKey, setSearchKey] = useState<number | null>(null)

  useEffect(() => {
    getIngredientSuggestions().then(setSuggestions).catch(() => { /* typing values by hand still works */ })
  }, [])

  function update(key: number, patch: Partial<IngredientDraft>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }

  function pick(key: number, s: IngredientSuggestion) {
    update(key, { name: s.name, unit: s.unit, kcal: String(s.kcal), protein: String(s.protein) })
    setFocusKey(null)
  }

  // A scanned product fills the name and the per-100 g values; the amount used is typed in after
  function handleScan(key: number, r: ScanResult) {
    const p = r.product
    update(key, {
      barcode: r.barcode,
      unit: 'g',
      ...(p?.name ? { name: p.name } : {}),
      ...(p && p.kcal_per_100g !== null ? { kcal: String(p.kcal_per_100g) } : {}),
      ...(p && p.protein_per_100g !== null ? { protein: String(p.protein_per_100g) } : {}),
    })
  }

  // A searched food fills the row like a scan: name and per-100 g values. The amount used is typed in after.
  function handleSearchPick(key: number, r: FoodSearchResult) {
    update(key, { barcode: r.barcode, unit: 'g', name: r.name, kcal: String(r.kcal_per_100g), protein: String(r.protein_per_100g) })
  }
  const servingsNum = parseFloat(servings)
  const totals = useMemo(() => {
    let kcal = 0
    let protein = 0
    for (const r of rows) {
      const amount = parseFloat(r.amount)
      if (!(amount > 0)) continue
      const per = r.unit === 'each' ? 1 : 100
      kcal += (amount / per) * (parseFloat(r.kcal) || 0)
      protein += (amount / per) * (parseFloat(r.protein) || 0)
    }
    return { kcal, protein }
  }, [rows])

  const filled = rows.filter((r) => r.name.trim() || r.amount)
  const rowsOk = filled.length > 0 && filled.every((r) => r.name.trim() && parseFloat(r.amount) > 0)
  const canSave = name.trim() !== '' && servingsNum > 0 && rowsOk

  async function submit() {
    if (!canSave || saving) return
    setSaving(true)
    setError('')
    const payload = {
      kind,
      name: name.trim(),
      servings: servingsNum,
      method,
      source_url: url.trim(),
      ingredients: filled.map((r) => ({
        name: r.name.trim(),
        amount: parseFloat(r.amount),
        unit: r.unit,
        kcal: parseFloat(r.kcal) || 0,
        protein: parseFloat(r.protein) || 0,
      })),
    }
    try {
      if (initial) await updateMeal(initial.id, payload)
      else await createMeal(payload)
      // Remember scanned products (with any values you changed) so the next scan finds them
      await Promise.all(
        filled
          .filter((r) => r.barcode && r.unit !== 'each')
          .map((r) =>
            saveProduct({
              barcode: r.barcode as string,
              name: r.name.trim(),
              kcal_per_100g: parseFloat(r.kcal) || 0,
              protein_per_100g: parseFloat(r.protein) || 0,
            }).catch(() => { /* the meal is saved; the barcode just is not remembered */ }),
          ),
      )
      onSaved()
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string } } }).response?.data?.error
      setError(msg ? `Could not save: ${msg}.` : 'Could not save. Check the server and try again.')
      setSaving(false)
    }
  }

  return (
    <>
      <label style={labelStyle}>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} style={inputStyle} placeholder={kind === 'meal' ? 'e.g. Mac and cheese' : 'e.g. Satay tofu rice bowl'} autoFocus={!initial} />
      </label>
      <label style={labelStyle}>
        Servings it makes
        <input type="number" inputMode="decimal" step="0.5" min={0} value={servings} onChange={(e) => setServings(e.target.value)} style={inputStyle} placeholder="e.g. 4" />
      </label>

      <div>
        <span style={{ ...labelStyle, display: 'block', marginBottom: 2 }}>Ingredients</span>
        <p style={{ ...mutedStyle, margin: '0 0 8px' }}>
          Enter the amount used (g, ml or items such as 1 egg) and the calories and protein per 100 g or 100 ml from the packet, or per item. Scan the barcode or search for the food to fill them in, and ingredients you have used before fill themselves in.
        </p>
        {rows.map((r) => {
          const q = r.name.trim().toLowerCase()
          const matches = focusKey === r.key && q
            ? suggestions.filter((s) => s.name.toLowerCase().includes(q) && s.name.toLowerCase() !== q).slice(0, 5)
            : []
          return (
            <div key={r.key} style={{ borderTop: '1px solid var(--color-border)', padding: '10px 0' }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  value={r.name}
                  onChange={(e) => update(r.key, { name: e.target.value })}
                  onFocus={() => setFocusKey(r.key)}
                  onBlur={() => setTimeout(() => setFocusKey((k) => (k === r.key ? null : k)), 150)}
                  maxLength={80}
                  placeholder="Ingredient, e.g. Plain flour"
                  autoComplete="off"
                  aria-label="Ingredient name"
                  style={inputStyle}
                />
                <button onClick={() => setScanKey(r.key)} style={scanBtnStyle} aria-label="Scan barcode">Scan</button>
                <button onClick={() => setSearchKey(r.key)} style={scanBtnStyle} aria-label="Search foods">Search</button>
                {rows.length > 1 && (
                  <button onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} style={removeBtnStyle} aria-label="Remove ingredient">×</button>
                )}
              </div>
              {matches.length > 0 && (
                <div role="listbox" style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', overflow: 'hidden', marginTop: 4 }}>
                  {matches.map((s, i) => (
                    <button
                      key={s.name}
                      type="button"
                      role="option"
                      aria-selected={false}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pick(r.key, s)}
                      style={{ ...suggestionStyle, borderTop: i === 0 ? 'none' : '1px solid var(--color-border)' }}
                    >
                      <span style={{ fontWeight: 600 }}>{s.name}</span>
                      <span style={mutedStyle}>{num1(s.kcal)} kcal · {num1(s.protein)} g {s.unit === 'each' ? 'each' : `/ 100 ${s.unit}`}</span>
                    </button>
                  ))}
                </div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.9fr', gap: 6, marginTop: 6 }}>
                <input type="number" inputMode="decimal" min={0} value={r.amount} onChange={(e) => update(r.key, { amount: e.target.value })} placeholder="amount used" aria-label="Amount used" style={inputStyle} />
                <select value={r.unit} onChange={(e) => update(r.key, { unit: e.target.value as IngredientUnit })} aria-label="Unit" style={inputStyle}>
                  {UNIT_OPTIONS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                </select>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 6 }}>
                <input type="number" inputMode="decimal" min={0} value={r.kcal} onChange={(e) => update(r.key, { kcal: e.target.value })} placeholder={`kcal ${basisLabel(r.unit)}`} aria-label={`Calories ${basisLabel(r.unit)}`} style={inputStyle} />
                <input type="number" inputMode="decimal" min={0} value={r.protein} onChange={(e) => update(r.key, { protein: e.target.value })} placeholder={`protein g ${basisLabel(r.unit)}`} aria-label={`Protein ${basisLabel(r.unit)}`} style={inputStyle} />
              </div>
            </div>
          )
        })}
        <button onClick={() => setRows((rs) => [...rs, blankIngredient()])} style={{ ...linkBtnStyle, marginTop: 4 }}>+ Add ingredient</button>
      </div>

      <div style={{ backgroundColor: 'var(--color-bg)', borderRadius: 'var(--radius-md)', padding: '10px 12px', fontSize: 'var(--text-sm)' }}>
        <div style={{ fontWeight: 600 }}>
          {servingsNum > 0 ? `${Math.round(totals.kcal / servingsNum)} kcal · ${num1(totals.protein / servingsNum)} g protein per serving` : 'Enter the servings to see each serving'}
        </div>
        <div style={{ color: 'var(--color-text-muted)', marginTop: 2 }}>
          Whole {words.one}: {Math.round(totals.kcal)} kcal · {num1(totals.protein)} g protein
        </div>
      </div>

      <label style={labelStyle}>
        Method (optional)
        <textarea value={method} onChange={(e) => setMethod(e.target.value)} rows={5} maxLength={10000} placeholder="Steps to cook it" style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }} />
      </label>
      <label style={labelStyle}>
        Link to the original recipe (optional)
        <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" style={inputStyle} />
      </label>

      {initial && (
        <p style={{ ...mutedStyle, margin: 0 }}>Days you have already logged this on keep their numbers.</p>
      )}
      {error && <p style={{ ...mutedStyle, margin: 0, color: 'var(--color-danger)' }}>{error}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button onClick={onCancel} disabled={saving} style={btnGoldOutline}>Cancel</button>
        <button onClick={submit} disabled={!canSave || saving} style={{ ...btnGold, opacity: canSave && !saving ? 1 : 0.5, cursor: canSave && !saving ? 'pointer' : 'not-allowed' }}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>

      <BarcodeScan
        open={scanKey !== null}
        onClose={() => setScanKey(null)}
        onResult={(r) => { if (scanKey !== null) handleScan(scanKey, r) }}
      />
      <FoodSearch
        open={searchKey !== null}
        initialQuery={rows.find((x) => x.key === searchKey)?.name ?? ''}
        onClose={() => setSearchKey(null)}
        onPick={(r) => { if (searchKey !== null) handleSearchPick(searchKey, r) }}
      />
    </>
  )
}

// ── Styles ────────────────────────────────────────────────────────────────────

const mutedStyle: React.CSSProperties = { color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)' }

const labelStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 4, fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)',
}

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-base)', backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', outline: 'none',
  boxSizing: 'border-box', fontFamily: 'var(--font-sans)', minWidth: 0,
}

const rowBtnStyle: React.CSSProperties = {
  flex: 1, minWidth: 0, textAlign: 'left', background: 'none', border: 0, padding: '4px 0', cursor: 'pointer',
  color: 'var(--color-text-primary)', fontFamily: 'var(--font-sans)',
}

const plusBtnStyle: React.CSSProperties = {
  width: 40, height: 40, borderRadius: '50%', border: '1.5px solid var(--color-accent)', background: 'var(--color-accent-light)',
  color: 'var(--color-accent-dark)', fontSize: 22, lineHeight: 1, fontFamily: 'var(--font-sans)', flexShrink: 0,
}

const linkBtnStyle: React.CSSProperties = {
  background: 'none', border: 'none', color: 'var(--color-accent-dark)', fontSize: 'var(--text-sm)', fontWeight: 500,
  cursor: 'pointer', padding: 0, fontFamily: 'var(--font-sans)',
}

const scanBtnStyle: React.CSSProperties = {
  border: '1px solid var(--color-accent)', borderRadius: 'var(--radius-full)', background: 'none', color: 'var(--color-accent-dark)',
  padding: '6px 12px', fontSize: 'var(--text-xs)', fontWeight: 600, cursor: 'pointer', fontFamily: 'var(--font-sans)', flexShrink: 0,
}

const removeBtnStyle: React.CSSProperties = {
  border: 0, background: 'none', color: 'var(--color-text-muted)', fontSize: 22, cursor: 'pointer', padding: '0 6px', lineHeight: 1,
}

const suggestionStyle: React.CSSProperties = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, width: '100%', padding: '9px 12px',
  border: 0, background: 'var(--color-bg)', color: 'var(--color-text-primary)', fontSize: 'var(--text-sm)',
  fontFamily: 'var(--font-sans)', textAlign: 'left', cursor: 'pointer',
}
