import { cx } from './ui/cx'

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']

/** Degrees the wind blows *from*, from either a bearing ("210") or a
 * compass point ("SSW"); null for "Variable" or anything unreadable. */
export function windFromDegrees(direction: string | null | undefined): number | null {
  if (!direction) return null
  const trimmed = direction.trim()
  const numeric = Number(trimmed)
  if (trimmed !== '' && Number.isFinite(numeric)) return ((numeric % 360) + 360) % 360
  const index = COMPASS.indexOf(trimmed.toUpperCase())
  return index === -1 ? null : index * 22.5
}

/**
 * A small arrow showing which way the wind is blowing: it points
 * downwind, the way a flag or your line would drift, so "N 10 kt" draws
 * an arrow heading south. Feathers on the tail mark where it comes from.
 * Renders nothing when the direction is variable or unknown.
 */
export function WindArrow({
  direction,
  className = 'h-4 w-4',
}: {
  direction: string | null | undefined
  className?: string
}) {
  const from = windFromDegrees(direction)
  if (from === null) return null
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={cx('inline-block shrink-0 text-primary', className)}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {/* Drawn pointing down (wind from the north), then turned. */}
      <g transform={`rotate(${from} 12 12)`}>
        <path d="M12 3.5v15" strokeWidth={2.2} />
        <path d="M7.5 14.5 12 20l4.5-5.5" strokeWidth={2.2} />
        <path d="M12 4.5 9 2.5M12 7.5 9 5.5" strokeWidth={1.6} opacity={0.7} />
      </g>
    </svg>
  )
}
