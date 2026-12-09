import { temp, type Units } from '@/lib/units'
import { cx } from './ui/cx'

export type TempRange = { min: number; idealLow: number; idealHigh: number; max: number }

/** The gauge's ends: a little past where the fish is found at all. */
function scale(range: TempRange) {
  const lo = Math.floor((range.min - 5) / 5) * 5
  const hi = Math.ceil((range.max + 5) / 5) * 5
  return { lo, hi, pct: (f: number) => ((Math.min(Math.max(f, lo), hi) - lo) / (hi - lo)) * 100 }
}

/**
 * A fish's water temperatures as a bar: the band it's found in, the
 * narrower band it's at its best in, and, when given, where the water is
 * now, so "best at 55–85°F" reads at a glance against today's 60°F.
 * `compact` is the slim one-line version for a row in a list.
 */
export function WaterGauge({
  range,
  now,
  nowLabel,
  units,
  compact = false,
}: {
  range: TempRange
  now?: number | null
  nowLabel?: string
  units: Units
  compact?: boolean
}) {
  const { lo, hi, pct } = scale(range)
  const found = { left: pct(range.min), width: pct(range.max) - pct(range.min) }
  const best = { left: pct(range.idealLow), width: pct(range.idealHigh) - pct(range.idealLow) }
  const inBest = now != null && now >= range.idealLow && now <= range.idealHigh
  const inRange = now != null && now >= range.min && now <= range.max
  const marker = now == null ? null : (
    <span
      className={cx(
        'absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface',
        compact ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5',
        inBest ? 'bg-go-text' : inRange ? 'bg-marginal-text' : 'bg-danger-text',
      )}
      style={{ left: `${pct(now)}%` }}
    />
  )
  const bar = (
    <span className={cx('relative block rounded-full bg-border', compact ? 'h-1.5' : 'h-2.5')} aria-hidden="true">
      <span className="absolute inset-y-0 rounded-full bg-tier-high/35" style={{ left: `${found.left}%`, width: `${found.width}%` }} />
      <span className="absolute inset-y-0 rounded-full bg-tier-high" style={{ left: `${best.left}%`, width: `${best.width}%` }} />
      {marker}
    </span>
  )
  if (compact) return <span className="block w-full">{bar}</span>

  return (
    <figure className="flex flex-col gap-1.5">
      {now != null && (
        <div className="relative h-5 text-xs">
          <span
            className={cx(
              'absolute top-0 whitespace-nowrap font-semibold',
              inBest ? 'text-go-text' : inRange ? 'text-marginal-text' : 'text-danger-text',
            )}
            style={{
              left: `${pct(now)}%`,
              transform: `translateX(${pct(now) < 15 ? '0' : pct(now) > 85 ? '-100%' : '-50%'})`,
            }}
          >
            {nowLabel ?? 'Now'} {temp(now, units)}
          </span>
        </div>
      )}
      {bar}
      <div className="relative h-4 text-[11px] tabular-nums text-text-muted" aria-hidden="true">
        <span className="absolute left-0">{temp(lo, units)}</span>
        <span className="absolute -translate-x-1/2 font-semibold text-text" style={{ left: `${best.left + best.width / 2}%` }}>
          Best {temp(range.idealLow, units)}–{temp(range.idealHigh, units)}
        </span>
        <span className="absolute right-0">{temp(hi, units)}</span>
      </div>
      <figcaption className="sr-only">
        Best in {temp(range.idealLow, units)} to {temp(range.idealHigh, units)} water; found in{' '}
        {temp(range.min, units)} to {temp(range.max, units)}
        {now != null && `. ${nowLabel ?? 'Now'}: ${temp(now, units)}`}.
      </figcaption>
    </figure>
  )
}
