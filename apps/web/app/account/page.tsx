import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { YouPage } from '@/app/components/you-page'
import { auth, changeEmailEnabled, enabledSocialProviders } from '@/lib/auth'
import { smtpConfigured } from '@/lib/email'
import { deviceLabel } from '@/lib/device-label'
import { AccountPage as AccountPageBody } from './account-page'
import { ThemeSync } from '@/app/components/theme-sync'
import { internalApiFetch } from '@/lib/internal-api-client'

export const metadata: Metadata = { title: 'Account' }

/**
 * Sprint 45 ("Privacy and deletion")'s self-service export/deletion --
 * required at v1 launch per the round-2 product decision, not deferred.
 * Session-gated the same way app/preferences/page.tsx is: this page has
 * nothing to show an anonymous visitor regardless of sprint 29's
 * broader account-required-routing policy. Deliberately its own page,
 * not folded into /preferences -- that page is forecast-related
 * settings (units, thresholds), this one is account management (your
 * data, your account), a different concern with its own destructive
 * action that shouldn't sit next to a routine settings form.
 */
export default async function AccountPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) {
    redirect('/login?next=/account')
  }
  // Signed-in devices, for "Sign out everywhere else". Best-effort: the
  // page still works (and the button still works) if this fails.
  const sessions = await auth.api.listSessions({ headers: await headers() }).catch(() => null)
  // How this account signs in: "credential" is email + password.
  const accounts = await auth.api.listUserAccounts({ headers: await headers() }).catch(() => null)
  const providerIds = (accounts ?? []).map((account) => account.providerId)
  const passkeys = await auth.api.listPasskeys({ headers: await headers() }).catch(() => [])
  // The account's saved theme, so this device picks it up here too.
  const prefs = await internalApiFetch<{ theme?: string | null }>('/v1/me/preferences', {
    userId: session.user.id,
  }).catch(() => null)

  return (
    <YouPage title="Account" intro="Your name, how you sign in, and the phones and computers you're signed in on." wide>
      <ThemeSync theme={prefs?.theme} />
          <AccountPageBody
            name={session.user.name}
            email={session.user.email}
            // Never the tokens: only what the list shows (app/api/sessions).
            devices={
              sessions
                ? sessions
                    .map((entry) => ({
                      id: entry.id,
                      label: deviceLabel(entry.userAgent),
                      lastActive: new Date(entry.updatedAt).toISOString(),
                      current: entry.id === session.session.id,
                    }))
                    .sort((a, b) => Number(b.current) - Number(a.current) || b.lastActive.localeCompare(a.lastActive))
                : null
            }
            // Unknown (lookup failed): assume a password, the usual case.
            hasPassword={accounts ? providerIds.includes('credential') : true}
            linkedProviders={Object.fromEntries(
              (accounts ?? [])
                .filter((account) => (enabledSocialProviders as string[]).includes(account.providerId))
                .map((account) => [account.providerId, account.id]),
            )}
            availableProviders={enabledSocialProviders}
            emailVerified={session.user.emailVerified}
            emailEnabled={smtpConfigured}
            changeEmailEnabled={changeEmailEnabled}
            twoFactorEnabled={Boolean(session.user.twoFactorEnabled)}
            // Names and dates only: never the public key or credential id.
            passkeys={passkeys.map((row) => ({
              id: row.id,
              name: row.name ?? null,
              createdAt: new Date(row.createdAt).toISOString(),
            }))}
          />
    </YouPage>
  )
}
