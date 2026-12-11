import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { useEffect } from 'react'
import { Header } from './components/Header'
import { LayoutProvider } from './components/LayoutContext'
import { Dashboard } from './pages/Dashboard'
import { WeekView } from './pages/WeekView'
import { MonthView } from './pages/MonthView'
import { YearView } from './pages/YearView'
import { History } from './pages/History'
import { Settings } from './pages/Settings'
import { Workout } from './pages/Workout'
import { Food } from './pages/Food'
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
        <Routes>
          <Route path="/"         element={<Dashboard />} />
          <Route path="/week"     element={<WeekView />} />
          <Route path="/month"    element={<MonthView />} />
          <Route path="/year"     element={<YearView />} />
          <Route path="/food"     element={<Food />} />
          <Route path="/workout"  element={<Workout />} />
          <Route path="/history"  element={<History />} />
          <Route path="/settings" element={<Settings />} />
        </Routes>
      </div>
      </LayoutProvider>
    </BrowserRouter>
  )
}
