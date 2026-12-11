import api from './client'

export type LayoutPage = 'today' | 'week' | 'month' | 'year'

export interface LayoutData {
  orders: Record<LayoutPage, string[]>
  hidden: string[]
}

export async function getLayout(): Promise<LayoutData> {
  const res = await api.get<LayoutData>('/layout')
  return res.data
}

export async function saveOrder(page: LayoutPage, order: string[]): Promise<LayoutData> {
  const res = await api.put<LayoutData>('/layout', { page, order })
  return res.data
}

export async function saveHidden(hidden: string[]): Promise<LayoutData> {
  const res = await api.put<LayoutData>('/layout', { hidden })
  return res.data
}
