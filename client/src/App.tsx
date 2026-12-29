import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { lazy, Suspense, useEffect } from 'react'
import { Header } from './components/Header'
import { applyAccent } from './utils/accents'
import { LayoutProvider } from './components/LayoutContext'
import { Dashboard } from './pages/Dashboard'
import { AuthProvider, useAuth } from './components/AuthContext'
import { SignIn } from './pages/SignIn'
import { TrackersProvider } from './components/TrackersContext'
import { UnitsProvider } from './components/UnitsContext'
const WeekView = lazy(() => import('./pages/WeekView').then((m) => ({ default: m.WeekView })))
const MonthView = lazy(() => import('./pages/MonthView').then((m) => ({ default: m.MonthView })))
const YearView = lazy(() => import('./pages/YearView').then((m) => ({ default: m.YearView })))
const History = lazy(() => import('./pages/History').then((m) => ({ default: m.History })))
const Settings = lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })))
const Workout = lazy(() => import('./pages/Workout').then((m) => ({ default: m.Workout })))
const YearReview = lazy(() => import('./pages/YearReview').then((m) => ({ default: m.YearReview })))
const Profile = lazy(() => import('./pages/Profile').then((m) => ({ default: m.Profile })))
const Food = lazy(() => import('./pages/Food').then((m) => ({ default: m.Food })))
import { getSettings } from './api/settings'
import './styles/global.css'

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Gate />
      </AuthProvider>
    </BrowserRouter>
  )
}

/** Shows the login and register pages until someone is signed in, then the app. */
function Gate() {
  const { status } = useAuth()
  if (status === 'loading') return null
  if (status === 'offline') {
    return <p style={{ padding: 24, color: 'var(--color-text-secondary)' }}>Server not reachable. Start the server and refresh.</p>
  }
  if (status === 'signed-out') {
    return (
      <Routes>
        <Route path="/login" element={<SignIn mode="login" />} />
        <Route path="/register" element={<SignIn mode="register" />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    )
  }
  return <Tracker />
}

function Tracker() {
  useEffect(() => {
    getSettings()
      .then((r) => { document.documentElement.dataset.theme = r.settings.theme; applyAccent(r.settings.accent, r.settings.accent_custom) })
      .catch(() => {/* leave default */})
  }, [])
  return (
    <>
      <TrackersProvider>
      <UnitsProvider>
      <LayoutProvider>
      <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', paddingBottom: 'calc(56px + env(safe-area-inset-bottom, 0px))' }}>
        <Header />
        <Suspense fallback={null}>
        <Routes>
          <Route path="/"         element={<Dashboard />} />
          <Route path="/week"     element={<WeekView />} />
          <Route path="/month"    element={<MonthView />} />
          <Route path="/year"     element={<YearView />} />
          <Route path="/review"   element={<YearReview />} />
          <Route path="/food"     element={<Food />} />
          <Route path="/workout"  element={<Workout />} />
          <Route path="/history"  element={<History />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/profile"  element={<Profile />} />
          <Route path="/login"    element={<Navigate to="/" replace />} />
          <Route path="/register" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </div>
      </LayoutProvider>
      </UnitsProvider>
      </TrackersProvider>
    </>
  )
}
