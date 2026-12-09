import type { CSSProperties } from 'react'
import { height, speed, type Units } from '@/lib/units'

/** What the sea looks like in wind of this speed, from the Beaufort
 * scale's sea-state descriptions. */
export function windSea(kt: number): string {
  if (kt < 4) return 'flat calm to ripples'
  if (kt < 7) return 'small wavelets, no whitecaps'
  if (kt < 11) return 'wavelets starting to break, a few whitecaps'
  if (kt < 17) return 'small waves, fairly frequent whitecaps'
  if (kt < 22) return 'moderate waves, many whitecaps, some spray'
  if (kt < 28) return 'whitecaps everywhere and blowing spray'
  if (kt < 34) return 'the sea heaps up, foam blows in streaks'
  return 'gale: high waves, long streaks of foam'
}

/** Breaking-wave height against a 6 ft angler. */
export function surfSize(ft: number): string {
  if (ft < 1) return 'ankle high or less'
  if (ft < 2) return 'knee high'
  if (ft < 3) return 'about waist high'
  if (ft < 4.5) return 'chest high'
  if (ft < 6.5) return 'about head high'
  if (ft < 9) return 'overhead'
  return 'well overhead'
}

function whitecapCount(kt: number): number {
  if (kt < 7) return 0
  if (kt < 11) return 3
  if (kt < 17) return 7
  if (kt < 22) return 12
  if (kt < 28) return 18
  return 26
}

// Fixed scatter, so the caps don't jump around between renders.
const SCATTER = Array.from({ length: 26 }, (_, i) => ({
  x: (i * 73 + 17) % 140,
  y: ((i * 37 + 11) % 50) / 50,
}))

const SAND_Y = 118
const PX_PER_FT = 8 // the angler is 6 ft = 48 px

/**
 * The comfort limits drawn: a wave breaking at the max surf height next to
 * a 6 ft angler, whitecaps on the water and a flag on the beach for the
 * max wind. Redraws as the limits change, so "4 ft" or "20 kt" becomes
 * something you can see.
 */
export function ComfortPreview({ windKt, surfFt, units }: { windKt: number | null; surfFt: number | null; units: Units }) {
  const wind = Math.max(0, windKt ?? 0)
  const surf = Math.max(0, surfFt ?? 0)
  const h = Math.min(surf, 12) * PX_PER_FT
  const crest = SAND_Y - h
  const lip = Math.max(h * 0.35, 2)
  const reach = Math.min(wind, 25) / 25
  const droop = 80 * (1 - reach)
  const caps = SCATTER.slice(0, whitecapCount(wind))
  const flagStyle = {
    '--flutter-speed': `${Math.max(0.35, 1.6 - wind / 20)}s`,
  } as CSSProperties

  return (
    <figure className="flex flex-col gap-2 rounded-md border border-border bg-bg p-3">
      <svg
        viewBox="0 0 320 124"
        className="h-auto w-full"
        role="img"
        aria-label="Your limits drawn: wave height next to an angler, and the wind on the water"
      >
        <rect x="0" y="0" width="320" height="40" className="fill-surface-raised" />
        <rect x="0" y="40" width="320" height="84" className="fill-water/25" />
        {/* far chop */}
        {[52, 66, 82, 98].map((y, i) => (
          <path
            key={y}
            d={`M0 ${y} q10 ${-1 - wind / 12} 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0`}
            className="fill-none stroke-water"
            strokeWidth={0.8 + i * 0.25}
            opacity={0.5}
          />
        ))}
        {caps.map((cap, i) => {
          const y = 44 + cap.y * 54
          const len = 3 + cap.y * 6
          return (
            <path
              key={i}
              d={`M${cap.x} ${y}h${len}`}
              className="stroke-text"
              strokeWidth={1 + cap.y}
              strokeLinecap="round"
              opacity={0.85}
            />
          )
        })}
        {wind >= 28 &&
          [58, 74, 90].map((y) => (
            <path key={y} d={`M10 ${y}h180`} className="stroke-text" strokeWidth="0.8" strokeDasharray="6 5" opacity="0.5" />
          ))}
        {/* the beach */}
        <path d={`M200 ${SAND_Y + 2} Q250 ${SAND_Y - 4} 320 ${SAND_Y - 8} V124 H200z`} className="fill-sand" />
        {/* the breaking wave */}
        {h > 0 && (
          <g className="comfort-wave">
            <path
              d={`M0 ${SAND_Y} C70 ${SAND_Y} 110 ${crest} 150 ${crest} C168 ${crest} 178 ${crest + lip * 0.5} 172 ${crest + lip} C164 ${crest + lip * 0.6} 160 ${crest + lip} 164 ${SAND_Y} H0z`}
              className="fill-water stroke-water"
            />
            <path
              d={`M150 ${crest} C168 ${crest} 178 ${crest + lip * 0.5} 172 ${crest + lip}`}
              className="fill-none stroke-text"
              strokeWidth="2"
              strokeLinecap="round"
              opacity="0.9"
            />
            <path
              d={`M162 ${SAND_Y - 1} q10 -4 22 0 q8 -3 16 1`}
              className="fill-none stroke-text"
              strokeWidth="2"
              strokeLinecap="round"
              opacity="0.8"
            />
          </g>
        )}
        {/* the angler, 6 ft */}
        <g className="fill-none stroke-text" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="228" cy={SAND_Y - 43} r="4" />
          <path
            d={`M228 ${SAND_Y - 39}v19M228 ${SAND_Y - 20}l-5 18M228 ${SAND_Y - 20}l5 18M228 ${SAND_Y - 33}l-8 8M228 ${SAND_Y - 33}l-9 -2`}
          />
          <path d={`M219 ${SAND_Y - 35}L196 ${SAND_Y - 66}`} strokeWidth="1.2" />
        </g>
        {/* a flag that stands out with the wind */}
        <path d={`M285 ${SAND_Y - 7}V${SAND_Y - 62}`} className="stroke-text-muted" strokeWidth="1.8" strokeLinecap="round" />
        <g transform={`translate(285 ${SAND_Y - 62}) rotate(${droop})`}>
          <path d="M0 0L26 4L0 9z" className={wind > 3 ? 'flag-flutter fill-accent' : 'fill-accent'} style={flagStyle} />
        </g>
      </svg>
      <figcaption className="flex flex-col gap-0.5 text-xs text-text-muted">
        <span>
          <span className="font-semibold text-text">{windKt === null ? 'No wind limit' : speed(wind, units)}</span>
          {windKt !== null && <>: {windSea(wind)}</>}
        </span>
        <span>
          <span className="font-semibold text-text">{surfFt === null ? 'No surf limit' : height(surf, units)} surf</span>
          {surfFt !== null && <>: {surfSize(surf)} on a 6 ft angler</>}
        </span>
      </figcaption>
    </figure>
  )
}
