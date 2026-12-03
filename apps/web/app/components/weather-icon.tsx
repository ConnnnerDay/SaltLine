/**
 * Animated sky icons for apps/api's sky categories
 * (`app.providers.nws.sky_category`): clear, partly, cloudy, rain, storm,
 * fog, snow, wind, unknown. Drawn in SVG and animated with CSS (the
 * `wx-*` classes in globals.css) rather than GIFs: crisp at any size,
 * themed with the palette, a few hundred bytes each, and still under
 * `prefers-reduced-motion` (globals.css stops every animation there).
 * Decorative (`aria-hidden`); the forecast text ("Mostly Sunny") always
 * sits beside them.
 */

const CLOUD_PATH = 'M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z'
const HIGH_CLOUD_PATH = 'M7 15h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 6.5 4.3 4.3 0 0 0 7 15z'

function Sun({ cx = 12, cy = 12, r = 4, rays = 8 }: { cx?: number; cy?: number; r?: number; rays?: number }) {
  return (
    <g className="text-amber">
      <g className="wx-spin" style={{ transformOrigin: `${cx}px ${cy}px` }}>
        <path
          d={[...Array(8)]
            .map((_, i) => {
              const a = (i * Math.PI) / 4
              const x1 = cx + Math.cos(a) * (r + 2.2)
              const y1 = cy + Math.sin(a) * (r + 2.2)
              const x2 = cx + Math.cos(a) * (r + rays / 2.6)
              const y2 = cy + Math.sin(a) * (r + rays / 2.6)
              return `M${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}`
            })
            .join('')}
        />
      </g>
      <circle cx={cx} cy={cy} r={r} fill="currentColor" fillOpacity={0.25} />
    </g>
  )
}

function Cloud({ d = CLOUD_PATH, drift = true }: { d?: string; drift?: boolean }) {
  return (
    <g className={drift ? 'wx-drift' : undefined}>
      <path d={d} className="text-text-muted" fill="var(--color-surface-raised)" />
    </g>
  )
}

const ICONS: Record<string, React.ReactNode> = {
  clear: <Sun />,
  partly: (
    <>
      <Sun cx={8.5} cy={8.5} r={3.2} rays={6} />
      <Cloud d="M9 20h8.5a3.5 3.5 0 0 0 .4-7A5 5 0 0 0 8.2 13 3.6 3.6 0 0 0 9 20z" />
    </>
  ),
  cloudy: (
    <>
      <g className="wx-drift-slow" opacity={0.6}>
        <path d="M13 11h6a2.6 2.6 0 0 0 .3-5.2A3.9 3.9 0 0 0 12.4 5 2.8 2.8 0 0 0 13 11z" className="text-text-muted" />
      </g>
      <Cloud />
    </>
  ),
  rain: (
    <>
      <Cloud d={HIGH_CLOUD_PATH} drift={false} />
      <g className="text-rain">
        <path className="wx-drop" d="M8 18l-1 3" />
        <path className="wx-drop wx-delay-1" d="M12 18l-1 3" />
        <path className="wx-drop wx-delay-2" d="M16 18l-1 3" />
      </g>
    </>
  ),
  storm: (
    <>
      <Cloud d={HIGH_CLOUD_PATH} drift={false} />
      <path className="wx-flash text-amber" d="M12.5 15l-2.5 4h3l-2 4" fill="none" />
      <g className="text-rain">
        <path className="wx-drop wx-delay-1" d="M7.5 17l-.8 2.4" />
        <path className="wx-drop wx-delay-2" d="M17 17l-.8 2.4" />
      </g>
    </>
  ),
  fog: (
    <>
      <Cloud d="M7 12h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 3.5 4.3 4.3 0 0 0 7 12z" drift={false} />
      <g className="text-text-muted">
        <path className="wx-fog" d="M4 16h16" />
        <path className="wx-fog wx-delay-2" d="M6 20h12" />
      </g>
    </>
  ),
  snow: (
    <>
      <Cloud d={HIGH_CLOUD_PATH} drift={false} />
      <g className="text-text">
        <path className="wx-flake" d="M8 19h.01" />
        <path className="wx-flake wx-delay-1" d="M12 21h.01" />
        <path className="wx-flake wx-delay-2" d="M16 19h.01" />
      </g>
    </>
  ),
  wind: (
    <g className="text-text-muted">
      <path className="wx-gust" d="M3 8h11a3 3 0 1 0-3-3" />
      <path className="wx-gust wx-delay-1" d="M3 12h16a3 3 0 1 1-3 3" />
      <path className="wx-gust wx-delay-2" d="M3 16h8" />
    </g>
  ),
  unknown: <Cloud />,
}

export function WeatherIcon({ sky, className = 'h-6 w-6' }: { sky: string | null | undefined; className?: string }) {
  const key = sky && ICONS[sky] ? sky : 'unknown'
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`${className} shrink-0 overflow-visible`}
    >
      {ICONS[key]}
    </svg>
  )
}
