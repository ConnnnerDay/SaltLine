/**
 * Animated sky icons for apps/api's sky categories
 * (`app.providers.nws.sky_category`): clear, partly, cloudy, rain, storm,
 * fog, snow, wind, unknown. Drawn in SVG and animated with CSS (the
 * `wx-*` classes in globals.css) rather than GIFs: crisp at any size,
 * themed with the palette, a few hundred bytes each, and still under
 * reduced motion (the `wx-*` loops only run with no motion preference).
 *
 * Each one is a little piece of coast, not a stock weather glyph: the
 * weather over a patch of water, seen from the beach or the pier. The sun
 * glints on the water, rain rings the surface where it lands, fog swallows
 * the pier's pilings, wind stands a pennant out and raises whitecaps, and
 * a clear night has a moon with its path on the water. Motion is far
 * enough to read at a glance, at an unhurried pace: ambient, never twitchy.
 * Decorative (`aria-hidden`); the forecast text ("Mostly Sunny") always
 * sits beside them.
 */

import type { CSSProperties, ReactNode } from 'react'

/** The water: a lens of sea with two swells rolling across it. */
function Sea({ rough = false }: { rough?: boolean }) {
  // Choppy water for wind and storms: short, steep crests.
  const front = rough
    ? 'M4 40.5l3-2.5 3 2.5 3-2.5 3 2.5 3-2.5 3 2.5 3-2.5 3 2.5 3-2.5 3 2.5 3-2.5 3 2.5 3-2.5'
    : 'M4 40c3.3 0 3.3-2 6.6-2s3.3 2 6.6 2 3.3-2 6.6-2 3.3 2 6.6 2 3.3-2 6.6-2 3.3 2 6.6 2'
  return (
    <g className="text-rain">
      <path d="M2 36.5Q24 34 46 36.5V44Q24 47.5 2 44z" fill="currentColor" fillOpacity={0.14} stroke="none" />
      <path className="wx-swell" d={front} strokeWidth={2} />
      <path className="wx-swell-back" d="M9 44.5c2.6 0 2.6-1.5 5.2-1.5s2.6 1.5 5.2 1.5 2.6-1.5 5.2-1.5 2.6 1.5 5.2 1.5 2.6-1.5 5.2-1.5" strokeWidth={1.6} opacity={0.55} />
    </g>
  )
}

/** Light on the water under the sun or moon: short dashes that shimmer. */
function Glint({ x, className = 'text-amber' }: { x: number; className?: string }) {
  return (
    <g className={className} strokeWidth={1.8}>
      <path className="wx-glint" d={`M${x - 4} 37.5h8`} />
      <path className="wx-glint" style={{ animationDelay: '1.1s' }} d={`M${x - 2.5} 41h5`} />
      <path className="wx-glint" style={{ animationDelay: '2.2s' }} d={`M${x - 1.5} 44h3`} />
    </g>
  )
}

function Sun({ cx = 24, cy = 18, r = 7 }: { cx?: number; cy?: number; r?: number }) {
  const rays = [...Array(8)]
    .map((_, i) => {
      const a = (i * Math.PI) / 4
      const x1 = cx + Math.cos(a) * (r + 3.5)
      const y1 = cy + Math.sin(a) * (r + 3.5)
      const x2 = cx + Math.cos(a) * (r + 6.5)
      const y2 = cy + Math.sin(a) * (r + 6.5)
      return `M${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}`
    })
    .join('')
  const origin: CSSProperties = { transformOrigin: `${cx}px ${cy}px` }
  return (
    <g className="text-amber">
      <circle className="wx-glow" style={origin} cx={cx} cy={cy} r={r + 4} fill="currentColor" stroke="none" opacity={0.18} />
      <g className="wx-spin" style={origin}>
        <path d={rays} strokeWidth={2.4} />
      </g>
      <circle cx={cx} cy={cy} r={r} fill="currentColor" fillOpacity={0.35} strokeWidth={2.2} />
    </g>
  )
}

/** A crescent moon with two stars that twinkle. */
function Moon() {
  return (
    <>
      <path
        className="text-amber"
        d="M27.5 8.5a9.5 9.5 0 1 0 6.8 16.2A8 8 0 0 1 27.5 8.5z"
        fill="currentColor"
        fillOpacity={0.3}
        strokeWidth={2.2}
      />
      <g className="text-text" fill="currentColor" stroke="none">
        <circle className="wx-twinkle" cx={10} cy={10} r={1.3} />
        <circle className="wx-twinkle" style={{ animationDelay: '1.8s' }} cx={39} cy={7} r={1.1} />
        <circle className="wx-twinkle" style={{ animationDelay: '3.1s' }} cx={41} cy={22} r={0.9} />
      </g>
    </>
  )
}

const CLOUD = 'M14 28h20a7.5 7.5 0 0 0 1-14.9A11 11 0 0 0 12.4 12.2 7.9 7.9 0 0 0 14 28z'

function Cloud({ d = CLOUD, className = 'wx-drift', dark = false }: { d?: string; className?: string; dark?: boolean }) {
  // Every cloud path starts on its flat base ("M14 28h20"): a sea-breeze
  // cumulus, shaded along the underside like the real thing.
  const [, x, y, w] = d.match(/^M([\d.]+) ([\d.]+)h([\d.]+)/)!.map(Number)
  return (
    <g className={className}>
      <path
        d={d}
        className="text-text-muted"
        fill={dark ? 'var(--color-border)' : 'var(--color-surface-raised)'}
        strokeWidth={2}
      />
      <path
        d={`M${x + 0.5} ${y - 1.9}h${w + 1}`}
        className="text-text-muted"
        strokeWidth={2.6}
        opacity={dark ? 0.45 : 0.2}
      />
    </g>
  )
}

/** A gull gliding past, tipping its wings now and then. */
function Gull({ x, y }: { x: number; y: number }) {
  return (
    <g className="wx-glide" style={{ transformOrigin: `${x}px ${y}px` }}>
      <path className="text-text" d={`M${x - 4.5} ${y}q2.2-2.6 4.5 0q2.3-2.6 4.5 0`} strokeWidth={1.6} />
    </g>
  )
}

/** A small sailboat riding the swell. */
function Sailboat({ x }: { x: number }) {
  return (
    <g className="wx-bob text-text-muted" style={{ transformOrigin: `${x}px 38px` }}>
      <path d={`M${x} 37V27.5l5.5 8z`} fill="var(--color-surface-raised)" strokeWidth={1.5} />
      <path d={`M${x - 0.8} 29l-3.6 7h3.6`} fill="var(--color-surface-raised)" strokeWidth={1.3} />
      <path d={`M${x - 5.5} 37.5h11.5l-2.2 2.6h-7.2z`} fill="currentColor" strokeWidth={1.4} />
    </g>
  )
}

/** A red channel marker rocking on the water. */
function Buoy({ x }: { x: number }) {
  return (
    <g className="wx-bob" style={{ transformOrigin: `${x}px 39px`, animationDelay: '-1.5s' }}>
      <path d={`M${x} 27.5v3`} className="text-text-muted" strokeWidth={1.4} />
      <path
        d={`M${x - 3} 39l1-8.5h4l1 8.5z`}
        fill="var(--color-accent)"
        stroke="var(--color-accent)"
        strokeWidth={1.4}
      />
      <circle className="wx-twinkle" cx={x} cy={27} r={1.3} fill="var(--color-accent)" stroke="none" />
    </g>
  )
}

/** Rain falling into the sea, each drop ringing the surface where it lands. */
function Rain({ xs }: { xs: number[] }) {
  return (
    <g className="text-rain">
      {xs.map((x, i) => {
        const delay = { animationDelay: `${(i * 0.37).toFixed(2)}s` }
        return (
          <g key={x}>
            <path className="wx-drop" style={delay} d={`M${x} ${28 + (i % 3) * 1.5}l-1 4.5`} strokeWidth={2.2} />
            <ellipse
              className="wx-ring"
              style={{ ...delay, transformOrigin: `${x - 1.5}px 38.5px` }}
              cx={x - 1.5}
              cy={38.5}
              rx={3.2}
              ry={1.1}
              strokeWidth={1.4}
            />
          </g>
        )
      })}
    </g>
  )
}

/** A fishing pier running out from the left: deck, railing and pilings
 * standing in the water. */
function Pier() {
  return (
    <g className="text-text-muted">
      <path d="M0 27h38" strokeWidth={2.6} />
      <path d="M0 20h36M5 20v7M14 20v7M23 20v7M32 20v7" strokeWidth={1.5} />
      <path d="M8 27v16M20 27v16M32 27v16" strokeWidth={2.4} />
      {/* A rod leaning on the rail, line out to the water. */}
      <path d="M30 20l9-12" strokeWidth={1.4} />
      <path d="M39 8q4 10 3 29" strokeWidth={0.8} opacity={0.7} />
    </g>
  )
}

/** Fog banks sliding across: soft grey bars that wash out the pier. */
function FogBanks() {
  return (
    <g className="text-text-muted" strokeWidth={5.5}>
      <path className="wx-fog" d="M4 14h26" opacity={0.28} />
      <path className="wx-fog-back" d="M14 23.5h32" opacity={0.32} />
      <path className="wx-fog" style={{ animationDelay: '-5s' }} d="M2 33h30" opacity={0.28} />
    </g>
  )
}

const ICONS: Record<string, ReactNode> = {
  clear: (
    <>
      <Sun />
      <Gull x={38} y={9} />
      <Sea />
      <Glint x={24} />
    </>
  ),
  partly: (
    <>
      <Sun cx={15} cy={14} r={5.5} />
      <Cloud d="M20 26h16a6.8 6.8 0 0 0 .9-13.5A9.8 9.8 0 0 0 18.4 12 7 7 0 0 0 20 26z" />
      <Sea />
      <Glint x={14} />
      <Sailboat x={33} />
    </>
  ),
  cloudy: (
    <>
      <Cloud d="M27 18h11a5 5 0 0 0 .6-10A7.3 7.3 0 0 0 25.7 7.2 5.4 5.4 0 0 0 27 18z" className="wx-drift-back opacity-60" />
      <Cloud />
      <Sea />
      <Buoy x={36} />
    </>
  ),
  rain: (
    <>
      <Cloud d="M14 25h20a7.5 7.5 0 0 0 1-14.9A11 11 0 0 0 12.4 9.2 7.9 7.9 0 0 0 14 25z" className="" />
      <Sea />
      <Rain xs={[14, 27, 20, 33, 24]} />
    </>
  ),
  storm: (
    <>
      <Cloud d="M14 23h20a7.5 7.5 0 0 0 1-14.9A11 11 0 0 0 12.4 7.2 7.9 7.9 0 0 0 14 23z" className="" dark />
      <Sea rough />
      {/* The bolt reaches the water, and the sea lights up with it. */}
      <path className="wx-flash text-amber" d="M25 24l-4.5 7h4.5l-3 7" strokeWidth={2.4} />
      <Rain xs={[14, 34, 31]} />
    </>
  ),
  fog: (
    <>
      <Pier />
      <Sea />
      <FogBanks />
    </>
  ),
  snow: (
    <>
      <Cloud d="M14 25h20a7.5 7.5 0 0 0 1-14.9A11 11 0 0 0 12.4 9.2 7.9 7.9 0 0 0 14 25z" className="" />
      <Sea />
      <g className="text-text" fill="currentColor" stroke="none">
        {[15, 26, 33, 20, 29, 12, 36].map((x, i) => (
          <circle
            key={x}
            className="wx-flake"
            style={{ animationDelay: `${(i * 0.8).toFixed(1)}s` }}
            cx={x}
            cy={27 + (i % 3) * 2.5}
            r={1.9}
          />
        ))}
      </g>
    </>
  ),
  wind: (
    <>
      {/* A pennant on a pole, stood straight out and snapping. */}
      <g className="text-text-muted">
        <path d="M9 36V6" strokeWidth={2.2} />
        <path className="wx-flag" d="M10 7.5L31 11.5 10 16.5z" fill="var(--color-accent)" stroke="var(--color-accent)" strokeWidth={1.4} />
      </g>
      <g className="text-text-muted" strokeWidth={2}>
        <path className="wx-gust" pathLength={1} d="M18 22h18a3.5 3.5 0 1 0-3.5-3.5" />
        <path className="wx-gust" style={{ animationDelay: '1.2s' }} pathLength={1} d="M14 29h26a3.5 3.5 0 1 1-3.5 3.5" />
      </g>
      <Sea rough />
    </>
  ),
  unknown: (
    <>
      <Cloud />
      <Sea />
    </>
  ),
}

/** A clear night: the moon and its path on the water instead of the sun. */
const CLEAR_NIGHT = (
  <>
    <Moon />
    <Sea />
    <Glint x={24} className="text-text-muted" />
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
      viewBox="0 0 48 48"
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
