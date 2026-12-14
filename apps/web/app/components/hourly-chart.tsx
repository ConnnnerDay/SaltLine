'use client'

import { useState } from 'react'
import type { HourlyOutlook } from './forecast-card'
import { cx } from './ui/cx'
import { height, speed, visibility, type Units } from '@/lib/units'

/**
 * The "Fishing activity" column chart: one column per hour, height =
 * apps/api's 0-100 activity level, colored on an ordinal ramp (low ->
 * good -> high in one blue hue, prime in coral -- see globals.css'
 * --color-tier-*). Built to the dataviz mark specs: columns capped
 * narrower than their slot (HTML boxes, so they stay crisp at any
 * width), 4px rounded tops, square at the baseline,
 * hairline recessive gridlines, a legend for the four tiers.
 *
 * Hover (or touch-drag) anywhere over the plot picks the hour under the
 * pointer, dims the rest and fills the readout line above the plot;
 * with nothing picked, the readout shows the current hour. The whole
 * figure stays `aria-hidden` with nothing focusable inside it: the
 * "Hour by hour" table is its accessible equivalent.
 */

const SHORT_HOURS = [
  '12a', '1a', '2a', '3a', '4a', '5a', '6a', '7a', '8a', '9a', '10a', '11a',
  '12p', '1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p', '10p', '11p',
]

const LONG_HOURS = SHORT_HOURS.map((label) =>
  label.replace(/^(\d+)a$/, '$1 AM').replace(/^(\d+)p$/, '$1 PM'),
)

// Activity words, not the day's verdict words (Good, Fair...), so an
// hour's activity is never confused with the day's rating.
const TAG_LABEL = { prime: 'Prime', high: 'Active', med: 'Moderate', low: 'Slow' } as const

const TIER_BG = {
  prime: 'bg-tier-prime',
  high: 'bg-tier-high',
  med: 'bg-tier-med',
  low: 'bg-tier-low',
} as const

const LEGEND = [
  { tag: 'low', swatch: 'bg-tier-low' },
  { tag: 'med', swatch: 'bg-tier-med' },
  { tag: 'high', swatch: 'bg-tier-high' },
  { tag: 'prime', swatch: 'bg-tier-prime' },
] as const

export function HourlyChart({
  outlook,
  best = [],
  units = 'imperial',
  fogLimitNm = 1,
}: {
  outlook: HourlyOutlook
  best?: number[]
  units?: Units
  /** Hours under this visibility (nm) are marked as fog: the angler's own
   * limit, or 1 nm. */
  fogLimitNm?: number
}) {
  // Wind under the hours, when the forecast has it hour by hour.
  const hasWind = outlook.hours.some((hour) => hour.wind_kt != null)
  // Fog, hour by hour: only the hours the forecast gives visibility under
  // the limit (theirs, or 1 nm), never the whole day.
  const foggy = (hour: (typeof outlook.hours)[number]) => hour.visibility_nm != null && hour.visibility_nm < fogLimitNm
  const hasFog = outlook.hours.some(foggy)
  // Thunder, the same way: only the hours with a forecast chance of it
  // (30% or more, where the weather service starts saying "chance").
  const stormy = (hour: (typeof outlook.hours)[number]) => hour.thunder_pct != null && hour.thunder_pct >= 30
  const hasStorms = outlook.hours.some(stormy)
  const windiest = Math.max(1, ...outlook.hours.map((hour) => hour.wind_kt ?? 0))
  const [picked, setPicked] = useState<number | null>(null)
  const count = outlook.hours.length
  // Dark hours sit on a faint night band (before sunrise, after sunset).
  const sunrise = outlook.hours.findIndex((hour) => hour.sun_event === 'sunrise')
  const sunset = outlook.hours.findIndex((hour) => hour.sun_event === 'sunset')
  const isNight = (index: number) =>
    sunrise >= 0 && sunset >= 0 && (index < sunrise || index > sunset)
  // The day's best window (forecast-card's deriveBestWindow), as a band.
  const bestIndexes = outlook.hours.flatMap((hour, index) => (best.includes(hour.hour) ? [index] : []))
  const bestFrom = bestIndexes.length > 0 ? Math.min(...bestIndexes) : null
  const bestTo = bestIndexes.length > 0 ? Math.max(...bestIndexes) : null
  const centre = (index: number) => `${((index + 0.5) / count) * 100}%`
  const nowIndex = outlook.hours.findIndex((hour) => hour.is_now)
  const shown = picked ?? (nowIndex >= 0 ? nowIndex : null)
  const shownHour = shown === null ? null : outlook.hours[shown]

  function pick(event: React.PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const index = Math.floor(((event.clientX - box.left) / box.width) * outlook.hours.length)
    setPicked(Math.min(outlook.hours.length - 1, Math.max(0, index)))
  }

  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      {/* Readout: always one line tall, so hovering never shifts layout. */}
      <p className="flex min-h-6 flex-wrap items-baseline gap-x-2 text-sm">
        {shownHour && (
          <>
            <span className="font-bold text-text">
              {picked === null ? 'Now' : LONG_HOURS[shownHour.hour]}
            </span>
            <span className="flex items-center gap-1.5 font-semibold text-text">
              <span
                className={cx(
                  'h-2.5 w-2.5 rounded-sm',
                  LEGEND.find((item) => item.tag === shownHour.tag)?.swatch,
                )}
              />
              {TAG_LABEL[shownHour.tag]} · {shownHour.level}/100
            </span>
            {shownHour.wind_kt != null && !shownHour.reasons.some((reason) => reason.startsWith('Wind ')) && (
              <span className="text-text-muted">
                Wind {speed(shownHour.wind_kt, units)}
                {shownHour.gust_kt != null && shownHour.gust_kt >= shownHour.wind_kt + 5 && (
                  <>, gusts {speed(shownHour.gust_kt, units)}</>
                )}
              </span>
            )}
            {shownHour.wave_ft != null && (
              <span className="text-text-muted">Waves near shore {height(shownHour.wave_ft, units)}</span>
            )}
            {shownHour.visibility_nm != null && shownHour.visibility_nm < 5 && (
              <span className={foggy(shownHour) ? 'font-semibold text-marginal-text' : 'text-text-muted'}>
                {foggy(shownHour) ? 'Fog possible: ' : ''}visibility {visibility(shownHour.visibility_nm, units)}
              </span>
            )}
            {shownHour.thunder_pct != null && shownHour.thunder_pct >= 15 && (
              <span className={stormy(shownHour) ? 'font-semibold text-nogo-text' : 'text-text-muted'}>
                Thunder chance {Math.round(shownHour.thunder_pct)}%
              </span>
            )}
            {shownHour.reasons.length > 0 && (
              <span className="text-text-muted">
                {shownHour.reasons
                  .map((reason) => reason.replace(/^Wind (\d+) kt$/, (_, kt) => `Wind ${speed(Number(kt), units)}`))
                  .join(' · ')}
              </span>
            )}
          </>
        )}
      </p>

      <div
        className="relative h-36 cursor-crosshair touch-pan-y select-none sm:h-44"
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={() => setPicked(null)}
      >
        {bestFrom !== null && bestTo !== null && (
          <span
            className="absolute inset-y-0 rounded-md border border-dashed border-accent/50 bg-accent/[0.07]"
            style={{ left: `${(bestFrom / count) * 100}%`, width: `${((bestTo - bestFrom + 1) / count) * 100}%` }}
          >
            <span className="absolute -top-2.5 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-accent px-1.5 text-[0.625rem] font-semibold leading-4 text-white">
              Best
            </span>
          </span>
        )}
        {/* Hairline gridlines at 25/50/75/100, recessive. */}
        {[25, 50, 75, 100].map((level) => (
          <span
            key={level}
            className="absolute inset-x-0 h-px bg-grid"
            style={{ bottom: `${level}%` }}
          />
        ))}
        <div className="absolute inset-0 flex items-end border-b border-border">
          {outlook.hours.map((hour, index) => {
            const dim = picked !== null && picked !== index
            return (
              <div
                key={hour.hour}
                className={cx(
                  'relative flex h-full flex-1 items-end justify-center',
                  hour.is_now ? 'rounded-t-md bg-text/[0.08]' : isNight(index) && 'bg-night',
                )}
              >
                <div
                  className={cx(
                    'bar-grow relative w-[62%] max-w-[18px] rounded-t-[4px] transition-[opacity,height] duration-300',
                    TIER_BG[hour.tag],
                    dim && 'opacity-35',
                  )}
                  // Bars rise left to right as the chart loads.
                  style={{ height: `${Math.max(2, hour.level * 0.92)}%`, animationDelay: `${index * 18}ms` }}
                >
                  {hour.peak && (
                    <span className="absolute -top-3.5 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-amber ring-2 ring-surface" />
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* What happens when: sunrise and sunset, and the tide turning. */}
      <div className="relative -mt-1 h-5">
        {outlook.hours.map((hour, index) =>
          hour.sun_event || hour.tide_event ? (
            <span
              key={`event-${hour.hour}`}
              className="absolute top-0 flex -translate-x-1/2 items-center gap-0.5"
              style={{ left: centre(index) }}
            >
              {hour.sun_event && (
                <svg viewBox="0 0 24 24" className="h-4 w-4 text-amber" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M4 18h16M7 18a5 5 0 0 1 10 0M12 7V4M5.6 10.6 4 9M18.4 10.6 20 9" />
                  <path d={hour.sun_event === 'sunrise' ? 'M10 21.5l2-2 2 2' : 'M10 19.5l2 2 2-2'} />
                </svg>
              )}
              {hour.tide_event && (
                <span className="flex items-center text-[0.625rem] font-bold text-rain">
                  <svg viewBox="0 0 24 24" className="h-3 w-3" fill="currentColor">
                    <path d={hour.tide_event === 'high' ? 'M12 5l7 10H5z' : 'M12 19 5 9h14z'} />
                  </svg>
                  {hour.tide_event === 'high' ? 'High' : 'Low'}
                </span>
              )}
            </span>
          ) : null,
        )}
      </div>

      {/* The wind hour by hour: a thin bar per hour, taller and darker as
          it blows harder, so a calm morning and an afternoon sea breeze
          show at a glance. */}
      {hasWind && (
        <div className="flex h-5 items-end" title="Wind by hour">
          {outlook.hours.map((hour, index) => (
            <span key={`wind-${hour.hour}`} className="flex h-full flex-1 items-end justify-center">
              <span
                className={cx(
                  'w-[38%] max-w-3 rounded-t-sm bg-text-muted transition-opacity',
                  picked !== null && picked !== index ? 'opacity-25' : 'opacity-55',
                )}
                style={{ height: `${hour.wind_kt == null ? 0 : Math.max(10, (hour.wind_kt / windiest) * 100)}%` }}
              />
            </span>
          ))}
        </div>
      )}

      {/* Fog: a band under the hours the forecast gives visibility under
          the limit, so a foggy dawn that clears by 9 shows as just that. */}
      {hasFog && (
        <div className="flex h-2" title={`Fog possible (visibility under ${visibility(fogLimitNm, units)})`}>
          {outlook.hours.map((hour, index) => (
            <span
              key={`fog-${hour.hour}`}
              className={cx(
                'h-full flex-1 transition-opacity',
                foggy(hour) ? 'bg-text-muted' : 'bg-transparent',
                picked !== null && picked !== index ? 'opacity-25' : 'opacity-60',
              )}
            />
          ))}
        </div>
      )}

      {/* Thunder: a band under the hours with a chance of it, so an
          afternoon storm chance doesn't read as the whole day. */}
      {hasStorms && (
        <div className="flex h-2" title="Chance of thunderstorms (30% or more)">
          {outlook.hours.map((hour, index) => (
            <span
              key={`storm-${hour.hour}`}
              className={cx(
                'h-full flex-1 transition-opacity',
                stormy(hour) ? 'bg-nogo-text' : 'bg-transparent',
                picked !== null && picked !== index ? 'opacity-25' : 'opacity-70',
              )}
            />
          ))}
        </div>
      )}

      {/* Axis labels in HTML (crisp text at any width): every 6 hours on
          phones, every 3 on wider screens, plus "Now". */}
      <div className="relative h-4 text-xs tabular-nums text-text-muted">
        {outlook.hours.map((hour, index) => {
          const every3 = index % 3 === 0
          const every6 = index % 6 === 0
          if (!hour.is_now && !every3) return null
          return (
            <span
              key={`axis-${hour.hour}`}
              className={cx(
                'absolute top-0 -translate-x-1/2 whitespace-nowrap',
                hour.is_now ? 'font-bold text-accent' : !every6 && 'hidden sm:inline',
                !hour.is_now && Math.abs(index - nowIndex) < 3 && nowIndex >= 0 && 'invisible',
              )}
              style={{ left: `${((index + 0.5) / outlook.hours.length) * 100}%` }}
            >
              {hour.is_now ? 'Now' : SHORT_HOURS[hour.hour]}
            </span>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-muted">
        {LEGEND.map((item) => (
          <span key={item.tag} className="flex items-center gap-1.5">
            <span className={cx('h-2.5 w-2.5 rounded-sm', item.swatch)} />
            {TAG_LABEL[item.tag]}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber" />
          Day&apos;s peak
        </span>
        {sunrise >= 0 && sunset >= 0 && (
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-night ring-1 ring-inset ring-border" />
            Dark
          </span>
        )}
        {hasWind && (
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-1.5 rounded-t-sm bg-text-muted opacity-50" />
            Wind (up to {speed(windiest, units)})
          </span>
        )}
        {hasFog && (
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-3 bg-text-muted opacity-60" />
            Fog possible (under {visibility(fogLimitNm, units)})
          </span>
        )}
        {hasStorms && (
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-3 bg-nogo-text opacity-70" />
            Thunderstorm chance
          </span>
        )}
        {bestFrom !== null && (
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-accent/60 bg-accent/10" />
            Best window
          </span>
        )}
        <span className="ml-auto hidden sm:inline">Hover a column for details</span>
      </div>
    </div>
  )
}
