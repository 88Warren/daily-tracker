import api from './client'
import type { AppSettings, AppSettingsResponse } from '../types'

export async function getSettings(): Promise<AppSettingsResponse> {
  const res = await api.get<AppSettingsResponse>('/settings')
  return res.data
}

export async function updateSettings(payload: { [K in keyof AppSettings]?: AppSettings[K] | null }): Promise<AppSettingsResponse> {
  const res = await api.put<AppSettingsResponse>('/settings', payload)
  return res.data
}
