import { useLocation, useNavigate } from 'react-router-dom'
import { Settings } from 'lucide-react'

export function SettingsButton() {
  const location = useLocation()
  const navigate = useNavigate()
  const onSettings = location.pathname === '/settings'

  function handleClick() {
    if (onSettings) {
      navigate(-1)
    } else {
      navigate('/settings')
    }
  }

  return (
    <button
      onClick={handleClick}
      aria-label={onSettings ? 'Go back' : 'Settings'}
      style={{
        width: 38,
        height: 38,
        borderRadius: '50%',
        border: '1px solid var(--color-border)',
        backgroundColor: onSettings ? 'var(--color-accent-light)' : 'var(--color-bg)',
        display: 'grid',
        placeItems: 'center',
        color: onSettings ? 'var(--color-accent-dark)' : 'var(--color-text-secondary)',
        cursor: 'pointer',
        flexShrink: 0,
      }}
    >
      <Settings size={18} />
    </button>
  )
}
