'use client'

import { useRef, useState } from 'react'
import { cx } from './ui/cx'

export type Sighting = {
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

type Item = Sighting & { ago: string; away: string }

export function Thumb({ src, alt, size = 'h-12 w-12' }: { src: string | null; alt: string; size?: string }) {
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
 * Where the latest sightings were, around the spot, and the list of them,
 * tied together: tap a dot to pick out its sighting in the list, and
 * pointing at (or focusing) a sighting lights up its dot.
 *
 * The chart: the spot in the middle, north up, rings at a third and two
 * thirds of the search radius and at its edge, each sighting a numbered
 * dot at its direction and distance. Directions come rounded to 10
 * degrees, so a dot shows roughly where, never an exact place; dots from
 * the same stretch of beach fan out around it so each can be read.
 */
export function LatestSightings({ items, radius, ringLabel }: { items: Item[]; radius: number; ringLabel: string }) {
  const [active, setActive] = useState<number | null>(null)
  const rows = useRef<(HTMLAnchorElement | null)[]>([])
  const R = 44
  const placed = items
    .map((sighting, index) => ({ sighting, index }))
    .filter(({ sighting }) => sighting.bearing_deg != null)
  const points = placed.map((item) => {
    const r = (Math.min(item.sighting.distance_miles, radius) / radius) * R
    const a = ((item.sighting.bearing_deg ?? 0) * Math.PI) / 180
    return { ...item, x: r * Math.sin(a), y: -r * Math.cos(a) }
  })
  const groups: (typeof points)[] = []
  for (const point of points) {
    const group = groups.find((g) => Math.hypot(g[0].x - point.x, g[0].y - point.y) < 9)
    if (group) group.push(point)
    else groups.push([point])
  }
  const fanned = groups.flatMap((group) => {
    if (group.length === 1) return group
    const cx0 = group.reduce((sum, p) => sum + p.x, 0) / group.length
    const cy0 = group.reduce((sum, p) => sum + p.y, 0) / group.length
    const spread = 5 + group.length * 1.2
    return group.map((p, i) => {
      const angle = (i / group.length) * 2 * Math.PI - Math.PI / 2
      return { ...p, x: cx0 + spread * Math.cos(angle), y: cy0 + spread * Math.sin(angle) }
    })
  })
  // The picked dot draws last, so it sits on top of its neighbours.
  const ordered = [...fanned].sort((a, b) => Number(a.index === active) - Number(b.index === active))

  return (
    <>
      {fanned.length > 0 && (
        <figure className="flex items-center gap-4">
          <svg viewBox="-56 -56 112 112" className="h-40 w-40 shrink-0 sm:h-44 sm:w-44">
            <circle r={R} className="fill-water/40 stroke-border" strokeWidth={0.8} />
            {[1 / 3, 2 / 3].map((f) => (
              <circle key={f} r={R * f} fill="none" className="stroke-border" strokeWidth={0.6} strokeDasharray="2 2" />
            ))}
            <path d={`M0 ${-R}V${R}M${-R} 0H${R}`} className="stroke-border" strokeWidth={0.5} />
            <text y={-R - 4} textAnchor="middle" className="fill-text-muted text-[7px] font-semibold">N</text>
            <circle r={3} className="fill-primary stroke-surface" strokeWidth={1} />
            {active !== null && fanned.find((p) => p.index === active) && (
              <path
                d={`M0 0L${fanned.find((p) => p.index === active)!.x.toFixed(1)} ${fanned.find((p) => p.index === active)!.y.toFixed(1)}`}
                className="stroke-accent"
                strokeWidth={0.8}
                strokeDasharray="2 1.5"
              />
            )}
            {ordered.map(({ sighting, index, x, y }) => {
              const on = index === active
              return (
                <g
                  key={sighting.url}
                  transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}
                  role="button"
                  tabIndex={0}
                  aria-label={`${index + 1}: ${sighting.name}, ${sighting.away}`}
                  className="cursor-pointer outline-none"
                  onClick={() => {
                    setActive(on ? null : index)
                    if (!on) rows.current[index]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      setActive(on ? null : index)
                    }
                  }}
                >
                  {/* a bigger invisible target for a finger */}
                  <circle r={9} fill="transparent" />
                  <circle r={on ? 7 : 5} className={cx('stroke-surface transition-all', on ? 'fill-primary' : 'fill-accent')} strokeWidth={1} />
                  <text y={on ? 2.6 : 2.2} textAnchor="middle" className={cx('fill-white font-bold', on ? 'text-[7.5px]' : 'text-[6px]')}>
                    {index + 1}
                  </text>
                </g>
              )
            })}
          </svg>
          <figcaption className="flex flex-col gap-1 text-xs text-text-muted">
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-primary" /> This spot
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-accent" /> A sighting: tap one to find it below
            </span>
            <span>{ringLabel}</span>
          </figcaption>
        </figure>
      )}
      <ul className="flex flex-col gap-2">
        {items.map((sighting, index) => (
          <li key={sighting.url}>
            <a
              ref={(el) => {
                rows.current[index] = el
              }}
              href={sighting.url}
              target="_blank"
              rel="noopener noreferrer"
              onPointerEnter={() => setActive(index)}
              onFocus={() => setActive(index)}
              className={cx(
                'flex items-center gap-3 rounded-md border bg-surface-raised p-2 text-text no-underline transition-colors hover:border-primary',
                active === index ? 'border-primary ring-1 ring-primary' : 'border-border',
              )}
            >
              {sighting.bearing_deg != null && (
                <span
                  className={cx(
                    'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[0.65rem] font-bold text-white',
                    active === index ? 'bg-primary' : 'bg-accent',
                  )}
                >
                  {index + 1}
                </span>
              )}
              <Thumb src={sighting.photo_url} alt={sighting.name} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-semibold">{sighting.name}</span>
                  <span className="shrink-0 text-xs text-text-muted">{sighting.ago}</span>
                </span>
                <span className="truncate text-xs text-text-muted">{sighting.away}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </>
  )
}
