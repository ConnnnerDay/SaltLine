'use client'

import { useState } from 'react'
import { temp, type Units } from '@/lib/units'
import { WaterGauge, type TempRange } from './water-gauge'
import { cx } from './ui/cx'

/**
 * "What they're doing", tried out: drag the water temperature along the
 * fish's gauge and read where that puts it (best water, workable, or out
 * of its range) with the warm- or cool-water notes for that side.
 */
export function WaterExplorer({
  range,
  units,
  warm,
  cool,
  start,
  startLabel,
}: {
  range: TempRange
  units: Units
  /** Already in the reader's units. */
  warm: string
  cool: string
  /** Where to start: today's water at the home spot when known. */
  start?: number | null
  startLabel?: string
}) {
  const mid = (range.idealLow + range.idealHigh) / 2
  const [f, setF] = useState(start ?? Math.round(mid))
  const moved = start == null || f !== start
  const zone =
    f < range.min
      ? { tone: 'danger', title: 'Colder than they’re found in', detail: `They’re found in ${temp(range.min, units)}–${temp(range.max, units)} water.` }
      : f > range.max
        ? { tone: 'danger', title: 'Warmer than they’re found in', detail: `They’re found in ${temp(range.min, units)}–${temp(range.max, units)} water.` }
        : f >= range.idealLow && f <= range.idealHigh
          ? { tone: 'go', title: 'Their best water', detail: `Inside their best ${temp(range.idealLow, units)}–${temp(range.idealHigh, units)}.` }
          : f < range.idealLow
            ? { tone: 'marginal', title: 'In their range, cooler than their best', detail: `Their best is ${temp(range.idealLow, units)}–${temp(range.idealHigh, units)}.` }
            : { tone: 'marginal', title: 'In their range, warmer than their best', detail: `Their best is ${temp(range.idealLow, units)}–${temp(range.idealHigh, units)}.` }
  const notes = f >= mid ? { label: 'Warm water', text: warm } : { label: 'Cool water', text: cool }
  return (
    <div className="flex flex-col gap-3">
      <WaterGauge range={range} units={units} now={f} nowLabel={moved ? 'At' : (startLabel ?? 'Now')} onChange={setF} />
      <p className="-mt-1 text-xs text-text-muted">Drag the dot to see how they act at other water temperatures.</p>
      <div
        role="status"
        className={cx(
          'flex flex-col gap-0.5 rounded-md border px-3 py-2',
          zone.tone === 'go' && 'border-go-border bg-go-bg text-go-text',
          zone.tone === 'marginal' && 'border-marginal-border bg-marginal-bg text-marginal-text',
          zone.tone === 'danger' && 'border-nogo-border bg-nogo-bg text-nogo-text',
        )}
      >
        <span className="text-sm font-bold">
          {temp(f, units)}: {zone.title}
        </span>
        <span className="text-xs">{zone.detail}</span>
      </div>
      <p className="text-sm leading-relaxed text-text">
        <span className="font-semibold">{notes.label}: </span>
        {notes.text}
      </p>
    </div>
  )
}
