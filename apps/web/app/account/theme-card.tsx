'use client'

import { useState, useSyncExternalStore } from 'react'
import { Card } from '@/app/components/ui'
import { cx } from '@/app/components/ui/cx'
import { applyTheme, markThemeSynced, readThemeChoice, subscribeTheme, THEMES, type ThemeId } from '@/lib/themes'

/**
 * Pick the app's colors. Tapping a theme shows it right away and saves
 * it to the account (apps/api's preferences `theme`), so other devices
 * pick it up the next time they open a forecast or this page.
 */
export function ThemeCard() {
  // This device's current choice; null until mounted (server render).
  const current = useSyncExternalStore(subscribeTheme, readThemeChoice, () => null)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')

  async function choose(id: ThemeId) {
    applyTheme(id)
    setStatus('saving')
    const response = await fetch('/api/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme: id }),
    }).catch(() => null)
    if (response?.ok) {
      markThemeSynced(id)
      setStatus('saved')
    } else {
      setStatus('error')
    }
  }

  return (
    <Card className="flex flex-col gap-3">
      <div>
        <h2 className="font-semibold text-text">Theme</h2>
        <p className="text-sm text-text-muted">Colors for the whole app, saved to your account.</p>
      </div>
      {/* One radio group, shown in three runs: auto, dark, light. */}
      <div role="radiogroup" aria-label="Theme" className="flex flex-col gap-3">
        {GROUPS.map((group) => (
          <div key={group.kind} className="flex flex-col gap-2">
            {group.label && <p className="section-label text-xs">{group.label}</p>}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {THEMES.filter((theme) => theme.kind === group.kind).map((theme) => (
                <ThemeOption key={theme.id} theme={theme} selected={current === theme.id} onChoose={choose} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="min-h-5 text-sm" role="status">
        {status === 'saving' && <span className="text-text-muted">Saving…</span>}
        {status === 'saved' && <span className="text-go-text">Saved to your account.</span>}
        {status === 'error' && (
          <span className="text-danger-text">Couldn&apos;t save to your account. It&apos;s still on for this device.</span>
        )}
      </p>
    </Card>
  )
}

const GROUPS = [
  { kind: 'auto', label: null },
  { kind: 'dark', label: 'Dark' },
  { kind: 'light', label: 'Light' },
] as const

function ThemeOption({
  theme,
  selected,
  onChoose,
}: {
  theme: (typeof THEMES)[number]
  selected: boolean
  onChoose: (id: ThemeId) => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={() => onChoose(theme.id)}
      className={cx(
        'flex items-center gap-3 rounded-md border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
        selected ? 'border-primary bg-primary-tint' : 'border-border hover:border-primary/60',
      )}
    >
      <ThemeSwatch colors={theme.swatch} split={theme.id === 'system'} />
      <span className="min-w-0">
        <span className={cx('block text-sm font-semibold', selected ? 'text-primary' : 'text-text')}>{theme.name}</span>
        <span className="block text-xs text-text-muted">{theme.blurb}</span>
      </span>
    </button>
  )
}

/** A tiny preview: background, a card, and the two highlight colors. */
function ThemeSwatch({ colors, split }: { colors: readonly string[]; split: boolean }) {
  const [bg, surface, primary, accent] = colors
  return (
    <svg viewBox="0 0 40 28" aria-hidden="true" className="h-9 w-12 shrink-0 rounded border border-border">
      {split ? (
        <>
          {/* Dark half / light half, for "Match my device". */}
          <rect width="40" height="28" fill={bg} />
          <path d="M40 0v28H0z" fill={surface} />
          <circle cx="13" cy="10" r="4" fill={primary} />
          <circle cx="27" cy="18" r="4" fill={accent} />
        </>
      ) : (
        <>
          <rect width="40" height="28" fill={bg} />
          <rect x="5" y="6" width="30" height="16" rx="2.5" fill={surface} />
          <rect x="9" y="10" width="14" height="3" rx="1.5" fill={primary} />
          <rect x="9" y="15.5" width="8" height="3" rx="1.5" fill={accent} />
        </>
      )}
    </svg>
  )
}
