import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { YouPage } from '@/app/components/you-page'
import { auth } from '@/lib/auth'
import { internalApiFetch } from '@/lib/internal-api-client'
import { PermitsSection } from '../permits-section'
import type { CatalogPermit, UserPermit } from '@/app/api/permits/route'

export const metadata: Metadata = { title: 'Permits & licenses' }

/** The permits, tags and licenses you hold, on their own page of the
 * "You" section. Signed-in only: the numbers are yours alone. */
export default async function PermitsPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) {
    redirect('/login?next=/preferences/permits')
  }
  const [catalog, permits] = await Promise.all([
    internalApiFetch<CatalogPermit[]>('/v1/permits').catch(() => [] as CatalogPermit[]),
    internalApiFetch<UserPermit[]>('/v1/me/permits', { userId: session.user.id }).catch(() => null),
  ])

  return (
    <YouPage title="Permits & licenses" intro="Add your licenses and tags, and the keep-or-release rules on every fish will count them.">
      <PermitsSection catalog={catalog} initialPermits={permits} />
    </YouPage>
  )
}
