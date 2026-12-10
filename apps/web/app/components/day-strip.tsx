import { cx } from './ui/cx'

/** The hours each usual-time answer covers: apps/api's
 * personalize.TIME_HOURS, so the picture matches what the forecast uses. */
const BANDS: { value: string; from: number; to: number; sky: string }[] = [
  { value: 'night', from: 0, to: 5, sky: '#1c2b4b' },
  { value: 'dawn', from: 5, to: 8, sky: '#f0a35c' },
  { value: 'morning', from: 8, to: 12, sky: '#8fcbe6' },
  { value: 'afternoon', from: 12, to: 17, sky: '#5fb2dd' },
  { value: 'evening', from: 17, to: 21, sky: '#e7835a' },
  { value: 'night', from: 21, to: 24, sky: '#1c2b4b' },
]

const NAMES: Record<string, string> = {
  dawn: '5–8 AM',
  morning: '8 AM–noon',
  afternoon: 'noon–5 PM',
  evening: '5–9 PM',
  night: '9 PM–5 AM',
}

/**
 * A day from midnight to midnight with the chosen usual times lit and the
 * rest faded, so "Dawn" and "Evening" read as real hours. Decorative; the
 * caption says the same in words.
 */
export function DayStrip({ times }: { times: string[] }) {
  const any = times.length === 0
  const order = ['dawn', 'morning', 'afternoon', 'evening', 'night']
  const chosen = order.filter((time) => times.includes(time))
  return (
    <figure className="flex flex-col gap-1.5">
      <div className="relative flex h-9 overflow-hidden rounded-md border border-border" aria-hidden="true">
        {BANDS.map((band, index) => {
          const on = any || times.includes(band.value)
          return (
            <span
              key={index}
              className={cx('relative h-full transition-opacity', on ? 'opacity-100' : 'opacity-20')}
              style={{ width: `${((band.to - band.from) / 24) * 100}%`, background: band.sky }}
            >
              {/* Sun or moon in the middle of each band. */}
              {band.value === 'night' ? (
                band.from === 21 && (
                  <span className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#e8e4d6] shadow-[inset_-3px_-1px_0_0_#1c2b4b]" />
                )
              ) : (
                <span
                  className="absolute left-1/2 h-3 w-3 -translate-x-1/2 rounded-full bg-[#fff4c2]"
                  style={{ top: band.value === 'dawn' || band.value === 'evening' ? '62%' : '22%' }}
                />
              )}
            </span>
          )
        })}
      </div>
      <div className="relative h-4 text-[11px] tabular-nums text-text-muted" aria-hidden="true">
        {[
          [0, '12a'],
          [6, '6a'],
          [12, '12p'],
          [18, '6p'],
          [24, '12a'],
        ].map(([hour, label]) => (
          <span
            key={hour}
            className={cx('absolute', hour === 0 ? '' : hour === 24 ? '-translate-x-full' : '-translate-x-1/2')}
            style={{ left: `${((hour as number) / 24) * 100}%` }}
          >
            {label}
          </span>
        ))}
      </div>
      <figcaption className="text-xs text-text-muted">
        {any ? 'No usual times: your forecast looks at the whole day.' : `Your hours: ${chosen.map((time) => NAMES[time]).join(', ')}`}
      </figcaption>
    </figure>
  )
}
