'use client'

import { useRef, type PointerEvent } from 'react'
import { cx } from './ui/cx'

/** The hours each usual-time answer covers on a typical day: apps/api's
 * personalize.TIME_HOURS. The forecast itself moves dawn and evening
 * with each day's sunrise and sunset (personalize.time_hours). */
const BANDS: { value: string; from: number; to: number; sky: string }[] = [
  { value: 'night', from: 0, to: 5, sky: '#1c2b4b' },
  { value: 'dawn', from: 5, to: 8, sky: '#f0a35c' },
  { value: 'morning', from: 8, to: 12, sky: '#8fcbe6' },
  { value: 'afternoon', from: 12, to: 17, sky: '#5fb2dd' },
  { value: 'evening', from: 17, to: 21, sky: '#e7835a' },
  { value: 'night', from: 21, to: 24, sky: '#1c2b4b' },
]

const NAMES: Record<string, string> = {
  dawn: 'around sunrise',
  morning: 'mid-morning to noon',
  afternoon: 'noon to late afternoon',
  evening: 'around sunset',
  night: 'after dark',
}

/**
 * A day from midnight to midnight with the chosen usual times lit and the
 * rest faded, so "Dawn" and "Evening" read as real hours. With `onChange`
 * it is also a picker: tap a stretch of the day, or drag across several,
 * to switch them on or off (the drag keeps doing whatever the first tap
 * did). Without, it's decorative and the caption says the same in words.
 */
export function DayStrip({ times, onChange }: { times: string[]; onChange?: (times: string[]) => void }) {
  const any = times.length === 0
  const order = ['dawn', 'morning', 'afternoon', 'evening', 'night']
  const chosen = order.filter((time) => times.includes(time))
  const stripRef = useRef<HTMLDivElement>(null)
  // While dragging: whether this drag switches times on or off, and what it
  // has switched so far (state updates land between pointer events).
  const drag = useRef<{ on: boolean; times: string[] } | null>(null)

  const bandAt = (event: PointerEvent) => {
    const box = stripRef.current?.getBoundingClientRect()
    if (!box) return null
    const hour = Math.min(23.99, Math.max(0, ((event.clientX - box.left) / box.width) * 24))
    return BANDS.find((band) => hour >= band.from && hour < band.to)?.value ?? null
  }
  const paint = (value: string) => {
    const d = drag.current
    if (!d || !onChange) return
    const has = d.times.includes(value)
    if (d.on === has) return
    d.times = d.on ? [...d.times, value] : d.times.filter((time) => time !== value)
    onChange(d.times)
  }
  const down = (event: PointerEvent) => {
    const value = bandAt(event)
    if (!value || !onChange) return
    // touch-action: pan-y on the strip: a finger sliding along it paints,
    // one moving up or down still scrolls the page. The chips above are
    // the keyboard and screen-reader way in; the strip is aria-hidden.
    ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
    drag.current = { on: !times.includes(value), times }
    paint(value)
  }
  const move = (event: PointerEvent) => {
    if (!drag.current) return
    const value = bandAt(event)
    if (value) paint(value)
  }
  const up = () => {
    drag.current = null
  }

  return (
    <figure className="flex flex-col gap-1.5">
      <div
        ref={stripRef}
        className={cx(
          'relative flex overflow-hidden rounded-md border border-border',
          onChange ? 'h-12 cursor-pointer select-none' : 'h-9',
        )}
        style={onChange ? { touchAction: 'pan-y' } : undefined}
        aria-hidden="true"
        onPointerDown={onChange ? down : undefined}
        onPointerMove={onChange ? move : undefined}
        onPointerUp={onChange ? up : undefined}
        onPointerCancel={onChange ? up : undefined}
      >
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
        {any
          ? 'No usual times: your forecast looks at the whole day.'
          : `Your hours: ${chosen.map((time) => NAMES[time]).join(', ')}. Dawn and evening move with each day’s sunrise and sunset.`}
        {onChange && <> · Tap or drag across the day to change them.</>}
      </figcaption>
    </figure>
  )
}
