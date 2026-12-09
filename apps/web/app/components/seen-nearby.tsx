import { SectionIcon } from '@/app/components/section-icon'
import { requestUnits } from '@/lib/request-units'
import { distance } from '@/lib/units'
import { Suspense } from 'react'
import { internalApiFetch } from '@/lib/internal-api-client'
import { currentTime } from '@/lib/clock'
import { Card } from './ui'

/**
 * "Fish seen nearby lately": real, community-verified fish sightings
 * around the spot from iNaturalist (apps/api's
 * `GET /v1/locations/{id}/sightings`: research-grade observations from
 * the last 60 days within ~15 miles, freshwater families left out).
 * Evidence of what has actually been around, alongside the forecast's
 * season-based picks. Streams in after the page; hidden when iNaturalist
 * can't be reached. Photos are only shown when CC-licensed, always with
 * their credit, and every sighting links to its original record.
 */

type SeenSpecies = {
  name: string
  scientific_name: string
  count: number
  taxon_url: string
  photo_url: string | null
  photo_credit: string | null
}

type Sighting = {
  name: string
  scientific_name: string
  observed_on: string
  distance_miles: number
  /** Direction from the spot, to the nearest 10 degrees (0 = north). */
  bearing_deg?: number | null
  place: string | null
  url: string
  photo_url: string | null
  photo_credit: string | null
}

type RecentSightings = {
  radius_miles: number
  days: number
  total_species: number
  species: SeenSpecies[]
  recent: Sighting[]
}

function daysAgo(isoDate: string, now: Date): string {
  const days = Math.round((now.getTime() - new Date(`${isoDate}T12:00:00`).getTime()) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  return `${days} days ago`
}

function Thumb({ src, alt, size = 'h-12 w-12' }: { src: string | null; alt: string; size?: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} loading="lazy" className={`${size} shrink-0 rounded-md bg-bg object-cover`} />
  ) : (
    <span aria-hidden="true" className={`flex ${size} shrink-0 items-center justify-center rounded-md bg-surface text-text-muted`}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 12c3-4 7-6 11-6 2.5 0 4.5 1 6 2l2-2v12l-2-2c-1.5 1-3.5 2-6 2-4 0-8-2-11-6z" />
      </svg>
    </span>
  )
}

/**
 * Where the latest sightings were, around the spot: the spot in the
 * middle, north up, rings at a third and two thirds of the search radius
 * and at its edge, and each sighting a numbered dot at its direction and
 * distance (the numbers match the list). Directions come rounded to 10
 * degrees, so a dot shows roughly where, never an exact place; dots
 * from the same stretch of beach fan out around it so each can be read.
 */
function SightingsRadar({ sightings, radius }: { sightings: Sighting[]; radius: number }) {
  const placed = sightings
    .map((sighting, index) => ({ sighting, number: index + 1 }))
    .filter(({ sighting }) => sighting.bearing_deg != null)
  if (placed.length === 0) return null
  const R = 44
  const units = requestUnits()
  const points = placed.map((item) => {
    const r = (Math.min(item.sighting.distance_miles, radius) / radius) * R
    const a = ((item.sighting.bearing_deg ?? 0) * Math.PI) / 180
    return { ...item, x: r * Math.sin(a), y: -r * Math.cos(a) }
  })
  // Sightings from the same stretch of beach would sit on top of each
  // other: fan each such group out in a small ring around where it is.
  const groups: (typeof points)[] = []
  for (const point of points) {
    const group = groups.find((g) => Math.hypot(g[0].x - point.x, g[0].y - point.y) < 9)
    if (group) group.push(point)
    else groups.push([point])
  }
  const fanned = groups.flatMap((group) => {
    if (group.length === 1) return group
    const cx = group.reduce((sum, p) => sum + p.x, 0) / group.length
    const cy = group.reduce((sum, p) => sum + p.y, 0) / group.length
    const spread = 5 + group.length * 1.2
    return group.map((p, i) => {
      const angle = (i / group.length) * 2 * Math.PI - Math.PI / 2
      return { ...p, x: cx + spread * Math.cos(angle), y: cy + spread * Math.sin(angle) }
    })
  })
  return (
    <figure className="flex items-center gap-4">
      <svg viewBox="-56 -56 112 112" aria-hidden="true" className="h-40 w-40 shrink-0 sm:h-44 sm:w-44">
        <circle r={R} className="fill-water/40 stroke-border" strokeWidth={0.8} />
        {[1 / 3, 2 / 3].map((f) => (
          <circle key={f} r={R * f} fill="none" className="stroke-border" strokeWidth={0.6} strokeDasharray="2 2" />
        ))}
        <path d={`M0 ${-R}V${R}M${-R} 0H${R}`} className="stroke-border" strokeWidth={0.5} />
        <text y={-R - 4} textAnchor="middle" className="fill-text-muted text-[7px] font-semibold">N</text>
        <circle r={3} className="fill-primary stroke-surface" strokeWidth={1} />
        {fanned.map(({ sighting, number, x, y }) => (
          <g key={sighting.url} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
            <circle r={5} className="fill-accent stroke-surface" strokeWidth={1} />
            <text y={2.2} textAnchor="middle" className="fill-white text-[6px] font-bold">{number}</text>
          </g>
        ))}
      </svg>
      <figcaption className="flex flex-col gap-1 text-xs text-text-muted">
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-primary" /> This spot
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-accent" /> A sighting, by number
        </span>
        <span>Rings every {distance(Math.round(radius / 3), units)}, north up</span>
      </figcaption>
    </figure>
  )
}

async function SeenNearbyCard({ locationId }: { locationId: string }) {
  const data = await Promise.race([
    internalApiFetch<RecentSightings | null>(`/v1/locations/${encodeURIComponent(locationId)}/sightings`).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
  ])
  if (!data || (data.species.length === 0 && data.recent.length === 0)) return null
  const now = currentTime()
  const credits = [...data.species, ...data.recent]
    .map((item) => item.photo_credit)
    .filter((credit, index, all): credit is string => Boolean(credit) && all.indexOf(credit) === index)

  return (
    <Card className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="section-label flex items-center gap-2"><SectionIcon title="Fish seen nearby lately" />Fish seen nearby lately</h2>
        <span className="text-xs text-text-muted">
          {data.total_species} species · last {data.days} days · within {distance(data.radius_miles, requestUnits())}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {data.species.length > 0 && (
          <section className="flex flex-col gap-2.5">
            <h3 className="text-sm font-semibold text-text">Most seen</h3>
            <ul className="grid grid-cols-2 gap-2">
              {data.species.map((species) => (
                <li key={species.scientific_name}>
                  <a
                    href={species.taxon_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2.5 rounded-md border border-border bg-surface-raised p-2 text-text no-underline hover:border-primary"
                  >
                    <Thumb src={species.photo_url} alt={species.name} size="h-10 w-10 sm:h-12 sm:w-12" />
                    <span className="flex min-w-0 flex-col">
                      <span className="line-clamp-2 text-sm font-semibold leading-tight [overflow-wrap:anywhere]">{species.name}</span>
                      <span className="text-xs text-text-muted">
                        {species.count} {species.count === 1 ? 'sighting' : 'sightings'}
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {data.recent.length > 0 && (
          <section className="flex flex-col gap-2.5">
            <h3 className="text-sm font-semibold text-text">Latest sightings</h3>
            <SightingsRadar sightings={data.recent.slice(0, 6)} radius={data.radius_miles} />
            <ul className="flex flex-col gap-2">
              {data.recent.slice(0, 6).map((sighting, index) => (
                <li key={sighting.url}>
                  <a
                    href={sighting.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 rounded-md border border-border bg-surface-raised p-2 text-text no-underline hover:border-primary"
                  >
                    {sighting.bearing_deg != null && (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[0.65rem] font-bold text-white">
                        {index + 1}
                      </span>
                    )}
                    <Thumb src={sighting.photo_url} alt={sighting.name} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-semibold">{sighting.name}</span>
                        <span className="shrink-0 text-xs text-text-muted">{daysAgo(sighting.observed_on, now)}</span>
                      </span>
                      <span className="truncate text-xs text-text-muted">
                        {distance(sighting.distance_miles, requestUnits())} away{sighting.place ? ` · ${sighting.place}` : ''}
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <p className="text-xs leading-relaxed text-text-muted">
        Community-verified observations from{' '}
        <a href="https://www.inaturalist.org" target="_blank" rel="noopener noreferrer">
          iNaturalist
        </a>
        : what people have actually found here lately, not a guarantee of what&apos;s biting. Tap any one
        to see the original record.
      </p>
      {credits.length > 0 && (
        <details className="text-xs text-text-muted">
          <summary className="cursor-pointer font-semibold">Photo credits ({credits.length})</summary>
          <p className="mt-1.5 leading-relaxed">{credits.join('; ')}.</p>
        </details>
      )}
    </Card>
  )
}

export function SeenNearby({ locationId }: { locationId: string }) {
  return (
    <Suspense
      fallback={
        <Card aria-hidden="true" className="flex flex-col gap-4">
          <div className="h-3 w-40 animate-pulse rounded bg-border/70" />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-md bg-border/70" />
            ))}
          </div>
        </Card>
      }
    >
      <SeenNearbyCard locationId={locationId} />
    </Suspense>
  )
}
