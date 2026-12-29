/** Accent colours to choose from in Settings > Appearance. Gold is the default. The colours themselves are in styles/tokens.css. */
export const ACCENTS = [
  { key: 'gold', label: 'Gold', swatch: '#C6A15B' },
  { key: 'rose', label: 'Rose', swatch: '#D4788A' },
  { key: 'coral', label: 'Coral', swatch: '#D9805F' },
  { key: 'green', label: 'Green', swatch: '#7FA67A' },
  { key: 'teal', label: 'Teal', swatch: '#4FA6A0' },
  { key: 'blue', label: 'Blue', swatch: '#6A9BD1' },
  { key: 'purple', label: 'Purple', swatch: '#9C86CF' },
] as const

export type AccentKey = (typeof ACCENTS)[number]['key'] | 'custom'
export const DEFAULT_ACCENT: AccentKey = 'gold'

export const isAccent = (v: unknown): v is AccentKey => v === 'custom' || ACCENTS.some((a) => a.key === v)
export const isHexColour = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)

// ── A colour of your own ──────────────────────────────────────────────────────
// Any colour can be chosen, but the page needs three things from it: dark text (#171717) must be readable on
// buttons made in it, it must still show up against the light and dark backgrounds, and the text colour used on
// its tinted background must be readable. So the colour is moved lighter or darker as far as needed, keeping its hue.

type Rgb = [number, number, number]
const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const toHex = (c: Rgb) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('').toUpperCase()

/** WCAG relative luminance, 0 (black) to 1 (white) */
function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4) })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: Rgb, b: Rgb) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }

function toHsl([r, g, b]: Rgb): [number, number, number] {
  const [R, G, B] = [r / 255, g / 255, b / 255]
  const max = Math.max(R, G, B), min = Math.min(R, G, B), l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4
  return [h * 60, s, l]
}
function fromHsl(h: number, s: number, l: number): Rgb {
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return [f(0) * 255, f(8) * 255, f(4) * 255]
}
const mix = (a: Rgb, b: Rgb, share: number): Rgb => a.map((v, i) => v * share + b[i] * (1 - share)) as Rgb

const INK: Rgb = [0x17, 0x17, 0x17]
const LIGHT_SURFACE: Rgb = [0xFB, 0xF9, 0xF5]
const DARK_SURFACE: Rgb = [0x20, 0x1F, 0x1D]

/** Moves the lightness of a colour (same hue and saturation) until `ok` is true, searching from `from` towards `to`. */
function shift(rgb: Rgb, from: number, to: number, ok: (c: Rgb) => boolean): Rgb {
  const [h, s] = toHsl(rgb)
  let good = fromHsl(h, s, to) // the far end is assumed to pass
  let lo = from, hi = to
  if (ok(fromHsl(h, s, from))) return fromHsl(h, s, from)
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    const c = fromHsl(h, s, mid)
    if (ok(c)) { good = c; hi = mid } else { lo = mid }
  }
  return good
}

export interface CustomAccent { accent: string; light: string; dark: string; darkLight: string }

/** The accent family for a colour of your own: the colour fitted to the page, its tints, and the text shade. */
export function deriveCustomAccent(hex: string): CustomAccent {
  const picked = toRgb(isHexColour(hex) ? hex : '#C6A15B')
  const [, , l0] = toHsl(picked)
  // Light enough for dark text on it (4.5:1, with a little spare for rounding), then dark enough to show against the light page (1.8:1)
  const lighter = shift(picked, l0, 0.95, (c) => contrast(c, INK) >= 4.6)
  const accent = shift(lighter, toHsl(lighter)[2], 0.05, (c) => contrast(c, LIGHT_SURFACE) >= 1.8 || contrast(c, INK) < 4.7)
  const light = mix(accent, LIGHT_SURFACE, 0.16)
  // Text on the tinted background: the same hue, as light or dark as needed for 4.5:1
  const dark = shift(accent, toHsl(accent)[2], 0.05, (c) => contrast(c, light) >= 4.6)
  const darkLight = mix(accent, DARK_SURFACE, 0.14)
  return { accent: toHex(accent), light: toHex(light), dark: toHex(dark), darkLight: toHex(darkLight) }
}

/** Puts the accent on the page. Anything unknown (or nothing) means gold. A colour of your own needs its hex. */
export function applyAccent(value: unknown, custom?: unknown): void {
  const root = document.documentElement
  const key = isAccent(value) ? value : DEFAULT_ACCENT
  if (key === 'custom' && isHexColour(custom)) {
    const c = deriveCustomAccent(custom)
    root.style.setProperty('--custom-accent', c.accent)
    root.style.setProperty('--custom-light', c.light)
    root.style.setProperty('--custom-dark', c.dark)
    root.style.setProperty('--custom-dark-light', c.darkLight)
    root.dataset.accent = 'custom'
    return
  }
  for (const v of ['--custom-accent', '--custom-light', '--custom-dark', '--custom-dark-light']) root.style.removeProperty(v)
  if (key === DEFAULT_ACCENT || key === 'custom') delete root.dataset.accent
  else root.dataset.accent = key
}
