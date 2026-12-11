'use client'

import { useState } from 'react'
import { Moon, localHour, moonPath, timeIn } from './sky-shared'
import type { SkyConditions } from './sky'
import type { HourlyActivity, TidePrediction } from './forecast-card'
import { height, type Units } from '@/lib/units'
import { cx } from './ui/cx'

/**
 * The interactive half of "Sun & moon": the daylight arc, the moon and
 * the 24-hour solunar bar, all showing one moment of the day. Drag (or
 * arrow-key) along the solunar bar to move that moment: the sun rides
 * its arc, the moon shows on it while it's up, and a line says what's
 * going on at that time. With nothing picked it shows now.
 */

type Period = { start: string; end: string }

const HOUR = 3_600_000
// Average time the moon spends above the horizon, used only when
// today's moonrise and moonset don't bracket the moment (it rose
// yesterday or sets tomorrow), to place it on the arc.
const MOON_UP = 12.42 * HOUR

/** Where along a semicircle arc (0 = rising edge, 1 = setting edge). */
function arcPoint(progress: number) {
  const angle = Math.PI * (1 - Math.min(1, Math.max(0, progress)))
  return { x: 120 + 90 * Math.cos(angle), y: 100 - 90 * Math.sin(angle) }
}

/** How far across the sky the moon is at *t*, or null when it's down. */
function moonProgress(lunar: NonNullable<SkyConditions['lunar']>, t: number): number | null {
  const rise = new Date(lunar.moonrise).getTime()
  const set = new Date(lunar.moonset).getTime()
  if (rise < set) return t >= rise && t <= set ? (t - rise) / (set - rise) : null
  // It sets before it rises today: up from yesterday until the set, and
  // again from the rise into tomorrow.
  if (t <= set) return 1 - (set - t) / MOON_UP
  if (t >= rise) return (t - rise) / MOON_UP
  return null
}

const moonLit = (age: number, x: number, y: number) => moonPath(age, x, y, 8)

/** Splits a period that wraps past midnight into same-day segments. */
function segments(period: Period, timezone: string): [number, number][] {
  const start = localHour(period.start, timezone)
  const end = localHour(period.end, timezone)
  return end > start ? [[start, end]] : [[start, 24], [0, end]]
}

function inPeriod(period: Period, t: number) {
  return t >= new Date(period.start).getTime() && t <= new Date(period.end).getTime()
}

const ACTIVITY_WORD = { prime: 'prime', high: 'active', med: 'moderate', low: 'slow' } as const

/** The water level at *t*: cosine-eased between the turns around it (the
 * same curve the tide chart draws), whether it's rising, and the next turn. */
function tideAt(predictions: TidePrediction[], t: number) {
  const times = predictions.map((prediction) => new Date(prediction.time).getTime())
  const i = times.findIndex((time, index) => index > 0 && times[index - 1] <= t && t <= time)
  if (i < 1) return null
  const a = predictions[i - 1]
  const b = predictions[i]
  const f = (t - times[i - 1]) / (times[i] - times[i - 1] || 1)
  return {
    ft: a.height_ft + (b.height_ft - a.height_ft) * ((1 - Math.cos(Math.PI * f)) / 2),
    rising: b.height_ft > a.height_ft,
    next: b,
  }
}

export function SkyDay({
  sky,
  timezone,
  nowMs,
  tides = [],
  hours = [],
  units = 'imperial',
}: {
  sky: SkyConditions
  timezone: string
  nowMs: number
  tides?: TidePrediction[]
  hours?: HourlyActivity[]
  units?: Units
}) {
  const [picked, setPicked] = useState<number | null>(null)
  const t = picked ?? nowMs
  // Local midnight today, from now's local hour.
  const midnight = nowMs - localHour(new Date(nowMs), timezone) * HOUR
  const hourOf = (ms: number) => Math.min(24, Math.max(0, (ms - midnight) / HOUR))
  const pct = (hour: number) => `${(hour / 24) * 100}%`
  const fmt = (ms: number) => timeIn(timezone, new Date(ms).toISOString())

  const sun = sky.sun_times && !sky.sun_times.polar ? sky.sun_times : null
  const rise = sun ? new Date(sun.sunrise).getTime() : null
  const set = sun ? new Date(sun.sunset).getTime() : null
  const sunProgress = rise !== null && set !== null ? (t - rise) / (set - rise) : null
  const sunUp = sunProgress !== null && sunProgress >= 0 && sunProgress <= 1
  const moonAt = sky.lunar ? moonProgress(sky.lunar, t) : null
  const moonUp = moonAt !== null && moonAt >= 0 && moonAt <= 1
  const solunar = sky.solunar
  const major = solunar?.major_periods.find((period) => inPeriod(period, t))
  const minor = solunar?.minor_periods.find((period) => inPeriod(period, t))

  function setFromPointer(event: React.PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const fraction = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width))
    // Snap to 5 minutes.
    const minutes = Math.round((fraction * 24 * 60) / 5) * 5
    setPicked(midnight + Math.min(minutes, 24 * 60 - 1) * 60_000)
  }

  function onKey(event: React.KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 60 : 15
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') setPicked(Math.min(midnight + 24 * HOUR - 60_000, t + step * 60_000))
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') setPicked(Math.max(midnight, t - step * 60_000))
    else if (event.key === 'Home') setPicked(midnight)
    else if (event.key === 'End') setPicked(midnight + 24 * HOUR - 60_000)
    else if (event.key === 'Escape') setPicked(null)
    else return
    event.preventDefault()
  }

  // What's going on at the picked moment, above the bar.
  const periodText = major
    ? `Major feeding period, ${fmt(new Date(major.start).getTime())}–${fmt(new Date(major.end).getTime())}`
    : minor
      ? `Minor feeding period, ${fmt(new Date(minor.start).getTime())}–${fmt(new Date(minor.end).getTime())}`
      : 'Between feeding periods'
  const tide = tideAt(tides, t)
  const hourNow = Math.floor(hourOf(t))
  const activity = hours.find((hour) => hour.hour === hourNow && Math.abs(new Date(hour.time).getTime() - t) < 2 * HOUR)
  const facts = [
    sunProgress === null ? null : sunUp ? 'Sun up' : sunProgress < 0 ? 'Before sunrise' : 'After sunset',
    sky.lunar ? (moonUp ? 'moon up' : 'moon down') : null,
    tide
      ? `tide ${height(tide.ft, units)}, ${tide.rising ? 'rising' : 'falling'} to ${tide.next.kind === 'high' ? 'high' : 'low'} at ${fmt(new Date(tide.next.time).getTime())}`
      : null,
    activity ? `fishing activity ${ACTIVITY_WORD[activity.tag]} (${activity.level}/100)` : null,
  ].filter(Boolean) as string[]
  const when = picked === null ? 'Now' : fmt(t)
  const readout = `${when}: ${periodText}. ${facts.join(', ')}.`

  // The day's tide as a line under the bar, in the bar's 24-hour scale.
  const tideLine = (() => {
    if (tides.length < 2) return null
    const samples: [number, number][] = []
    for (let minute = 0; minute <= 24 * 60; minute += 10) {
      const level = tideAt(tides, midnight + minute * 60_000)
      if (level) samples.push([(minute / (24 * 60)) * 100, level.ft])
    }
    if (samples.length < 2) return null
    const lo = Math.min(...samples.map(([, ft]) => ft))
    const hi = Math.max(...samples.map(([, ft]) => ft))
    const y = (ft: number) => 26 - ((ft - lo) / (hi - lo || 1)) * 22
    return samples.map(([x, ft], index) => `${index === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y(ft).toFixed(2)}`).join(' ')
  })()

  const sunPoint = sunUp && sunProgress !== null ? arcPoint(sunProgress) : null
  const moonPoint = moonUp && moonAt !== null ? arcPoint(moonAt) : null
  const daylight = rise !== null && set !== null ? (set - rise) / HOUR : null

  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
      {sky.sun_times && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-text">Daylight</h3>
          {sky.sun_times.polar ? (
            <p className="text-sm text-text">
              <span className="text-lg font-bold">{sky.sun_times.polar === 'night' ? 'Polar night' : 'Midnight sun'}</span>
              <br />
              <span className="text-text-muted">
                {sky.sun_times.polar === 'night' ? 'The sun doesn’t rise today.' : 'The sun doesn’t set today.'}
              </span>
            </p>
          ) : (
            sun && (
              <div className="flex flex-col gap-1">
                <svg viewBox="0 0 240 124" aria-hidden="true" className="h-auto w-full max-w-xs">
                  {/* The sky darkens while the sun is down. */}
                  <path
                    d="M 30 100 A 90 90 0 0 1 210 100 Z"
                    className={cx('transition-colors duration-300', sunUp ? 'fill-amber/[0.06]' : 'fill-[#3a4f8a]/20')}
                  />
                  {!sunUp &&
                    [[70, 62], [104, 34], [150, 46], [176, 76], [122, 70]].map(([x, y]) => (
                      <circle key={`${x}-${y}`} cx={x} cy={y} r={1.3} className="fill-text-muted/70" />
                    ))}
                  <path d="M 30 100 A 90 90 0 0 1 210 100" fill="none" strokeWidth={2} strokeDasharray="3 5" strokeLinecap="round" className="stroke-text-muted/60" />
                  {sunPoint && (
                    <path
                      d={`M 30 100 A 90 90 0 0 1 ${sunPoint.x.toFixed(1)} ${sunPoint.y.toFixed(1)}`}
                      fill="none"
                      strokeWidth={3}
                      strokeLinecap="round"
                      className="stroke-amber"
                    />
                  )}
                  <path d="M 6 100 H 234" strokeWidth={1.5} className="stroke-border" />
                  {moonPoint && sky.lunar && (
                    // The moon in its phase, small, where it is in the sky.
                    <g>
                      <circle cx={moonPoint.x} cy={moonPoint.y} r={8} className="moon-shadow" />
                      {moonLit(sky.lunar.age_days, moonPoint.x, moonPoint.y) && (
                        <path d={moonLit(sky.lunar.age_days, moonPoint.x, moonPoint.y) ?? undefined} className="fill-[#f1ead2]" />
                      )}
                      <circle cx={moonPoint.x} cy={moonPoint.y} r={8} fill="none" strokeWidth={1} className="stroke-text-muted/60" />
                    </g>
                  )}
                  {sunPoint ? (
                    <>
                      <circle cx={sunPoint.x} cy={sunPoint.y} r={16} className="sun-glow fill-amber opacity-25" />
                      <circle cx={sunPoint.x} cy={sunPoint.y} r={9} strokeWidth={3} className="fill-amber stroke-surface" />
                    </>
                  ) : (
                    <circle cx={sunProgress !== null && sunProgress < 0 ? 30 : 210} cy={100} r={6} className="fill-text-muted" />
                  )}
                  <text x={30} y={118} textAnchor="middle" className="fill-text-muted text-[11px] font-semibold">
                    {timeIn(timezone, sun.sunrise)}
                  </text>
                  <text x={210} y={118} textAnchor="middle" className="fill-text-muted text-[11px] font-semibold">
                    {timeIn(timezone, sun.sunset)}
                  </text>
                </svg>
                {daylight !== null && (
                  <p className="text-sm text-text-muted">
                    <span className="font-semibold text-text">
                      {Math.floor(daylight)} h {Math.round((daylight - Math.floor(daylight)) * 60)} min
                    </span>{' '}
                    of daylight
                  </p>
                )}
              </div>
            )
          )}
          {sky.twilight && !sky.sun_times.polar && (
            <p className="text-xs text-text-muted">
              First light {timeIn(timezone, sky.twilight.civil_dawn)} · last light {timeIn(timezone, sky.twilight.civil_dusk)}
            </p>
          )}
        </section>
      )}

      {solunar && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-text">Moon</h3>
          <div className="flex items-center gap-4">
            {sky.lunar && <Moon ageDays={sky.lunar.age_days} />}
            <div className="flex flex-col gap-0.5">
              <span className="text-lg font-bold text-text">{solunar.moon_phase}</span>
              <span className="text-sm text-text-muted">
                {Math.round(solunar.illumination_pct)}% lit
                {sky.lunar && ` · day ${Math.round(sky.lunar.age_days)} of 29`}
              </span>
              {sky.lunar && (
                <span className="text-xs text-text-muted">
                  Rises {timeIn(timezone, sky.lunar.moonrise)} · sets {timeIn(timezone, sky.lunar.moonset)}
                </span>
              )}
            </div>
          </div>
          <p className="text-xs leading-relaxed text-text-muted">
            Bright moons light up night feeding; new and full moons bring the strongest tides.
          </p>
        </section>
      )}

      {solunar && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-text">Solunar feeding periods</h3>
          <div className="min-h-[6.5rem] text-sm" aria-live="polite">
            <p className="font-semibold text-text">
              <span className="tabular-nums">{when}</span> · {periodText}
            </p>
            <p className="text-text-muted">{facts.join(' · ')}</p>
          </div>
          <div
            role="slider"
            tabIndex={0}
            aria-label="Time of day"
            aria-valuemin={0}
            aria-valuemax={1439}
            aria-valuenow={Math.round(hourOf(t) * 60)}
            aria-valuetext={readout}
            onPointerDown={(event) => {
              // Focus without the browser scrolling the bar into view,
              // which nudged the page on the first tap.
              event.preventDefault()
              event.currentTarget.focus({ preventScroll: true })
              event.currentTarget.setPointerCapture(event.pointerId)
              setFromPointer(event)
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) setFromPointer(event)
            }}
            onKeyDown={onKey}
            style={{ touchAction: 'pan-y' }}
            className="relative flex cursor-ew-resize select-none flex-col gap-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <div className="relative h-10 overflow-hidden rounded-md bg-surface-raised">
            {rise !== null && <div className="absolute inset-y-0 left-0 bg-bg/70" style={{ width: pct(hourOf(rise)) }} />}
            {set !== null && <div className="absolute inset-y-0 right-0 bg-bg/70" style={{ left: pct(hourOf(set)) }} />}
            {solunar.minor_periods.flatMap((period) =>
              segments(period, timezone).map(([start, end]) => (
                <div
                  key={`minor-${period.start}-${start}`}
                  className={cx('absolute inset-y-2 rounded bg-tier-high/70 transition-opacity', picked !== null && minor !== period && 'opacity-60')}
                  style={{ left: pct(start), width: pct(end - start) }}
                />
              )),
            )}
            {solunar.major_periods.flatMap((period) =>
              segments(period, timezone).map(([start, end]) => (
                <div
                  key={`major-${period.start}-${start}`}
                  className={cx('absolute inset-y-1 rounded bg-tier-prime transition-opacity', picked !== null && major !== period && 'opacity-60')}
                  style={{ left: pct(start), width: pct(end - start) }}
                />
              )),
            )}
            </div>
            {tideLine && (
              <div className="relative h-7">
                <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 h-full w-full">
                  <path d={tideLine} fill="none" strokeWidth={2} vectorEffect="non-scaling-stroke" className="stroke-rain" />
                </svg>
                <span className="absolute left-0 top-0 rounded bg-surface/80 px-1 text-[0.625rem] font-semibold uppercase tracking-wide text-rain">Tide</span>
              </div>
            )}
            {/* Now stays marked while another time is picked. */}
            {picked !== null && (
              <div className="absolute inset-y-0 w-px bg-text/40" style={{ left: pct(hourOf(nowMs)) }} />
            )}
            <div className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-text" style={{ left: pct(hourOf(t)) }}>
              <span className="absolute left-1/2 top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-text ring-2 ring-surface" />
            </div>
          </div>
          <div aria-hidden="true" className="relative h-4 text-xs tabular-nums text-text-muted">
            {[0, 6, 12, 18].map((hour) => (
              <span key={hour} className="absolute -translate-x-1/2 first:translate-x-0" style={{ left: pct(hour) }}>
                {['12a', '6a', '12p', '6p'][hour / 6]}
              </span>
            ))}
          </div>
          <p className="text-xs text-text-muted">
            Drag along the bar to see the sun, moon and feeding periods at any time today.
            {picked !== null && (
              <>
                {' '}
                <button type="button" onClick={() => setPicked(null)} className="font-semibold text-primary underline-offset-2 hover:underline">
                  Back to now
                </button>
              </>
            )}
          </p>
          <ul className="flex flex-col gap-1 text-sm">
            {[
              ...solunar.major_periods.map((period) => ({ period, kind: 'Major' })),
              ...solunar.minor_periods.map((period) => ({ period, kind: 'Minor' })),
            ]
              .sort((a, b) => new Date(a.period.start).getTime() - new Date(b.period.start).getTime())
              .map(({ period, kind }) => (
                <li key={`${kind}-${period.start}`} className="flex items-center gap-2">
                  <span aria-hidden="true" className={cx('h-2.5 w-2.5 rounded-sm', kind === 'Major' ? 'bg-tier-prime' : 'bg-tier-high/70')} />
                  <span className="w-12 font-semibold text-text">{kind}</span>
                  <span className="tabular-nums text-text-muted">
                    {timeIn(timezone, period.start)} – {timeIn(timezone, period.end)}
                  </span>
                </li>
              ))}
          </ul>
        </section>
      )}
    </div>
  )
}
