import api from './client'
import type { Programme, ProgrammeDay } from '../types'

export async function getProgrammes(): Promise<Programme[]> {
  const res = await api.get<{ programmes: Programme[] }>('/programmes')
  return res.data.programmes
}

export async function createProgramme(name: string, days: ProgrammeDay[]): Promise<Programme> {
  const res = await api.post<Programme>('/programmes', { name, days })
  return res.data
}

export async function updateProgramme(
  id: number,
  patch: { name?: string; days?: ProgrammeDay[] },
): Promise<Programme> {
  const res = await api.put<Programme>(`/programmes/${id}`, patch)
  return res.data
}

export async function activateProgramme(id: number): Promise<void> {
  await api.post(`/programmes/${id}/activate`)
}

export async function deleteProgramme(id: number): Promise<void> {
  await api.delete(`/programmes/${id}`)
}
