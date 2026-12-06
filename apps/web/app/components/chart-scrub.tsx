'use client'

import { useState, type ReactNode } from 'react'

export type ScrubPoint = {
  /** Position in percent of the wrapper box. */
  x: number
  y: number
  /** "3:15 PM" */
  label: string
  /** "2.4 ft" */
  value: string
}

/**
 * Hover (or drag a finger) across a line chart to read it: a guide line,
 * a dot riding the line and a small readout follow the pointer, snapped
 * to the nearest sample. Purely a visual aid, like the chart itself
 * (`aria-hidden`); the same numbers are in text next to every chart
 * that uses this.
 */
export function ChartScrub({
  points,
  children,
  className,
  dotClassName = 'bg-primary',
}: {
  points: ScrubPoint[]
  children: ReactNode
  className?: string
  dotClassName?: string
}) {
  const [picked, setPicked] = useState<ScrubPoint | null>(null)

  function pick(event: React.PointerEvent<HTMLDivElement>) {
    if (points.length === 0) return
    const box = event.currentTarget.getBoundingClientRect()
    const x = ((event.clientX - box.left) / box.width) * 100
    let best = points[0]
    for (const point of points) {
      if (Math.abs(point.x - x) < Math.abs(best.x - x)) best = point
    }
    setPicked(best)
  }

  return (
    <div
      aria-hidden="true"
      className={`relative cursor-crosshair touch-pan-y select-none ${className ?? ''}`}
      onPointerMove={pick}
      onPointerDown={pick}
      onPointerLeave={() => setPicked(null)}
    >
      {children}
      {picked && (
        <>
          <span
            className="pointer-events-none absolute inset-y-0 w-px bg-text/30"
            style={{ left: `${picked.x}%` }}
          />
          <span
            className={`pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface ${dotClassName}`}
            style={{ left: `${picked.x}%`, top: `${picked.y}%` }}
          />
          <span
            className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-md border border-border bg-surface px-2 py-1 text-xs shadow-card tabular-nums"
            style={
              picked.x > 70
                ? { right: `${100 - picked.x}%`, marginRight: '0.5rem' }
                : { left: `${picked.x}%`, marginLeft: '0.5rem' }
            }
          >
            <span className="font-bold text-text">{picked.value}</span>{' '}
            <span className="text-text-muted">{picked.label}</span>
          </span>
        </>
      )}
    </div>
  )
}
