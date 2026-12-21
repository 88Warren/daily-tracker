import { useCallback, useEffect, useState } from 'react'
import { Card } from './Card'
import { ProgressRing, RING_SIZE, RING_STROKE } from './ProgressRing'
import type { CardItem } from './CardGrid'
import { getFood } from '../api/food'
import { getDrinks } from '../api/drinks'
import { getSettings } from '../api/settings'
import { cardTitle } from '../styles/buttons'

export function useFoodTotals(date: string) {
  const [kcal, setKcal] = useState(0)
  const [protein, setProtein] = useState(0)
  const [kcalTarget, setKcalTarget] = useState(2200)
  const [proteinTarget, setProteinTarget] = useState(140)
  const [drinkKcal, setDrinkKcal] = useState(0)
  const [loading, setLoading] = useState(true)

  // The day's calories are the food plus the drinks. Run again after drinks change.
  const reload = useCallback(() => {
    return Promise.all([getFood(date), getSettings(), getDrinks(date)])
      .then(([food, settings, drinks]) => {
        setKcal(food.entries.reduce((s, e) => s + e.kcal, 0))
        setProtein(food.entries.reduce((s, e) => s + e.protein_g, 0))
        setDrinkKcal(drinks.kcal_total)
        setKcalTarget(settings.settings.kcal_target)
        setProteinTarget(settings.settings.protein_target)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [date])

  useEffect(() => {
    setLoading(true)
    reload()
  }, [reload])

  return { kcal: kcal + drinkKcal, drinkKcal, protein, kcalTarget, proteinTarget, loading, reload }
}

export type FoodTotalsState = ReturnType<typeof useFoodTotals>

export function foodItems(f: FoodTotalsState): CardItem[] {
  return [
    {
      id: 'day:calories',
      node: <MacroCard label="Calories" value={Math.round(f.kcal)} target={f.kcalTarget} loading={f.loading} note={f.drinkKcal > 0 ? `incl. ${f.drinkKcal} from drinks` : undefined} />,
    },
    {
      id: 'day:protein',
      node: <MacroCard label="Protein" value={Math.round(f.protein)} target={f.proteinTarget} unit="g" loading={f.loading} />,
    },
  ]
}

function MacroCard({ label, value, target, unit, loading, note }: {
  label: string
  value: number
  target: number
  unit?: string
  loading: boolean
  /** A short line under the ring. */
  note?: string
}) {
  if (loading) {
    return (
      <div style={{ backgroundColor: 'var(--color-surface)', borderRadius: 'var(--radius-xl)', border: '1px solid var(--color-border)', animation: 'pulse 1.5s ease-in-out infinite', minHeight: 100 }} />
    )
  }

  return (
    <Card style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '10px 0 12px', display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span style={cardTitle}>{label}</span>
        {unit && <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>({unit})</span>}
      </div>

      {/* Same ring as Water and Press-ups, centred in the space under the title */}
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', paddingBottom: 6 }}>
        <ProgressRing value={value} max={target} size={RING_SIZE} strokeWidth={RING_STROKE} />
      </div>
      {note && (
        <div style={{ textAlign: 'center', fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', paddingBottom: 2 }}>{note}</div>
      )}
    </Card>
  )
}
