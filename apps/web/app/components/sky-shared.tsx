import { cx } from './ui/cx'

/** Time and moon helpers shared by the server-rendered sky pieces and
 * the interactive day in sky-day.tsx. */

export function timeIn(timezone: string, iso: string, withDay = false): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour: 'numeric',
    minute: '2-digit',
    ...(withDay ? { weekday: 'short' } : {}),
  }).format(new Date(iso))
}

/** Hours since local midnight (0-24) of *iso* in *timezone*. */
export function localHour(iso: string | Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(typeof iso === 'string' ? new Date(iso) : iso)
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0)
  return get('hour') + get('minute') / 60
}

/** The lit part of the moon for *ageDays* into the cycle, as an SVG path
 * (northern-hemisphere view: waxing lit on the right, waning on the
 * left). The terminator is a half-ellipse whose width shrinks to zero at
 * the quarters. */
export function moonPath(ageDays: number, cx: number, cy: number, r: number): string | null {
  const cycle = 29.530588
  const angle = ((ageDays % cycle) / cycle) * 2 * Math.PI
  const lit = (1 - Math.cos(angle)) / 2
  if (lit < 0.02) return null
  if (lit > 0.98) return `M ${cx} ${cy - r} a ${r} ${r} 0 1 1 0 ${2 * r} a ${r} ${r} 0 1 1 0 ${-2 * r} Z`
  const waxing = angle < Math.PI
  const rx = Math.abs(Math.cos(angle)) * r
  const gibbous = lit > 0.5
  const limbSweep = waxing ? 1 : 0
  // From the bottom back to the top: a crescent's terminator bulges
  // toward the lit side, a gibbous moon's away from it.
  const terminatorSweep = waxing === gibbous ? 1 : 0
  return [
    `M ${cx} ${cy - r}`,
    `A ${r} ${r} 0 0 ${limbSweep} ${cx} ${cy + r}`,
    `A ${rx} ${r} 0 0 ${terminatorSweep} ${cx} ${cy - r}`,
    'Z',
  ].join(' ')
}

export function Moon({ ageDays, className = 'h-20 w-20' }: { ageDays: number; className?: string }) {
  const lit = moonPath(ageDays, 40, 40, 32)
  return (
    <svg viewBox="0 0 80 80" aria-hidden="true" className={cx('shrink-0', className)}>
      {/* The shadowed side: a dark grey in every theme, so on a light page
          a crescent still shows against it (see .moon-shadow). */}
      <circle cx={40} cy={40} r={32} className="moon-shadow" />
      {lit && <path d={lit} className="fill-[#f1ead2]" />}
      <circle cx={40} cy={40} r={32} fill="none" strokeWidth={1} className="stroke-text-muted/40" />
    </svg>
  )
}
