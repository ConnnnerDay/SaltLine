import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { YouPage } from '@/app/components/you-page'
import { auth } from '@/lib/auth'
import { YourData } from '../account-page'

export const metadata: Metadata = { title: 'Your data' }

/** Export everything, or delete the account: its own page of the "You"
 * section, away from routine settings. */
export default async function YourDataPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) {
    redirect('/login?next=/account/data')
  }
  // How this account signs in: "credential" is email + password, which
  // deletion asks for again.
  const accounts = await auth.api.listUserAccounts({ headers: await headers() }).catch(() => null)

  return (
    <YouPage title="Your data" intro="Download everything you've logged and saved, or close your account for good.">
      {/* Unknown (lookup failed): assume a password, the usual case. */}
      <YourData hasPassword={accounts ? accounts.some((account) => account.providerId === 'credential') : true} />
    </YouPage>
  )
}
