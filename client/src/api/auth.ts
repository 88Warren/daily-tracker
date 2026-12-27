import { startAuthentication, startRegistration, browserSupportsWebAuthn } from '@simplewebauthn/browser'
import api from './client'

export interface AuthUser {
  id: number
  email: string
  name: string
  isOwner: boolean
  passkeys: number
}

export interface AuthState {
  /** False when the server has sign-in switched off (local development). */
  authRequired: boolean
  user: AuthUser | null
}

export const passkeysSupported = () => browserSupportsWebAuthn()

/** Resolves with the signed-in user, or user: null when signed out. */
export async function getMe(): Promise<AuthState> {
  try {
    const { data } = await api.get<AuthState>('/auth/me')
    return data
  } catch (e) {
    if ((e as { response?: { status?: number } }).response?.status === 401) return { authRequired: true, user: null }
    throw e
  }
}

export const logout = () => api.post('/auth/logout')

// ── Fingerprint / face / device PIN ──────────────────────────────────────────
// The browser and the device do the biometric check. The server only ever receives a signed proof.
// Passkey prompts wait on the person, so these calls have no timeout.
const NO_TIMEOUT = { timeout: 0 }

export async function signInWithPasskey(): Promise<void> {
  const { data: optionsJSON } = await api.post('/auth/passkey/login/options')
  const response = await startAuthentication({ optionsJSON })
  await api.post('/auth/passkey/login/verify', { response }, NO_TIMEOUT)
}

export async function addPasskey(label: string): Promise<void> {
  const { data: optionsJSON } = await api.post('/auth/passkey/register/options')
  const response = await startRegistration({ optionsJSON })
  await api.post('/auth/passkey/register/verify', { response, label }, NO_TIMEOUT)
}

export interface Passkey { id: string; label: string; created_at: string }

export const listPasskeys = () => api.get<{ passkeys: Passkey[] }>('/auth/passkeys').then((r) => r.data.passkeys)
export const removePasskey = (id: string) => api.delete(`/auth/passkeys/${encodeURIComponent(id)}`)

// ── Local development sign-in ────────────────────────────────────────────────
export const getAuthConfig = () => api.get<{ devLogin: boolean }>('/auth/config').then((r) => r.data)
export const devLogin = (email: string) => api.post('/auth/dev-login', { email })

// ── Who may register (owner only) ────────────────────────────────────────────
export interface AllowedEmail { email: string; fromServerSettings: boolean; registered: boolean }
export interface AllowedList { openRegistration: boolean; emails: AllowedEmail[] }

export const getAllowedEmails = () => api.get<AllowedList>('/auth/allowed-emails').then((r) => r.data)
export const addAllowedEmail = (email: string) => api.post<AllowedList>('/auth/allowed-emails', { email }).then((r) => r.data)
export const removeAllowedEmail = (email: string) =>
  api.delete<AllowedList>(`/auth/allowed-emails/${encodeURIComponent(email)}`).then((r) => r.data)
