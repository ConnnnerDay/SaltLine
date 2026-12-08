/**
 * Animated sky icons for apps/api's sky categories
 * (`app.providers.nws.sky_category`): clear, partly, cloudy, rain, storm,
 * fog, snow, wind, unknown. Drawn in SVG and animated with CSS (the
 * `wx-*` classes in globals.css) rather than GIFs: crisp at any size,
 * themed with the palette, a few hundred bytes each, and still under
 * `prefers-reduced-motion` (globals.css stops every animation there).
 *
 * Drawn on a 48-unit canvas as filled little scenes, and moved far enough
 * to read as weather at a glance (rain falls the height of the drop, clouds
 * drift a few units) at an unhurried pace: ambient, never twitchy.
 * Decorative (`aria-hidden`); the forecast text ("Mostly Sunny") always
 * sits beside them.
 */

// A cloud filling the lower middle of the canvas, and one riding higher
// (with rain, snow or fog under it).
const CLOUD = 'M14 38h21a8.5 8.5 0 0 0 1.2-16.9A12.5 12.5 0 0 0 12.2 20 9 9 0 0 0 14 38z'
const HIGH_CLOUD = 'M14 30h21a8.5 8.5 0 0 0 1.2-16.9A12.5 12.5 0 0 0 12.2 12 9 9 0 0 0 14 30z'

function Sun({ cx = 24, cy = 24, r = 8 }: { cx?: number; cy?: number; r?: number }) {
  const rays = [...Array(8)]
    .map((_, i) => {
      const a = (i * Math.PI) / 4
      const x1 = cx + Math.cos(a) * (r + 4)
      const y1 = cy + Math.sin(a) * (r + 4)
      const x2 = cx + Math.cos(a) * (r + 8)
      const y2 = cy + Math.sin(a) * (r + 8)
      return `M${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}`
    })
    .join('')
  const origin = { transformOrigin: `${cx}px ${cy}px` }
  return (
    <g className="text-amber">
      <circle className="wx-glow" style={origin} cx={cx} cy={cy} r={r + 5} fill="currentColor" stroke="none" opacity={0.18} />
      <g className="wx-spin" style={origin}>
        <path d={rays} strokeWidth={2.6} />
      </g>
      <circle cx={cx} cy={cy} r={r} fill="currentColor" fillOpacity={0.35} strokeWidth={2.4} />
    </g>
  )
}

function Cloud({ d = CLOUD, className = 'wx-drift' }: { d?: string; className?: string }) {
  return (
    <g className={className}>
      <path d={d} className="text-text-muted" fill="var(--color-surface-raised)" strokeWidth={2.4} />
    </g>
  )
}

/** Rain streaks falling from under a high cloud, one after another. */
function Rain({ xs, from = 31 }: { xs: number[]; from?: number }) {
  return (
    <g className="text-rain" strokeWidth={2.4}>
      {xs.map((x, i) => (
        <path key={x} className="wx-drop" style={{ animationDelay: `${(i * 0.5).toFixed(2)}s` }} d={`M${x} ${from + (i % 2) * 5}l-1.5 5`} />
      ))}
    </g>
  )
}

const ICONS: Record<string, React.ReactNode> = {
  clear: <Sun />,
  partly: (
    <>
      <Sun cx={17} cy={17} r={6.5} />
      <Cloud d="M18 40h17a7.5 7.5 0 0 0 1-14.9A10.5 10.5 0 0 0 16.3 25 7.6 7.6 0 0 0 18 40z" />
    </>
  ),
  cloudy: (
    <>
      <Cloud
        d="M27 23h12a5.5 5.5 0 0 0 .6-11A8 8 0 0 0 25.6 11 5.9 5.9 0 0 0 27 23z"
        className="wx-drift-back opacity-60"
      />
      <Cloud />
    </>
  ),
  rain: (
    <>
      <Cloud d={HIGH_CLOUD} className="" />
      <Rain xs={[15, 19.5, 24, 28.5, 33]} />
    </>
  ),
  storm: (
    <>
      <Cloud d={HIGH_CLOUD} className="" />
      <path
        className="wx-flash text-amber"
        d="M25.5 30l-5 8h5l-3.5 8"
        fill="none"
        strokeWidth={2.6}
      />
      <Rain xs={[14, 33, 18]} />
    </>
  ),
  fog: (
    <>
      <Cloud d="M14 26h21a8.5 8.5 0 0 0 1.2-16.9A12.5 12.5 0 0 0 12.2 8 9 9 0 0 0 14 26z" className="" />
      <g className="text-text-muted" strokeWidth={2.6}>
        <path className="wx-fog" d="M7 32h30" />
        <path className="wx-fog-back" d="M12 38h30" />
        <path className="wx-fog" style={{ animationDelay: '-4s' }} d="M9 44h24" />
      </g>
    </>
  ),
  snow: (
    <>
      <Cloud d={HIGH_CLOUD} className="" />
      <g className="text-text" fill="currentColor" stroke="none">
        {[15, 24, 33, 19.5, 28.5, 12, 36].map((x, i) => (
          <circle
            key={x}
            className="wx-flake"
            style={{ animationDelay: `${(i * 0.8).toFixed(1)}s` }}
            cx={x}
            cy={32 + (i % 3) * 4.5}
            r={2.1}
          />
        ))}
      </g>
    </>
  ),
  wind: (
    <g className="text-text-muted" strokeWidth={2.6}>
      <path className="wx-gust" pathLength={1} d="M5 17h22a5 5 0 1 0-5-5" />
      <path className="wx-gust" style={{ animationDelay: '0.9s' }} pathLength={1} d="M5 25h31a5 5 0 1 1-5 5" />
      <path className="wx-gust" style={{ animationDelay: '1.8s' }} pathLength={1} d="M5 33h16" />
    </g>
  ),
  unknown: <Cloud />,
}

export function WeatherIcon({ sky, className = 'h-8 w-8' }: { sky: string | null | undefined; className?: string }) {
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
      {ICONS[key]}
    </svg>
  )
}
