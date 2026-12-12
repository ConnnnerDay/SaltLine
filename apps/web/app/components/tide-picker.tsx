'use client'

import type { KeyboardEvent } from 'react'
import { cx } from './ui/cx'

/**
 * One tide cycle drawn left to right, split into the four answers
 * (incoming, high, outgoing, low). Tap a stretch of the curve to pick it,
 * tap it again to clear. A radio group, so arrow keys move between them.
 * "Any moving water" under it picks incoming and outgoing together
 * (`moving`): many anglers want the tide running and don't mind which way.
 */
const W = 320
const MID = 46
const AMP = 26
// Phase runs from π/4 to 9π/4 across the width, so each answer gets an
// equal unbroken quarter: rising, around the top, falling, around the bottom.
const theta = (x: number) => Math.PI / 4 + (x / W) * 2 * Math.PI
const y = (x: number) => MID + AMP * Math.cos(theta(x)) // low water = bottom of the box

const ZONES: { value: string; label: string; from: number; to: number }[] = [
  { value: 'incoming', label: 'Incoming', from: 0, to: 80 },
  { value: 'high', label: 'High', from: 80, to: 160 },
  { value: 'outgoing', label: 'Outgoing', from: 160, to: 240 },
  { value: 'low', label: 'Low', from: 240, to: 320 },
]

function curve(from: number, to: number): string {
  const points: string[] = []
  for (let x = from; x <= to; x += 4) points.push(`${x} ${y(x).toFixed(1)}`)
  return `M${points.join(' L')}`
}

export function TidePicker({ value, onChange }: { value: string | null; onChange: (value: string | null) => void }) {
  const keys = (index: number) => (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (step) {
      event.preventDefault()
      const next = ZONES[(index + step + ZONES.length) % ZONES.length]
      onChange(next.value)
      ;(event.currentTarget.parentElement?.children[(index + step + ZONES.length) % ZONES.length] as HTMLElement | undefined)?.focus()
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault()
      onChange(value === ZONES[index].value ? null : ZONES[index].value)
    }
  }
  const moving = value === 'moving'
  const lit = ZONES.filter((zone) => zone.value === value || (moving && (zone.value === 'incoming' || zone.value === 'outgoing')))
  const chosen = ZONES.find((zone) => zone.value === value)
  return (
    <figure className="flex flex-col gap-1.5">
      <svg viewBox={`0 0 ${W} 96`} className="h-auto w-full select-none rounded-md border border-border bg-bg">
        {/* water under the whole curve */}
        <path d={`${curve(0, W)} L${W} 96 L0 96z`} className="fill-water/25" />
        <path d={curve(0, W)} className="fill-none stroke-water" strokeWidth="2" />
        {lit.map((zone) => (
          <g key={zone.value}>
            <rect x={zone.from} y="0" width={zone.to - zone.from} height="96" className="fill-primary/15" />
            <path d={curve(zone.from, zone.to)} className="fill-none stroke-accent" strokeWidth="4" strokeLinecap="round" />
          </g>
        ))}
        {/* arrows on the moving stretches */}
        <path d="M34 30l6 -8l6 8" className="fill-none stroke-text-muted" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M194 22l6 8l6 -8" className="fill-none stroke-text-muted" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        {ZONES.slice(1).map((zone) => (
          <path key={zone.value} d={`M${zone.from} 4V92`} className="stroke-border" strokeDasharray="2 3" />
        ))}
        <g role="radiogroup" aria-label="Preferred tide">
          {ZONES.map((zone, index) => {
            const on = zone.value === value
            const shown = lit.includes(zone)
            return (
              <g
                key={zone.value}
                role="radio"
                aria-checked={on}
                aria-label={zone.label}
                tabIndex={on || (!value && index === 0) ? 0 : -1}
                className="cursor-pointer outline-none [&:focus-visible>rect]:stroke-accent"
                onClick={() => onChange(on ? null : zone.value)}
                onKeyDown={keys(index)}
              >
                <rect x={zone.from + 1} y="1" width={zone.to - zone.from - 2} height="94" rx="4" fill="transparent" strokeWidth="2" />
                <text
                  x={(zone.from + zone.to) / 2}
                  y={zone.value === 'low' ? 18 : 88}
                  textAnchor="middle"
                  fontSize="11"
                  className={cx(shown ? 'fill-text font-semibold' : 'fill-text-muted')}
                >
                  {zone.label}
                </text>
              </g>
            )
          })}
        </g>
      </svg>
      <button
        type="button"
        aria-pressed={moving}
        onClick={() => onChange(moving ? null : 'moving')}
        className={cx(
          'w-fit rounded-full border px-3 py-1 text-sm transition-colors',
          moving ? 'border-accent bg-accent/15 font-semibold text-text' : 'border-border text-text-muted hover:text-text',
        )}
      >
        Any moving water (incoming or outgoing)
      </button>
      <figcaption className="text-xs text-text-muted">
        {moving
          ? 'Your best window goes on moving water, rising or falling, when the day has it. Tap again to clear.'
          : chosen ? `Your best window goes on the ${chosen.label.toLowerCase()} tide when the day has one. Tap it again to clear.` : 'Tap a stretch of the tide to pick it. Optional.'}
      </figcaption>
    </figure>
  )
}
