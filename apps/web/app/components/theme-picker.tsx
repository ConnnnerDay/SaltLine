'use client'

import { cx } from '@/app/components/ui/cx'
import { THEMES, type ThemeId } from '@/lib/themes'

/**
 * The theme choices as one radio group in three runs (Match my device,
 * Dark, Light), each with a small preview swatch. Used by the Account
 * page's Theme card and the setup wizard's last step; the caller applies
 * and saves the choice. `setupNote` adds a one-line reminder under
 * "Match my device" that it can be changed later (setup only: people
 * who already have an account know that).
 */
export function ThemePicker({
  current,
  onChoose,
  setupNote = false,
}: {
  current: ThemeId | null
  onChoose: (id: ThemeId) => void
  setupNote?: boolean
}) {
  return (
    <div role="radiogroup" aria-label="Theme" className="flex flex-col gap-3">
      {GROUPS.map((group) => (
        <div key={group.kind} className="flex flex-col gap-2">
          {group.label && <p className="section-label text-xs">{group.label}</p>}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {THEMES.filter((theme) => theme.kind === group.kind).map((theme) => (
              <ThemeOption key={theme.id} theme={theme} selected={current === theme.id} onChoose={onChoose} />
            ))}
          </div>
          {group.kind === 'auto' && setupNote && current === 'system' && (
            <p className="text-[0.7rem] text-text-muted">You can change this anytime in your account.</p>
          )}
        </div>
      ))}
    </div>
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
