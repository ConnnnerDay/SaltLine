import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { Container } from '@/app/components/ui'
import { auth } from '@/lib/auth'
import { safeRedirectTarget } from '@/lib/safe-redirect'
import { internalApiFetch } from '@/lib/internal-api-client'
import type { MapSpot } from '@/app/components/spot-map'
import { ProfileSetup } from './profile-setup'
import { SPECIES_PHOTOS } from '@/app/components/species-photo'
import { TARGET_GROUP_FISH, type GroupPhoto } from '@/lib/profile-options'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Set up your profile' }

type Props = { searchParams: Promise<{ next?: string; error?: string }> }

/**
 * Profile setup after registration (restored from the original app's
 * setup wizard): home spot, how you fish, your gear and your comfort
 * limits. Everything is skippable; the answers personalize forecasts
 * (apps/api's app.domain.personalize). Signed-in visitors who haven't
 * finished or skipped it are sent here from "/" (app/page.tsx).
 */
export default async function OnboardingPage({ searchParams }: Props) {
  const session = await auth.api.getSession({ headers: await headers() })
  const { next, error } = await searchParams
  if (!session) {
    // A bad/expired confirmation link lands here signed out: keep its
    // error so the log-in page can explain what happened.
    const linkError = error && /^[A-Z_]{1,40}$/.test(error) ? `&error=${error}` : ''
    redirect(`/login?next=/onboarding${linkError}`)
  }
  // For the home-spot map; search still works if this fails.
  const spots = await internalApiFetch<MapSpot[]>('/v1/locations').catch(() => [])
  // Just the photos the "fishing for" step shows, with their credits,
  // rather than the whole photo table in the browser bundle.
  const groupPhotos: Record<string, GroupPhoto[]> = Object.fromEntries(
    Object.entries(TARGET_GROUP_FISH).map(([group, fish]) => [
      group,
      fish.flatMap(({ id, name }) => {
        const photo = SPECIES_PHOTOS[id]
        return photo ? [{ id, name, src: photo.src, credit: photo.credit, license: photo.license, source_url: photo.source_url }] : []
      }),
    ]),
  )

  return (
    <main>
      <Container>
        <div className="mx-auto flex max-w-3xl flex-col gap-6 py-10 sm:py-14">
          <ProfileSetup next={safeRedirectTarget(next ?? null, '/locations')} spots={spots} userId={session.user.id} groupPhotos={groupPhotos} />
        </div>
      </Container>
    </main>
  )
}
