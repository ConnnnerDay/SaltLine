'use client'

import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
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

/** Breaking-wave height against an adult standing in it. */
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
const PX_PER_FT = 8

/**
 * The comfort limits drawn: a wave breaking at the max surf height against
 * a height scale, whitecaps on the water and a flag on the beach for the
 * max wind. Redraws as the limits change, so "4 ft" or "20 kt" becomes
 * something you can see.
 */
/** Scale marks up to 12 ft: every 2 ft, or every metre. */
function ticks(units: Units): { ft: number; label: string }[] {
  if (units === 'metric') return [1, 2, 3].map((m) => ({ ft: m / 0.3048, label: `${m} m` }))
  return [2, 4, 6, 8, 10, 12].map((ft) => ({ ft, label: `${ft} ft` }))
}

const MAX_SURF_FT = 12
const MAX_WIND_KT = 25 // the flag is straight out from here on
const FLAG_X = 285
const FLAG_TOP = SAND_Y - 62

/** Surf snapped to the steps people type: half feet, or tenths of a metre. */
function snapSurf(ft: number, units: Units): number {
  const clamped = Math.min(MAX_SURF_FT, Math.max(0, ft))
  if (units === 'metric') return Math.round(clamped * 0.3048 * 10) / 10 / 0.3048
  return Math.round(clamped * 2) / 2
}

/** Wind snapped to whole knots, or whole km/h. */
function snapWind(kt: number, units: Units): number {
  const clamped = Math.min(MAX_WIND_KT, Math.max(0, kt))
  if (units === 'metric') return Math.round(clamped * 1.852) / 1.852
  return Math.round(clamped)
}

export function ComfortPreview({
  windKt,
  surfFt,
  units,
  onWindChange,
  onSurfChange,
}: {
  windKt: number | null
  surfFt: number | null
  units: Units
  /** Given, the flag can be dragged (or arrow-keyed) to set the wind limit;
   * hanging limp, or "Remove", is no limit (`null`), never 0 kt. */
  onWindChange?: (kt: number | null) => void
  /** Given, the wave can be dragged up and down to set the surf limit; flat,
   * or "Remove", is no limit (`null`), never 0 ft. */
  onSurfChange?: (ft: number | null) => void
}) {
  const svgRef = useRef<SVGSVGElement>(null)
  // A limit of 0 would flag every day, so the bottom of each drag is "no limit".
  const limit = (value: number) => (value > 0 ? value : null)
  const dragging = useRef<'surf' | 'wind' | null>(null)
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

  /** The pointer, in the drawing's own coordinates. */
  const point = (event: PointerEvent) => {
    const svg = svgRef.current
    const ctm = svg?.getScreenCTM()
    if (!svg || !ctm) return null
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse())
    return { x: p.x, y: p.y }
  }
  const apply = (event: PointerEvent, what: 'surf' | 'wind') => {
    const p = point(event)
    if (!p) return
    if (what === 'surf') onSurfChange?.(limit(snapSurf((SAND_Y - p.y) / PX_PER_FT, units)))
    else {
      // The flag swings from hanging down (calm) to straight out (25 kt).
      const angle = (Math.atan2(p.y - FLAG_TOP, p.x - FLAG_X) * 180) / Math.PI
      const swing = Math.min(80, Math.max(0, angle))
      onWindChange?.(limit(snapWind(MAX_WIND_KT * (1 - swing / 80), units)))
    }
  }
  const start = (what: 'surf' | 'wind') => (event: PointerEvent) => {
    dragging.current = what
    ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
    apply(event, what)
  }
  const move = (event: PointerEvent) => {
    if (dragging.current) apply(event, dragging.current)
  }
  const end = () => {
    dragging.current = null
  }
  const keys = (what: 'surf' | 'wind') => (event: KeyboardEvent) => {
    const step = event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    event.preventDefault()
    if (what === 'surf') onSurfChange?.(limit(snapSurf(surf + step * (units === 'metric' ? 0.1 / 0.3048 : 0.5), units)))
    else onWindChange?.(limit(snapWind(wind + step * (units === 'metric' ? 1 / 1.852 : 1), units)))
  }
  const tipAngle = (droop * Math.PI) / 180
  const tip = { x: FLAG_X + 26 * Math.cos(tipAngle), y: FLAG_TOP + 26 * Math.sin(tipAngle) }

  return (
    <figure className="flex flex-col gap-2 rounded-md border border-border bg-bg p-3">
      <svg
        ref={svgRef}
        viewBox="0 0 320 124"
        className="h-auto w-full"
        role="img"
        aria-label="Your limits drawn: wave height against a height scale, and the wind on the water"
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
        {/* a height scale beside the wave, in the angler's units */}
        <g className="text-text-muted">
          <path d={`M196 ${SAND_Y}V${SAND_Y - 12 * PX_PER_FT}`} className="stroke-current" strokeWidth="1" />
          {ticks(units).map(({ ft, label }) => (
            <g key={ft}>
              <path d={`M193 ${SAND_Y - ft * PX_PER_FT}h6`} className="stroke-current" strokeWidth="1" />
              <text x="202" y={SAND_Y - ft * PX_PER_FT + 3} className="fill-current" fontSize="8">
                {label}
              </text>
            </g>
          ))}
          {h > 0 && (
            <path d={`M150 ${crest}H196`} className="stroke-text" strokeWidth="1" strokeDasharray="3 3" opacity="0.7" />
          )}
        </g>
        {/* a flag that stands out with the wind */}
        <path d={`M285 ${SAND_Y - 7}V${SAND_Y - 62}`} className="stroke-text-muted" strokeWidth="1.8" strokeLinecap="round" />
        <g transform={`translate(285 ${SAND_Y - 62}) rotate(${droop})`}>
          <path d="M0 0L26 4L0 9z" className={wind > 3 ? 'flag-flutter fill-accent' : 'fill-accent'} style={flagStyle} />
        </g>
        {onSurfChange && (
          <g
            role="slider"
            tabIndex={0}
            aria-label="Max surf height"
            aria-valuemin={0}
            aria-valuemax={MAX_SURF_FT}
            aria-valuenow={surf}
            aria-valuetext={surfFt === null ? 'No surf limit' : height(surf, units)}
            className="cursor-ns-resize outline-none [&:focus-visible>circle]:stroke-accent"
            style={{ touchAction: 'none' }}
            onPointerDown={start('surf')}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            onKeyDown={keys('surf')}
          >
            {/* a wide invisible strip over the water, so a thumb can grab it */}
            <rect x="0" y="16" width="190" height={SAND_Y - 14} fill="transparent" />
            <circle cx="150" cy={crest} r="5" className="fill-accent stroke-text" strokeWidth="1.5" />
            <path d={`M147 ${crest - 9}l3 -3l3 3M147 ${crest + 9}l3 3l3 -3`} className="fill-none stroke-text" strokeWidth="1.2" />
          </g>
        )}
        {onWindChange && (
          <g
            role="slider"
            tabIndex={0}
            aria-label="Max wind"
            aria-valuemin={0}
            aria-valuemax={MAX_WIND_KT}
            aria-valuenow={wind}
            aria-valuetext={windKt === null ? 'No wind limit' : speed(wind, units)}
            className="cursor-grab outline-none [&:focus-visible>circle]:stroke-accent"
            style={{ touchAction: 'none' }}
            onPointerDown={start('wind')}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            onKeyDown={keys('wind')}
          >
            <rect x="240" y={FLAG_TOP - 8} width="80" height="70" fill="transparent" />
            <circle cx={tip.x} cy={tip.y} r="5" className="fill-accent stroke-text" strokeWidth="1.5" />
          </g>
        )}
      </svg>
      <figcaption className="flex flex-col gap-0.5 text-xs text-text-muted">
        {(onSurfChange || onWindChange) && (
          <span>Drag the wave up or down, and the flag out, to set your limits. All the way down is no limit.</span>
        )}
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span>
            <span className="font-semibold text-text">{windKt === null ? 'No wind limit' : speed(wind, units)}</span>
            {windKt !== null && <>: {windSea(wind)}</>}
          </span>
          {windKt !== null && onWindChange && <Remove what="wind" onClick={() => onWindChange(null)} />}
        </span>
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span>
            <span className="font-semibold text-text">{surfFt === null ? 'No surf limit' : `${height(surf, units)} surf`}</span>
            {surfFt !== null && <>: {surfSize(surf)} on an adult</>}
          </span>
          {surfFt !== null && onSurfChange && <Remove what="surf" onClick={() => onSurfChange(null)} />}
        </span>
      </figcaption>
    </figure>
  )
}

/** Clears one limit (back to "no limit"), for a value set by accident. */
function Remove({ what, onClick }: { what: 'wind' | 'surf'; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Remove your ${what} limit`}
      className="rounded font-semibold text-primary underline underline-offset-2 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
    >
      Remove
    </button>
  )
}
