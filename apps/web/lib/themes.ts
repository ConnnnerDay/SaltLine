/**
 * The app's color themes. The palettes live in app/globals.css (one
 * `:root[data-theme=...]` block each; Tidewater is the default and needs
 * no attribute). The choice is saved on the account (apps/api's
 * `ColorTheme`) and mirrored in localStorage so app/layout.tsx's inline
 * script can apply it before first paint.
 *
 * Only ids from this list are ever written to `data-theme`: values read
 * back from storage or the API are checked with `isThemeId` first.
 */
export const THEMES = [
  { id: 'system', kind: 'auto', name: 'Match my device', blurb: 'Grey and black in dark mode, Sandbar in light', swatch: ['#121212', '#f4f0e8', '#d4d4d8', '#0e7065'] },
  { id: 'dark', kind: 'dark', name: 'Tidewater', blurb: 'Charcoal and teal (default)', swatch: ['#0d1216', '#151c22', '#4fd1b9', '#ff7d5c'] },
  { id: 'deep-sea', kind: 'dark', name: 'Deep sea', blurb: 'Navy and sky blue', swatch: ['#0b1526', '#102038', '#5cc8ff', '#ff8a65'] },
  { id: 'midnight', kind: 'dark', name: 'Midnight', blurb: 'True black, moonlight and gold', swatch: ['#000000', '#0b0c0f', '#aebfff', '#ffcf5c'] },
  { id: 'storm', kind: 'dark', name: 'Storm', blurb: 'Slate violet, lightning yellow', swatch: ['#12111c', '#1a1928', '#b39dfb', '#fbbf24'] },
  { id: 'kelp', kind: 'dark', name: 'Kelp forest', blurb: 'Forest green and amber', swatch: ['#0c130f', '#131d17', '#7fd67a', '#f0a04b'] },
  { id: 'sunset', kind: 'dark', name: 'Sunset', blurb: 'Warm charcoal, orange and pink', swatch: ['#17110f', '#211816', '#ffa66b', '#ff7aa0'] },
  { id: 'driftwood', kind: 'dark', name: 'Driftwood', blurb: 'Weathered brown, sand and sea glass', swatch: ['#14110d', '#1d1914', '#e3bc78', '#5fc4b0'] },
  { id: 'light', kind: 'light', name: 'Sandbar', blurb: 'Warm sand, deep teal', swatch: ['#f4f0e8', '#fffdf9', '#0e7065', '#b93c14'] },
  { id: 'sea-fog', kind: 'light', name: 'Sea fog', blurb: 'Cool grey and harbor blue', swatch: ['#eef2f4', '#ffffff', '#1c5d8a', '#b93c14'] },
  { id: 'coral-reef', kind: 'light', name: 'Coral reef', blurb: 'Blush white, coral and teal', swatch: ['#fbf1ee', '#fffaf8', '#b0391c', '#0d6b74'] },
  { id: 'seagrass', kind: 'light', name: 'Seagrass', blurb: 'Pale green, eelgrass and rust', swatch: ['#eef4ec', '#fbfdf9', '#2e6a2a', '#a24a14'] },
] as const

export type ThemeId = (typeof THEMES)[number]['id']

const IDS = new Set<string>(THEMES.map((theme) => theme.id))
const LIGHT = new Set<string>(THEMES.filter((theme) => theme.kind === 'light').map((theme) => theme.id))

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && IDS.has(value)
}

/**
 * The palette a choice shows right now. `system` follows the device:
 * Sandbar in light mode, and in dark mode Graphite, plain greys and
 * black like the device's own dark mode (globals.css; not a choice of
 * its own).
 */
export function resolveTheme(choice: ThemeId): Exclude<ThemeId, 'system'> | 'graphite' {
  if (choice !== 'system') return choice
  const prefersLight = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches
  return prefersLight ? 'light' : 'graphite'
}

export function isLightTheme(id: string | undefined): boolean {
  return id !== undefined && LIGHT.has(id)
}

const listeners = new Set<() => void>()

export function subscribeTheme(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The saved choice on this device (default: Tidewater). */
export function readThemeChoice(): ThemeId {
  try {
    const stored = localStorage.getItem('theme')
    if (isThemeId(stored)) return stored
  } catch {
    // Storage blocked.
  }
  return 'dark'
}

// Set once the person picks a theme on this page (Account card, setup,
// header switch): a slower account sync must not undo a fresh pick.
let pickedHere = false

/** A theme the person just picked: shown now, and kept over the account
 * sync for the rest of this page. */
export function pickTheme(choice: ThemeId) {
  pickedHere = true
  applyTheme(choice)
}

export function themePickedHere(): boolean {
  return pickedHere
}

/** Show a theme now and remember it on this device. */
export function applyTheme(choice: ThemeId) {
  const shown = resolveTheme(choice)
  if (shown === 'dark') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = shown
  try {
    localStorage.setItem('theme', choice)
  } catch {
    // Storage blocked (private mode): the choice just won't persist here.
  }
  listeners.forEach((listener) => listener())
}

const SYNCED_KEY = 'theme-account'

/** The account theme this device last took on (app/components/theme-sync.tsx). */
export function readSyncedTheme(): string | null {
  try {
    return localStorage.getItem(SYNCED_KEY)
  } catch {
    return null
  }
}

/** Remember that this device has the account's theme `id`. */
export function markThemeSynced(id: string) {
  try {
    localStorage.setItem(SYNCED_KEY, id)
  } catch {
    // Storage blocked.
  }
}

/**
 * Inline, pre-paint version of `applyTheme` for app/layout.tsx (a plain
 * string: it runs before React). Same whitelist as THEMES.
 */
export const THEME_BOOTSTRAP_SCRIPT = `try{var t=localStorage.getItem('theme'),ok=${JSON.stringify(
  THEMES.map((theme) => theme.id),
)};if(ok.indexOf(t)>=0){if(t==='system')t=matchMedia('(prefers-color-scheme: light)').matches?'light':'graphite';if(t!=='dark')document.documentElement.setAttribute('data-theme',t)}}catch(e){}`
