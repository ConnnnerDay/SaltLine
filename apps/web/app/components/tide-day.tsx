import { height as formatHeight, type Units } from '@/lib/units'
import { cx } from './ui/cx'

type Tide = { time: string; kind: 'high' | 'low'; height_ft: number }

/** Half a tidal cycle: roughly how far apart a high and the next low are. */
const HALF_CYCLE_H = 6.21

/** Epoch ms of local midnight starting `date` (YYYY-MM-DD) in `timeZone`. */
export function localMidnight(date: string, timeZone: string): number {
  const utcMidnight = Date.parse(`${date}T00:00:00Z`)
  return utcMidnight - localHours(new Date(utcMidnight).toISOString(), date, timeZone) * 3_600_000
}

/** Hours from local midnight of `date` (YYYY-MM-DD) to `iso`, in `timeZone`. */
function localHours(iso: string, date: string, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(iso))
      .map((part) => [part.type, part.value]),
  )
  const days = (Date.UTC(+parts.year, +parts.month - 1, +parts.day) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000
  return days * 24 + Number(parts.hour) + Number(parts.minute) / 60
}

/**
 * One day's tide as a little curve: the water rising to each high and
 * falling to each low across the day, with the times under each turn and
 * a marker for now on today's card. Heights share one scale across all the
 * cards (`range`), so a bigger tide day looks bigger. The curve between
 * the turns is the usual cosine shape, an approximation; the times and
 * heights at the turns are NOAA's predictions.
 */
export function TideDay({
  tides,
  startMs,
  hours = 24,
  timeZone,
  range,
  nowMs,
  units,
}: {
  tides: Tide[]
  /** Where the curve starts (local midnight for a day card), and how many
   * hours it spans. */
  startMs: number
  hours?: number
  timeZone: string
  range: [number, number]
  nowMs: number
  units: Units
}) {
  const at = (iso: string) => (Date.parse(iso) - startMs) / 3_600_000
  if (tides.length < 2) return null
  const clock = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' })
  const shortClock = (iso: string) => clock.format(new Date(iso)).replace(/\s?([AP])M$/, (_, m: string) => m.toLowerCase())
  const turns = tides
    .map((tide) => ({ ...tide, h: at(tide.time) }))
    .sort((a, b) => a.h - b.h)
  // Carry the curve past the first and last turn to the day's edges with
  // a turn of the other kind half a cycle away, at the height that kind
  // had on this day.
  const first = turns[0]
  const last = turns[turns.length - 1]
  const lead = { h: first.h - HALF_CYCLE_H, height_ft: turns[1].height_ft }
  const tail = { h: last.h + HALF_CYCLE_H, height_ft: turns[turns.length - 2].height_ft }
  const knots = [lead, ...turns, tail]

  const level = (hour: number) => {
    for (let i = 0; i < knots.length - 1; i++) {
      const a = knots[i]
      const b = knots[i + 1]
      if (hour >= a.h && hour <= b.h) {
        const f = (hour - a.h) / (b.h - a.h)
        return a.height_ft + ((b.height_ft - a.height_ft) * (1 - Math.cos(Math.PI * f))) / 2
      }
    }
    return null
  }

  const W = 240
  const TOP = 6
  const BOTTOM = 42
  const [lo, hi] = range
  const span = Math.max(hi - lo, 0.5)
  const x = (hour: number) => (Math.min(Math.max(hour, 0), hours) / hours) * W
  const y = (feet: number) => BOTTOM - ((feet - lo) / span) * (BOTTOM - TOP)

  const points: string[] = []
  for (let hour = 0; hour <= hours; hour += 0.25) {
    const feet = level(hour)
    if (feet !== null) points.push(`${x(hour).toFixed(1)},${y(feet).toFixed(1)}`)
  }
  if (points.length < 2) return null
  const line = `M${points.join('L')}`
  const area = `${line}L${W},48L0,48Z`

  const nowHour = (nowMs - startMs) / 3_600_000
  const nowLevel = nowHour >= 0 && nowHour <= hours ? level(nowHour) : null
  const visible = turns.filter((turn) => turn.h >= 0 && turn.h <= hours)

  return (
    <figure className="flex flex-col gap-1">
      <div className="relative">
        <svg viewBox={`0 0 ${W} 48`} preserveAspectRatio="none" className="block h-12 w-full" aria-hidden="true">
          <path d={area} className="fill-tier-high/15" />
          <path d={line} fill="none" className="stroke-tier-high" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          {nowLevel !== null && (
            <line
              x1={x(nowHour)}
              x2={x(nowHour)}
              y1={0}
              y2={48}
              className="stroke-accent"
              strokeWidth={1.5}
              strokeDasharray="3 3"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {/* Dots as HTML so they stay round when the curve stretches. */}
        {visible.map((turn) => (
          <span
            key={turn.time}
            aria-hidden="true"
            className="absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-tier-high"
            style={{ left: `${(x(turn.h) / W) * 100}%`, top: `${(y(turn.height_ft) / 48) * 100}%` }}
          />
        ))}
        {nowLevel !== null && (
          <span
            aria-hidden="true"
            className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-2 ring-surface-raised"
            style={{ left: `${(x(nowHour) / W) * 100}%`, top: `${(y(nowLevel) / 48) * 100}%` }}
          />
        )}
      </div>
      {/* The turns in order, spread evenly under the curve: on a narrow
          phone card, labels pinned under each dot would collide. */}
      <figcaption className="flex justify-between gap-1 text-[11px] leading-tight tabular-nums" aria-hidden="true">
        {visible.map((turn, index) => (
          <span
            key={turn.time}
            className={cx(
              'flex flex-col whitespace-nowrap',
              index === 0 ? 'items-start' : index === visible.length - 1 ? 'items-end' : 'items-center',
            )}
          >
            <span className="font-semibold text-text">
              {turn.kind === 'high' ? 'H' : 'L'} {shortClock(turn.time)}
            </span>
            <span className="text-text-muted">{formatHeight(turn.height_ft, units)}</span>
          </span>
        ))}
      </figcaption>
      <ul className="sr-only">
        {visible.map((turn) => (
          <li key={turn.time}>
            {turn.kind === 'high' ? 'High' : 'Low'} tide {clock.format(new Date(turn.time))}, {formatHeight(turn.height_ft, units)}
          </li>
        ))}
      </ul>
    </figure>
  )
}
