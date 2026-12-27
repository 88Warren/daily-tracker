import { Link } from 'react-router-dom'
import { useAuth } from '../components/AuthContext'
import { HistoryView } from './History'
import { SettingsButton } from '../components/SettingsButton'
import { PeriodButtons } from '../components/PeriodButtons'

export function YearView() {
  const { user } = useAuth()
  // Year in review is built from the original account's own services
  const showReview = !user || user.isOwner
  const year = new Date().getFullYear()
  return (
    <HistoryView
      fixedMode="year"
      header={
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1.1 }}>
              This year
            </div>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', marginTop: 2 }}>
              {year}
              {showReview && (<>{' · '}<Link to="/review" style={{ color: 'var(--color-accent-dark)', textDecoration: 'none', fontWeight: 600 }}>Year in review →</Link></>)}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <PeriodButtons />
            <SettingsButton />
          </div>
        </div>
      }
    />
  )
}
