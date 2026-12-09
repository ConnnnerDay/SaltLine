import { Moon } from './sky'
import { cx } from './ui/cx'

/** Rough share of the moon that's lit for each named phase, enough to
 * draw it; the catch log stores only the name. */
const PHASE_LIT: Record<string, { age: number }> = {
  'New Moon': { age: 0 },
  'Waxing Crescent': { age: 4 },
  'First Quarter': { age: 7.4 },
  'Waxing Gibbous': { age: 11 },
  'Full Moon': { age: 14.8 },
  'Waning Gibbous': { age: 18.5 },
  'Last Quarter': { age: 22.1 },
  'Waning Crescent': { age: 25.8 },
}

/** A small moon drawn in a named phase, or nothing for a name we don't know. */
export function PhaseMoon({ phase, className = 'h-3.5 w-3.5' }: { phase: string; className?: string }) {
  const known = PHASE_LIT[phase]
  return known ? <Moon ageDays={known.age} className={className} /> : null
}

/** Water coming in (arrow up the beach) or going out. */
export function TideArrow({ direction, className = 'h-3.5 w-3.5' }: { direction: 'incoming' | 'outgoing'; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={cx('shrink-0 text-tier-high', className)} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      {direction === 'incoming' ? <path d="M8 13V3M4 7l4-4 4 4" /> : <path d="M8 3v10M4 9l4 4 4-4" />}
      <path d="M2 15c2-1.2 4-1.2 6 0s4 1.2 6 0" strokeWidth={1.2} opacity={0.6} />
    </svg>
  )
}

/** A thermometer, for water temperature. */
export function Thermo({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={cx('shrink-0 text-accent', className)} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round">
      <path d="M6.5 9.5V3a1.5 1.5 0 0 1 3 0v6.5a3 3 0 1 1-3 0Z" />
      <circle cx={8} cy={12} r={1.3} fill="currentColor" stroke="none" />
    </svg>
  )
}
