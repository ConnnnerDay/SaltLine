import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { Container } from '@/app/components/ui'
import { monthIn } from '@/lib/zoned-time'
import { auth } from '@/lib/auth'
import { internalApiFetch } from '@/lib/internal-api-client'
import type { Preferences } from '@/app/api/preferences/route'
import { toGuideFish, type FishSummary } from '@/lib/fish'
import { FishGuide, type LegalNow } from './fish-guide'
import { SPECIES_PHOTOS } from '@/app/components/species-photo'
import { thumbnailSrc } from '@/lib/thumbnail-src'
import { HeadArt } from '@/app/components/head-art'

export const metadata: Metadata = { title: 'Fish guide' }

export const dynamic = 'force-dynamic'

/**
 * The Fish guide: every fish in the catalogue "What's biting" ranks
 * (apps/api `/v1/species`), searchable and filterable by region and
 * season, each opening its own page (./[speciesId]). Opens on the
 * signed-in user's home region, in season this month first.
 */
export default async function FishPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect('/login?next=/fish')
  const userId = session.user.id

  const [species, prefs, locations] = await Promise.all([
    internalApiFetch<FishSummary[]>('/v1/species').catch(() => [] as FishSummary[]),
    internalApiFetch<Preferences>('/v1/me/preferences', { userId }).catch(() => null),
    internalApiFetch<{ id: string; conditions_region: string; season_zone?: string; timezone?: string }[]>('/v1/locations').catch(() => []),
  ])
  const home = locations.find((spot) => spot.id === prefs?.default_location_id)
  // Today's season for keeping each fish at the home spot (curated or a
  // dropped pin), so the guide never calls a closed fish "in season".
  const homeSpot = prefs?.default_location_id
  const legal = homeSpot
    ? await internalApiFetch<LegalNow>(`/v1/species/legal-now?spot=${encodeURIComponent(homeSpot)}`).catch(() => null)
    : null
  // The month where the angler is, not on the (UTC) server.
  const month = monthIn(home?.timezone)

  return (
    <main>
      <Container>
        <div className="flex flex-col gap-6 py-10 pb-16 sm:py-14">
          <header className="flex items-start justify-between gap-6">
            <div>
              <h1 className="page-title">Fish guide</h1>
              <p className="mt-3 max-w-2xl text-text-muted">
                What&apos;s out there, when it runs, and how to hook it, from spot and whiting to king mackerel.
              </p>
            </div>
            <HeadArt kind="fish" />
          </header>
          <FishGuide
            // Just each photo's URL: the full credits manifest stays on the server.
            species={species.map((fish) => toGuideFish(fish, (SPECIES_PHOTOS[fish.id] ? thumbnailSrc(SPECIES_PHOTOS[fish.id].src) : null), home?.season_zone))}
            initialRegion={home?.conditions_region ?? null}
            homeZone={home?.season_zone || null}
            month={month}
            favorites={prefs?.favorite_species ?? []}
            legal={legal}
            units={prefs?.units ?? 'imperial'}
          />
        </div>
      </Container>
    </main>
  )
}
