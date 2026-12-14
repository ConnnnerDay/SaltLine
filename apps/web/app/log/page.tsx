import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { Container } from '@/app/components/ui'
import type { CatchEntry } from '@/app/api/catches/route'
import type { SavedLocation } from '@/app/api/saved-locations/route'
import { auth } from '@/lib/auth'
import { homeLocationId } from '@/lib/home-location'
import { internalApiFetch } from '@/lib/internal-api-client'
import type { Preferences } from '@/app/api/preferences/route'
import { CatchLog, type LocationOption } from './catch-log'
import { HeadArt } from '@/app/components/head-art'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'My catches' }

type Props = { searchParams: Promise<{ location?: string }> }

/**
 * The restored catch log: log what you caught (species, size, kept or
 * released, bait, notes) at one of your spots, with the conditions at
 * that spot captured automatically, and see your log newest first.
 * Spot choices list your home and saved spots first, then every curated
 * spot; `?location=` (from a forecast page's "Log a catch") preselects one.
 */
export default async function LogPage({ searchParams }: Props) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect('/login?next=/log')
  const userId = session.user.id
  const { location } = await searchParams

  let catches: CatchEntry[] | null = null
  let error: string | null = null
  try {
    catches = await internalApiFetch<CatchEntry[]>('/v1/me/catches', { userId })
  } catch {
    error = 'Could not load your catch log.'
  }

  const [saved, curated, species, home, units, catalogue] = await Promise.all([
    internalApiFetch<SavedLocation[]>('/v1/me/locations', { userId }).catch(() => []),
    internalApiFetch<{ id: string; name: string; state: string; timezone: string }[]>('/v1/locations').catch(
      () => [],
    ),
    internalApiFetch<string[]>('/v1/me/catches/species', { userId }).catch(() => []),
    homeLocationId(userId),
    internalApiFetch<Preferences>('/v1/me/preferences', { userId })
      .then((prefs) => prefs.units)
      .catch(() => 'imperial' as const),
    internalApiFetch<{ id: string; name: string; also_called?: string[] }[]>('/v1/species').catch(() => []),
  ])
  const fishIds = catchFishIds(catalogue)

  const names = new Map<string, string>()
  const zones = new Map(curated.map((spot) => [spot.id, spot.timezone]))
  for (const spot of curated) names.set(spot.id, `${spot.name}, ${spot.state}`)
  for (const spot of saved) names.set(spot.location_id, `${spot.name}, ${spot.state}`)

  const mine: LocationOption[] = []
  for (const id of [location, home, ...saved.map((spot) => spot.location_id)]) {
    if (id && !mine.some((option) => option.id === id)) {
      mine.push({ id, label: names.get(id) ?? 'Custom spot', timezone: zones.get(id) ?? null })
    }
  }
  const others: LocationOption[] = curated
    .filter((spot) => !mine.some((option) => option.id === spot.id))
    .map((spot) => ({ id: spot.id, label: `${spot.name}, ${spot.state}`, timezone: spot.timezone }))
    // The catalogue's own order runs New York south and then jumps around;
    // alphabetical is what people scan a long list by.
    .sort((a, b) => a.label.localeCompare(b.label))

  return (
    <main>
      <Container>
        <div className="flex flex-col gap-6 py-10 sm:py-14">
          <header className="flex items-start justify-between gap-6">
            <div>
              <h1 className="page-title">My catches</h1>
              <p className="mt-3 text-text-muted">
                Each fish you log keeps the tide, wind and water it came on. Give it a few trips and it starts
                showing you when to go.
              </p>
            </div>
            <HeadArt kind="catches" />
          </header>
          <CatchLog
            units={units}
            initialCatches={catches}
            initialError={error}
            mySpots={mine}
            otherSpots={others}
            speciesOptions={species}
            fishIds={fishIds}
            defaultLocationId={mine[0]?.id ?? others[0]?.id ?? ''}
            startOnForm={Boolean(location) || (catches !== null && catches.length === 0)}
          />
        </div>
      </Container>
    </main>
  )
}

/** Each catalogue fish's page by name, so a logged species links to it
 * and shows its photo. Other names count too ("spotted seatrout" finds
 * speckled trout), but only one that points at a single fish and isn't
 * a one-word family name ("rockfish", "barracuda") that ends other fish's names:
 * a wrong picture is worse than none. A fish's own name always wins. */
function catchFishIds(catalogue: { id: string; name: string; also_called?: string[] }[]): Record<string, string> {
  const ids: Record<string, string> = {}
  const lastWords = new Set(catalogue.map((fish) => fish.name.toLowerCase().split(/\s+/).at(-1)))
  const owners = new Map<string, Set<string>>()
  for (const fish of catalogue) {
    for (const alias of fish.also_called ?? []) {
      const key = alias.toLowerCase()
      owners.set(key, (owners.get(key) ?? new Set()).add(fish.id))
    }
  }
  for (const [alias, fish] of owners) {
    const familyWord = !alias.includes(' ') && lastWords.has(alias)
    if (fish.size === 1 && !familyWord) ids[alias] = [...fish][0]
  }
  // "Whiting (sea mullet)" is also just "whiting", when no other fish is.
  const bases = new Map<string, Set<string>>()
  for (const fish of catalogue) {
    const base = fish.name.toLowerCase().replace(/\s*\(.*\)\s*$/, '')
    bases.set(base, (bases.get(base) ?? new Set()).add(fish.id))
  }
  for (const [base, fish] of bases) {
    if (fish.size === 1) ids[base] = [...fish][0]
    else delete ids[base]
  }
  for (const fish of catalogue) ids[fish.name.toLowerCase()] = fish.id
  return ids
}
