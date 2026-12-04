import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { YouPage } from '@/app/components/you-page'
import { ThemeSync } from '@/app/components/theme-sync'
import { auth } from '@/lib/auth'
import { internalApiFetch } from '@/lib/internal-api-client'
import { ThemeCard } from '../theme-card'

export const metadata: Metadata = { title: 'Appearance' }

/** The app's colors, on their own page of the "You" section. */
export default async function AppearancePage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) {
    redirect('/login?next=/account/theme')
  }
  // The account's saved theme, so this device picks it up here too.
  const prefs = await internalApiFetch<{ theme?: string | null }>('/v1/me/preferences', {
    userId: session.user.id,
  }).catch(() => null)

  return (
    <YouPage title="Appearance" intro="Pick your colors. They follow you to every device you sign in on.">
      <ThemeSync theme={prefs?.theme} />
      <ThemeCard />
    </YouPage>
  )
}
