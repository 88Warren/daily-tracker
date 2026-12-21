import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { lazy, Suspense, useEffect } from 'react'
import { Header } from './components/Header'
import { LayoutProvider } from './components/LayoutContext'
import { Dashboard } from './pages/Dashboard'
const WeekView = lazy(() => import('./pages/WeekView').then((m) => ({ default: m.WeekView })))
const MonthView = lazy(() => import('./pages/MonthView').then((m) => ({ default: m.MonthView })))
const YearView = lazy(() => import('./pages/YearView').then((m) => ({ default: m.YearView })))
const History = lazy(() => import('./pages/History').then((m) => ({ default: m.History })))
const Settings = lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })))
const Workout = lazy(() => import('./pages/Workout').then((m) => ({ default: m.Workout })))
const YearReview = lazy(() => import('./pages/YearReview').then((m) => ({ default: m.YearReview })))
const Food = lazy(() => import('./pages/Food').then((m) => ({ default: m.Food })))
import { getSettings } from './api/settings'
import './styles/global.css'

export default function App() {
  useEffect(() => {
    getSettings()
      .then((r) => { document.documentElement.dataset.theme = r.settings.theme })
      .catch(() => {/* leave default */})
  }, [])

  return (
    <BrowserRouter>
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
        </Routes>
        </Suspense>
      </div>
      </LayoutProvider>
    </BrowserRouter>
  )
}
