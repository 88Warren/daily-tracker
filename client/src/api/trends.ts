import api from './client'
import type { TrendsResponse } from '../types'

export async function getTrends(start: string, end: string): Promise<TrendsResponse> {
  const res = await api.get<TrendsResponse>('/trends', { params: { start, end } })
  return res.data
}
