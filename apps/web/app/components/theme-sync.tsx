'use client'

import { useEffect } from 'react'
import { useSession } from '@/lib/auth-client'
import { applyTheme, isThemeId, markThemeSynced, readSyncedTheme, readThemeChoice, themePickedHere } from '@/lib/themes'

/**
 * Brings the account's saved theme to this device: when a page that
 * already loaded the preferences renders, apply the account's theme if
 * it changed since this device last saw it. Comparing with the last
 * account value (not the current look) means the header's quick
 * dark/light switch still sticks on this device until the account's
 * theme is changed again somewhere.
 */
function takeAccountTheme(theme: unknown) {
  if (!isThemeId(theme) || readSyncedTheme() === theme || themePickedHere()) return
  applyTheme(theme)
  markThemeSynced(theme)
}

export function ThemeSync({ theme }: { theme: string | null | undefined }) {
  useEffect(() => takeAccountTheme(theme), [theme])
  return null
}

/**
 * The same, for every page (app/layout.tsx): once per browser session,
 * after sign-in, read the account's theme through the preferences BFF
 * route. Pages that already loaded the preferences use `ThemeSync`.
 */
export function AccountThemeSync() {
  const { data: session } = useSession()
  const userId = session?.user.id
  // "Match my device" follows the device live, when it switches between
  // light and dark (e.g. at sunset) while a page is open.
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-color-scheme: light)')
    if (!query) return
    const follow = () => {
      if (readThemeChoice() === 'system') applyTheme('system')
    }
    query.addEventListener('change', follow)
    return () => query.removeEventListener('change', follow)
  }, [])
  useEffect(() => {
    if (!userId) return
    try {
      if (sessionStorage.getItem('theme-checked') === userId) return
      sessionStorage.setItem('theme-checked', userId)
    } catch {
      // Storage blocked: check on every full page load instead.
    }
    fetch('/api/preferences')
      .then((response) => (response.ok ? response.json() : null))
      .then((prefs: { theme?: unknown } | null) => takeAccountTheme(prefs?.theme))
      .catch(() => {})
  }, [userId])
  return null
}
