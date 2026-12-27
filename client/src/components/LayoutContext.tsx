import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { getLayout, saveOrder, saveHidden } from '../api/layout'
import type { LayoutPage } from '../api/layout'

interface LayoutValue {
  /** False until the saved layout has loaded, so hidden cards never flash on screen. */
  ready: boolean
  orders: Record<LayoutPage, string[]>
  hidden: Set<string>
  setOrder: (page: LayoutPage, order: string[]) => Promise<void>
  setHidden: (ids: string[]) => Promise<void>
  /** Fetch the saved layout again, after the server changed it (a built-in tracker was added or removed). */
  reload: () => Promise<void>
}

const EMPTY_ORDERS: Record<LayoutPage, string[]> = { today: [], week: [], month: [], year: [] }

const LayoutContext = createContext<LayoutValue | null>(null)

export function LayoutProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [orders, setOrders] = useState<Record<LayoutPage, string[]>>(EMPTY_ORDERS)
  const [hiddenList, setHiddenList] = useState<string[]>([])

  const load = useCallback(
    () =>
      getLayout()
        .then((data) => {
          setOrders({ ...EMPTY_ORDERS, ...data.orders })
          setHiddenList(data.hidden)
        })
        .catch(() => {}),
    [],
  )

  useEffect(() => { load().finally(() => setReady(true)) }, [load])

  const setOrder = useCallback(
    async (page: LayoutPage, order: string[]) => {
      setOrders((prev) => ({ ...prev, [page]: order })) // show the move straight away
      try {
        await saveOrder(page, order)
      } catch {
        await load() // the save failed, so go back to what the server has
      }
    },
    [load],
  )

  const setHidden = useCallback(async (ids: string[]) => {
    await saveHidden(ids)
    setHiddenList(ids)
  }, [])

  const hidden = useMemo(() => new Set(hiddenList), [hiddenList])

  const value = useMemo(
    () => ({ ready, orders, hidden, setOrder, setHidden, reload: load }),
    [ready, orders, hidden, setOrder, setHidden, load],
  )

  return <LayoutContext.Provider value={value}>{children}</LayoutContext.Provider>
}

export function useLayout(): LayoutValue {
  const ctx = useContext(LayoutContext)
  if (!ctx) throw new Error('useLayout must be used inside <LayoutProvider>')
  return ctx
}
