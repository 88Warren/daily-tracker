import { Link, useLocation } from 'react-router-dom'
import { LayoutDashboard, Settings, TrendingUp, Dumbbell, UtensilsCrossed } from 'lucide-react'
import { SettingsButton } from './SettingsButton'
import { useTrackers } from './TrackersContext'

const pageTitles: Record<string, string> = {
  '/workout':  'Workout',
  '/history':  'History',
  '/food':     'Food',
  '/settings': 'Settings',
  '/profile':  'Profile',
}

export function Header() {
  const location = useLocation()
  const isDashboard = location.pathname === '/'
  const pageTitle = pageTitles[location.pathname]

  const trackers = useTrackers()
  const navItems = [
    { to: '/',         label: 'Today',   Icon: LayoutDashboard },
    { to: '/food',     label: 'Food',    Icon: UtensilsCrossed },
    { to: '/workout',  label: 'Workout', Icon: Dumbbell        },
    { to: '/history',  label: 'History', Icon: TrendingUp      },
    { to: '/settings', label: 'Settings',Icon: Settings        },
  ].filter((item) =>
    item.to === '/food' ? trackers.food || trackers.water
    : item.to === '/workout' ? trackers.workouts
    : true,
  )

  return (
    <>
      {/* ── Page title bar (shown on all pages except Dashboard/week/month/year) ── */}
      {!isDashboard && pageTitle && (
        <header
          style={{
            backgroundColor: 'var(--color-bg)',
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
            <div
              style={{
                fontSize: 'var(--text-2xl)',
                fontWeight: 700,
                letterSpacing: '-0.01em',
                lineHeight: 1.1,
                color: 'var(--color-text-primary)',
              }}
            >
              {pageTitle}
            </div>
            <SettingsButton />
          </div>
        </header>
      )}

      {/* ── Bottom tab bar ── */}
      <nav
        style={{
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'var(--color-bg)',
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
                  // Start from each label's own width and share the spare space equally, so every label
                  // has the same gap either side (equal slots left "Settings" closer to the edge than "Today")
                  flex: '1 1 auto',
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
