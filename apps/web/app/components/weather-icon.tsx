/**
 * Animated sky icons for apps/api's sky categories
 * (`app.providers.nws.sky_category`): clear, partly, cloudy, rain, storm,
 * fog, snow, wind, unknown.
 *
 * Built on the Lucide grid (the same icon family as the setup and
 * profile choices), so the weather reads as part of one set: a clean
 * line glyph, colored by part (amber sun, blue rain) and moved by CSS
 * (the `wx-*` classes in globals.css). One swell rolls under each, since
 * this is weather over water. Cloud and sun outlines come from Lucide
 * (ISC); the falling rain, snow, fog, gusts and the swell are ours.
 *
 * The shapes are Lucide's 24-unit outlines drawn at twice the size on a
 * 48-unit canvas (`<Lu>`), so the motion keyframes, which are written in
 * canvas units, move every part by the same amount. Still under reduced
 * motion. Decorative (`aria-hidden`): the forecast text ("Mostly Sunny")
 * always sits beside them.
 */

import type { CSSProperties, ReactNode } from 'react'

/** A Lucide outline (24-unit grid) at canvas scale. */
function Lu({ children, dx = 0, dy = 0 }: { children: ReactNode; dx?: number; dy?: number }) {
  return (
    <g transform={`translate(${dx} ${dy}) scale(2)`} strokeWidth={1.75}>
      {children}
    </g>
  )
}

/** The swell under every icon. Choppy for wind and storms. */
function Swell({ rough = false }: { rough?: boolean }) {
  const d = rough
    ? 'M3 52l3.5-3 3.5 3 3.5-3 3.5 3 3.5-3 3.5 3 3.5-3 3.5 3 3.5-3 3.5 3 3.5-3 3.5 3'
    : 'M3 51c3.5-2.8 7-2.8 10.5 0s7 2.8 10.5 0 7-2.8 10.5 0 7 2.8 10.5 0'
  return <path className="wx-swell text-rain" d={d} strokeWidth={3} opacity={0.75} />
}

const CLOUD = 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9'
/** The same cloud, open underneath for what falls out of it. */
const CLOUD_OPEN = 'M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242'

function Cloud({ open = false, dark = false, dy = 0 }: { open?: boolean; dark?: boolean; dy?: number }) {
  return (
    <g className={`wx-drift ${dark ? 'text-text-muted' : 'text-text'}`}>
      <Lu dy={dy}>
        <path d={open ? CLOUD_OPEN : CLOUD} fill="var(--color-surface-raised)" fillOpacity={open ? 0 : 0.9} />
      </Lu>
    </g>
  )
}

function Sun() {
  const origin: CSSProperties = { transformOrigin: '24px 22px' }
  return (
    <g className="text-amber">
      <circle cx={24} cy={22} r={8} fill="currentColor" fillOpacity={0.22} strokeWidth={3.5} />
      <g className="wx-spin" style={origin}>
        <Lu dy={-2}>
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </Lu>
      </g>
    </g>
  )
}

/** Drops falling from under the cloud, one after another. */
function Rain({ xs, y = 32 }: { xs: number[]; y?: number }) {
  return (
    <g className="text-rain" strokeWidth={3.5}>
      {xs.map((x, i) => (
        <path key={x} className="wx-drop" style={{ animationDelay: `${(i * 0.45).toFixed(2)}s` }} d={`M${x} ${y + (i % 2) * 3}v5`} />
      ))}
    </g>
  )
}

const ICONS: Record<string, ReactNode> = {
  clear: (
    <>
      <Sun />
      <Swell />
    </>
  ),
  partly: (
    <>
      <g className="text-amber">
        <Lu>
          <path d="M12 2v2M4.93 4.93l1.41 1.41M20 12h2M19.07 4.93l-1.41 1.41" />
          <path d="M15.947 12.65a4 4 0 0 0-5.925-4.128" fill="currentColor" fillOpacity={0.22} />
        </Lu>
      </g>
      <g className="wx-drift text-text">
        <Lu>
          <path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6" fill="var(--color-surface-raised)" />
        </Lu>
      </g>
      <Swell />
    </>
  ),
  cloudy: (
    <>
      <g className="wx-drift-back text-text-muted">
        <Lu dy={-2}>
          <path d="M21.832 9A3 3 0 0 0 19 7h-2.207a5.5 5.5 0 0 0-10.72.61" />
        </Lu>
      </g>
      <g className="wx-drift text-text">
        <Lu dy={-2}>
          <path d="M17.5 12a1 1 0 1 1 0 9H9.006a7 7 0 1 1 6.702-9z" fill="var(--color-surface-raised)" />
        </Lu>
      </g>
      <Swell />
    </>
  ),
  rain: (
    <>
      <Cloud open dy={-2} />
      <Rain xs={[16, 24, 32]} />
      <Swell />
    </>
  ),
  storm: (
    <>
      <Cloud open dark dy={-2} />
      <g className="wx-flash text-amber">
        <Lu dy={-2}>
          <path d="m13 12-3 5h4l-3 5" />
        </Lu>
      </g>
      <Rain xs={[13, 35]} />
      <Swell rough />
    </>
  ),
  fog: (
    <g className="text-text-muted" strokeWidth={4}>
      <path className="wx-fog" d="M12 9h22" opacity={0.55} />
      <path className="wx-fog-back" d="M6 18h34" opacity={0.8} />
      <path className="wx-fog" style={{ animationDelay: '-4s' }} d="M12 27h30" />
      <path className="wx-fog-back" style={{ animationDelay: '-6s' }} d="M5 36h28" opacity={0.8} />
      <path className="wx-fog" style={{ animationDelay: '-2s' }} d="M13 45h28" opacity={0.55} />
    </g>
  ),
  snow: (
    <>
      <Cloud open dy={-2} />
      <g className="text-text" strokeWidth={4.5}>
        {[16, 24, 32].map((x, i) => (
          <path key={x} className="wx-flake" style={{ animationDelay: `${(i * 1.7).toFixed(1)}s` }} d={`M${x} 31h.02`} />
        ))}
      </g>
      <Swell />
    </>
  ),
  wind: (
    <>
      <g className="text-text">
        <Lu dy={-3}>
          <path className="wx-gust" pathLength={1} strokeDasharray="1" d="M2 8h9a2 2 0 1 0-1.2-3.6" />
          <path className="wx-gust" pathLength={1} strokeDasharray="1" style={{ animationDelay: '0.6s' }} d="M2 12h17.5a2.5 2.5 0 1 0-2-4" />
          <path className="wx-gust" pathLength={1} strokeDasharray="1" style={{ animationDelay: '1.2s' }} d="M2 16h12a2 2 0 1 1-1.2 3.6" />
        </Lu>
      </g>
      <Swell rough />
    </>
  ),
  unknown: (
    <>
      <Cloud dark />
      <Swell />
    </>
  ),
}

const CLEAR_NIGHT = (
  <>
    <g className="text-amber">
      <Lu dy={-3}>
        <path
          d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"
          fill="currentColor"
          fillOpacity={0.22}
        />
      </Lu>
    </g>
    <g className="text-text-muted" strokeWidth={3.5}>
      <path className="wx-twinkle" d="M37 8h.02" />
      <path className="wx-twinkle" style={{ animationDelay: '1.5s' }} d="M42 17h.02" />
    </g>
    <Swell />
  </>
)

export function WeatherIcon({
  sky,
  night = false,
  className = 'h-8 w-8',
}: {
  sky: string | null | undefined
  /** It's dark now: a clear sky gets the moon. */
  night?: boolean
  className?: string
}) {
  const key = sky && ICONS[sky] ? sky : 'unknown'
  return (
    <svg
      viewBox="0 0 48 56"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`${className} shrink-0 overflow-visible`}
    >
      {night && key === 'clear' ? CLEAR_NIGHT : ICONS[key]}
    </svg>
  )
}
