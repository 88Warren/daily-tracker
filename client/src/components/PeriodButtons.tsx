import { useNavigate, useLocation } from 'react-router-dom'

const PERIODS = [
  { label: 'D', to: '/',      ariaLabel: 'Day view'   },
  { label: 'W', to: '/week',  ariaLabel: 'Week view'  },
  { label: 'M', to: '/month', ariaLabel: 'Month view' },
  { label: 'Y', to: '/year',  ariaLabel: 'Year view'  },
]

export function PeriodButtons() {
  const navigate = useNavigate()
  const { pathname } = useLocation()

  return (
    <>
      {PERIODS.map(({ label, to, ariaLabel }) => {
        const active = pathname === to
        if (active) return null
        return (
          <button
            key={label}
            onClick={() => navigate(to)}
            aria-label={ariaLabel}
            style={{
              width: 38,
              height: 38,
              borderRadius: '50%',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-bg)',
              color: 'var(--color-text-secondary)',
              fontWeight: 600,
              fontSize: 'var(--text-sm)',
              cursor: 'pointer',
              display: 'grid',
              placeItems: 'center',
              fontFamily: 'var(--font-sans)',
              flexShrink: 0,
            }}
          >
            {label}
          </button>
        )
      })}
    </>
  )
}
