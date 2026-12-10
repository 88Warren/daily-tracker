import React from 'react'

interface CardProps {
  children: React.ReactNode
  className?: string
  style?: React.CSSProperties
  onClick?: () => void
}

const baseStyle: React.CSSProperties = {
  backgroundColor: 'var(--color-surface)',
  borderRadius: 'var(--radius-xl)',
  border: '1px solid var(--color-border)',
  padding: '6px 16px 14px',
}

export function Card({ children, className = '', style, onClick }: CardProps) {
  return (
    <div
      className={`card ${className}`}
      style={{ ...baseStyle, ...style }}
      onClick={onClick}
    >
      {children}
    </div>
  )
}
