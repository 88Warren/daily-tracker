import { format } from 'date-fns'
import { Link, useLocation } from 'react-router-dom'
import { LayoutDashboard, Settings, TrendingUp } from 'lucide-react'

function getGreeting(): string {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

export function Header() {
  const today = new Date()
  const location = useLocation()

  const navItems = [
    { to: '/',         label: 'Dashboard', Icon: LayoutDashboard },
    { to: '/history',  label: 'History',   Icon: TrendingUp       },
    { to: '/settings', label: 'Settings',  Icon: Settings         },
  ]

  return (
    <>
      {/* ── Top bar: title + date ── */}
      <header
        style={{
          backgroundColor: 'var(--color-surface)',
          borderBottom: '1px solid var(--color-border)',
          position: 'sticky',
          top: 0,
          zIndex: 100,
        }}
      >
        <div
          style={{
            maxWidth: 520,
            margin: '0 auto',
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <div
              style={{
                fontSize: 'var(--text-2xl)',
                fontWeight: 700,
                letterSpacing: '-0.01em',
                lineHeight: 1.1,
                color: 'var(--color-text-primary)',
              }}
            >
              {getGreeting()}
            </div>
            <div
              style={{
                fontSize: 'var(--text-sm)',
                color: 'var(--color-text-secondary)',
                marginTop: 2,
              }}
            >
              {format(today, 'EEEE d MMMM yyyy')}
            </div>
          </div>

          <Link
            to="/settings"
            aria-label="Settings"
            style={{
              width: 38,
              height: 38,
              borderRadius: '50%',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-bg)',
              display: 'grid',
              placeItems: 'center',
              color: 'var(--color-text-secondary)',
              textDecoration: 'none',
            }}
          >
            <Settings size={18} />
          </Link>
        </div>
      </header>

      {/* ── Bottom tab bar ── */}
      <nav
        style={{
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'var(--color-surface)',
          borderTop: '1px solid var(--color-border)',
          zIndex: 100,
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        <div
          style={{
            maxWidth: 520,
            margin: '0 auto',
            display: 'flex',
          }}
        >
          {navItems.map(({ to, label }) => {
            const active = location.pathname === to
            return (
              <Link
                key={to}
                to={to}
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '14px 0',
                  color: active ? 'var(--color-accent-dark)' : 'var(--color-text-secondary)',
                  fontWeight: active ? 700 : 500,
                  fontSize: 'var(--text-sm)',
                  textDecoration: 'none',
                  gap: 3,
                  transition: 'color var(--transition-fast)',
                }}
              >
                {label}
              </Link>
            )
          })}
        </div>
      </nav>
    </>
  )
}
