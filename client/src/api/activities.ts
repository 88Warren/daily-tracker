import api from './client'
import type { ActivityEntry, ActivitiesResponse, ActivitiesRangeResponse } from '../types'

export async function getActivities(date: string): Promise<ActivitiesResponse> {
  const res = await api.get<ActivitiesResponse>('/activities', { params: { date } })
  return res.data
}

export async function getActivitiesRange(start: string, end: string): Promise<ActivitiesRangeResponse> {
  const res = await api.get<ActivitiesRangeResponse>('/activities/range', { params: { start, end } })
  return res.data
}

export async function addActivity(payload: {
  date?: string
  type: string
  km: number
  minutes: number
}): Promise<ActivityEntry> {
  const res = await api.post<ActivityEntry>('/activities', payload)
  return res.data
}

export async function deleteActivity(id: number): Promise<void> {
  await api.delete(`/activities/${id}`)
}
