'use client'

import { useState, useSyncExternalStore } from 'react'
import { Card } from '@/app/components/ui'
import { ThemePicker } from '@/app/components/theme-picker'
import { applyTheme, markThemeSynced, readThemeChoice, subscribeTheme, type ThemeId } from '@/lib/themes'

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
      <ThemePicker current={current} onChoose={choose} />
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
