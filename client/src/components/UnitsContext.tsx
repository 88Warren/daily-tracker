import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { getSettings, updateSettings } from '../api/settings'
import { isDistanceUnit, isWeightUnit } from '../utils/units'
import type { DistanceUnit, WeightUnit } from '../utils/units'
import type { AppSettings } from '../types'

export interface Units {
  distance: DistanceUnit
  weight: WeightUnit
}
interface UnitsValue extends Units {
  ready: boolean
  setUnits: (patch: Partial<Units>) => Promise<void>
}

/** Not set means miles and kg, which is how the original account has always shown things. New accounts start on km. */
const DEFAULTS: Units = { distance: 'mi', weight: 'kg' }
const UnitsContext = createContext<UnitsValue | null>(null)

export function UnitsProvider({ children }: { children: ReactNode }) {
  const [units, setState] = useState<Units>(DEFAULTS)
  const [ready, setReady] = useState(false)

  const apply = (settings: AppSettings) => setState({
    distance: isDistanceUnit(settings.distance_unit) ? settings.distance_unit : DEFAULTS.distance,
    weight: isWeightUnit(settings.weight_unit) ? settings.weight_unit : DEFAULTS.weight,
  })

  useEffect(() => {
    getSettings().then(({ settings }) => apply(settings)).catch(() => {}).finally(() => setReady(true))
  }, [])

  const setUnits = useCallback(async (patch: Partial<Units>) => {
    setState((prev) => ({ ...prev, ...patch }))
    const { settings } = await updateSettings({
      ...(patch.distance ? { distance_unit: patch.distance } : {}),
      ...(patch.weight ? { weight_unit: patch.weight } : {}),
    })
    apply(settings)
  }, [])

  const value = useMemo(() => ({ ...units, ready, setUnits }), [units, ready, setUnits])
  return <UnitsContext.Provider value={value}>{children}</UnitsContext.Provider>
}

/** The chosen distance and weight units. Outside the provider (tests, sign-in pages) it falls back to the defaults. */
export function useUnits(): UnitsValue {
  return useContext(UnitsContext) ?? { ...DEFAULTS, ready: true, setUnits: async () => {} }
}
