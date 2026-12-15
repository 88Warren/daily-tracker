import type React from 'react'

/** Filled gold button — primary action. */
export const btnGold: React.CSSProperties = {
  display: 'block',
  width: '100%',
  border: 0,
  borderRadius: 'var(--radius-xl)',
  backgroundColor: 'var(--color-accent)',
  color: '#171717',
  padding: '12px 4px',
  // Lets a button shrink inside a narrow card; very long labels end in … instead of overflowing
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  fontWeight: 500,
  fontSize: 'var(--text-base)',
  fontFamily: 'var(--font-sans)',
  cursor: 'pointer',
  textAlign: 'center',
  whiteSpace: 'nowrap',
}

/** Outlined light-gold button — secondary action. */
export const btnGoldOutline: React.CSSProperties = {
  display: 'block',
  width: '100%',
  border: '1.5px solid var(--color-accent)',
  borderRadius: 'var(--radius-xl)',
  backgroundColor: 'transparent',
  color: 'var(--color-accent-dark)',
  padding: '12px 4px',
  // Lets a button shrink inside a narrow card; very long labels end in … instead of overflowing
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  fontWeight: 500,
  fontSize: 'var(--text-base)',
  fontFamily: 'var(--font-sans)',
  cursor: 'pointer',
  textAlign: 'center',
  whiteSpace: 'nowrap',
}

/** Outlined light-gold button in its active/selected state. */
export const btnGoldOutlineActive: React.CSSProperties = {
  display: 'block',
  width: '100%',
  border: '1.5px solid var(--color-accent)',
  borderRadius: 'var(--radius-xl)',
  backgroundColor: 'var(--color-accent-light)',
  color: 'var(--color-accent-dark)',
  padding: '12px 4px',
  // Lets a button shrink inside a narrow card; very long labels end in … instead of overflowing
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  fontWeight: 600,
  fontSize: 'var(--text-base)',
  fontFamily: 'var(--font-sans)',
  cursor: 'pointer',
  textAlign: 'center',
  whiteSpace: 'nowrap',
}

/** Shared card title — use for all card/panel headings. */
export const cardTitle: React.CSSProperties = {
  margin: 0,
  fontSize: 'var(--text-base)',
  fontWeight: 700,
}
