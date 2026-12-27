import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { getMe, logout as apiLogout } from '../api/auth'
import type { AuthUser } from '../api/auth'

interface AuthValue {
  /** 'loading' until the first check finishes. 'offline' if the server could not be reached. */
  status: 'loading' | 'signed-in' | 'signed-out' | 'offline'
  user: AuthUser | null
  refresh: () => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthValue['status']>('loading')
  const [user, setUser] = useState<AuthUser | null>(null)

  const refresh = useCallback(async () => {
    try {
      const me = await getMe()
      setUser(me.user)
      // With sign-in switched off on the server (local development) the app opens straight away
      setStatus(!me.authRequired || me.user ? 'signed-in' : 'signed-out')
    } catch {
      setStatus('offline')
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  useEffect(() => {
    const expired = () => { setUser(null); setStatus('signed-out') }
    window.addEventListener('auth:expired', expired)
    return () => window.removeEventListener('auth:expired', expired)
  }, [])

  const logout = useCallback(async () => {
    await apiLogout().catch(() => {})
    setUser(null)
    setStatus('signed-out')
  }, [])

  const value = useMemo(() => ({ status, user, refresh, logout }), [status, user, refresh, logout])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
