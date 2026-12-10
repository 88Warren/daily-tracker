import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { Header } from './components/Header'
import { Dashboard } from './pages/Dashboard'
import { History } from './pages/History'
import { Settings } from './pages/Settings'
import './styles/global.css'

export default function App() {
  return (
    <BrowserRouter>
      {/* Wrapper: flex column, reserve space for the fixed bottom nav (~56px + safe area) */}
      <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', paddingBottom: 'calc(56px + env(safe-area-inset-bottom, 0px))' }}>
        <Header />
        <Routes>
          <Route path="/"         element={<Dashboard />} />
          <Route path="/history"  element={<History />} />
          <Route path="/settings" element={<Settings />} />
        </Routes>
      </div>
    </BrowserRouter>
  )
}
