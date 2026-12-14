import { SectionIcon } from '@/app/components/section-icon'
import { requestUnits } from '@/lib/request-units'
import { degrees, height, heightRange, speed, speedRange, visibility } from '@/lib/units'
import type { Preferences } from '@/app/api/preferences/route'
import { limitsFor } from '@/lib/fishing-style'
import { compassLabel, todaysBestRange, VERDICT_TEXT, type ForecastEnvelope } from './forecast-card'
import { Moon, moonAge } from './sky'
import { WeatherIcon } from './weather-icon'
import { WindArrow } from './wind-arrow'
import { localMidnight, TideDay } from './tide-day'
import { currentTime } from '@/lib/clock'
import { Card } from './ui'
import { cx } from './ui/cx'

/**
 * "Next few days": apps/api's per-day outlook (`conditions.days`, from
 * the NWS marine zone forecast -- usually 5 days), one tile per day, so
 * a user can pick the best day to go. Each tile: the verdict in its
 * color with the score as a meter, wind and seas, the moon in that day's
 * phase with the solunar rating, and the day's high/low tides (tide
 * predictions only cover the first few days). The best-scoring day (or
 * days, when tied) is outlined; for a signed-in user, days over their limits (or a typical
 * limit for the craft they fish from) are tagged.
 */

export type DayOutlook = {
  date: string
  label: string
  wind_range_kt: [number, number] | null
  wind_direction: string | null
  wave_range_ft: [number, number] | null
  /** The day's near-shore waves (hourly NWS grid), when forecast. */
  shore_wave_range_ft?: [number, number] | null
  score: number | null
  verdict: keyof typeof VERDICT_TEXT
  moon_phase: string
  illumination_pct: number
  solunar_rating: string
  tides: { time: string; kind: 'high' | 'low'; height_ft: number }[]
  high_f?: number | null
  low_f?: number | null
  sky?: string | null
  short_forecast?: string | null
  precip_pct?: number | null
  /** apps/api's best stretch of the day: dawn or dusk, with why. */
  best_window?: { start: string; end: string; reasons: string[] } | null
  /** Set by the signed-in angler's profile: why this day is over their
   * wind/surf limits (the verdict is already a level lower for it). */
  comfort_reasons?: string[] | null
  /** Why the wind marks the day down for how they fish ("hard fly
   * casting"), from apps/api's `method_wind`. */
  method_wind?: string | null
  /** Stretches the forecast gives visibility under 1 nm, or under the
   * angler's own `fog_limit_nm`: hour by hour, never the whole day. */
  fog?: { start: string; end: string; min_nm: number }[] | null
  fog_limit_nm?: number | null
  /** Stretches with a forecast chance of thunder: hour by hour. */
  storms?: { start: string; end: string; max_pct: number }[] | null
  /** Stretches with gusts over 25 kt, or over the angler's `gust_limit_kt`. */
  gusts?: { start: string; end: string; peak: number }[] | null
  gust_limit_kt?: number | null
  /** Stretches with waves over the angler's `surf_limit_ft`. */
  surf_over?: { start: string; end: string; peak: number }[] | null
  surf_limit_ft?: number | null
  /** Stretches with a rain chance over the angler's `rain_limit_pct`. */
  rain_over?: { start: string; end: string; peak: number }[] | null
  rain_limit_pct?: number | null
  /** Stretches the wind blows off the land at 5 kt or more. */
  offshore_wind?: { start: string; end: string; peak: number }[] | null
  /** Stretches the wind (10 kt+) blows against the running tide at
   * `current_station`: steep chop in inlets and channels. */
  wind_against_current?: { start: string; end: string; kind: string; wind_kt: number; current_kt: number }[] | null
  current_station?: string | null
  /** Heavy rain that day or the day before: a note for inshore anglers. */
  muddy_water?: string | null
  /** Three or more days out: the hours and best window can shift. */
  rough?: boolean
}

const METER: Record<string, string> = {
  Excellent: 'bg-go-text',
  Good: 'bg-go-text',
  Fair: 'bg-marginal-text',
  Challenging: 'bg-accent',
  Poor: 'bg-danger-text',
  Unknown: 'bg-text-muted',
}

/** A NOAA current station's place, without its offset ("Fort Macon,
 * 0.6 mile SE of" is near Fort Macon). */
function stationPlace(name: string): string {
  return name.replace(/,\s*[\d.]+\s*(mi|mile|miles|nmi|n\.mi)\b.*$/i, '').trim()
}

export function NextDays({
  forecast,
  profile = null,
}: {
  forecast: ForecastEnvelope
  profile?: Preferences | null
}) {
  const units = requestUnits()
  const days = ((forecast.conditions as { days?: DayOutlook[] } | null)?.days ?? []).filter(
    (day) => day.score !== null || day.wind_range_kt || day.wave_range_ft,
  )
  if (days.length < 2) return null

  const timezone = forecast.location.timezone
  const tideTime = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: 'numeric', minute: '2-digit' })
  const fogHour = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: 'numeric' })
  const spanText = (span: { start: string; end: string }) =>
    `${fogHour.format(new Date(span.start))}–${fogHour.format(new Date(span.end))}`
  const dateLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  // The top score; tied days all get the tag ("Tied best"), and if every
  // day ties there is no best day to point out.
  const scores = days.map((day) => day.score).filter((score): score is number => score !== null)
  const topScore = scores.length ? Math.max(...scores) : null
  const topCount = days.filter((day) => day.score === topScore).length
  const hasBest = topScore !== null && topCount < days.length
  const limits = limitsFor(profile)
  const kayak = profile?.fishing_types?.includes('kayak') ?? false
  // From shore: the waves at the beach, not the seas miles out.
  const fromShore = ['surf', 'wade', 'pier', 'bridge', 'jetty', 'dock'].includes(profile?.fishing_types?.[0] ?? 'surf')
  const shoreWaves = (day: DayOutlook) => (fromShore ? (day.shore_wave_range_ft ?? null) : null)
  const afloat = kayak || (profile?.fishing_types?.includes('inshore') ?? false)
  // One height scale for every card's tide curve, so the days compare.
  const tideHeights = days.flatMap((day) => day.tides.map((tide) => tide.height_ft))
  const tideRange: [number, number] = tideHeights.length
    ? [Math.min(...tideHeights), Math.max(...tideHeights)]
    : [0, 1]
  const nowMs = currentTime().getTime()
  // Today's window comes from the hourly outlook, the same one the
  // "Best window today" callout and saved-spot cards use; later days keep
  // the day outlook's dawn/dusk window.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(nowMs)
  const todayRange = todaysBestRange(forecast, nowMs)
  const windowFor = (day: DayOutlook) =>
    day.date === today && todayRange !== undefined ? todayRange : (day.best_window ?? null)
  const overLimit = (day: DayOutlook) =>
    Boolean(
      (limits.wind && day.wind_range_kt && day.wind_range_kt[1] > limits.wind.value) ||
        (limits.waves &&
          (shoreWaves(day) ?? day.wave_range_ft) &&
          (shoreWaves(day) ?? day.wave_range_ft)![1] > limits.waves.value),
    )

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="section-label flex items-center gap-2"><SectionIcon title="Next few days" />Next few days</h2>
        <span className="text-xs text-text-muted">From the NWS marine forecast</span>
      </div>
      <ol className="no-scrollbar -mx-5 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pb-1 pt-3 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0">
        {days.map((day) => {
          const isBest = hasBest && day.score === topScore
          return (
            <li
              key={day.date}
              className={cx(
                'relative flex w-[64%] shrink-0 snap-start flex-col gap-2.5 rounded-md border bg-surface-raised p-3.5 sm:w-auto',
                isBest ? 'border-primary ring-1 ring-primary' : 'border-border',
              )}
            >
              <div className="flex items-baseline justify-between gap-2 whitespace-nowrap">
                <span className="font-bold text-text">{day.label}</span>
                <span className="text-xs text-text-muted">
                  {dateLabel.format(new Date(`${day.date}T12:00:00Z`))}
                </span>
              </div>
              {day.rough && (
                <p
                  className="-mt-1.5 text-xs text-text-muted"
                  title="Three or more days out, the forecast's hours and best time often shift before the day comes."
                >
                  Further out: times can shift
                </p>
              )}
              {isBest && (
                <span className="absolute -top-2.5 left-3 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-contrast">
                  {topCount > 1 ? 'Tied best' : 'Best day'}
                </span>
              )}
              <div className="flex flex-col gap-1">
                <span className={cx('font-serif text-2xl leading-none', VERDICT_TEXT[day.verdict])}>
                  {day.verdict}
                </span>
                {day.score !== null && (
                  <span className="flex items-center gap-2">
                    <span aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-full bg-border">
                      <span className={cx('bar-grow-x block h-full rounded-full', METER[day.verdict])} style={{ width: `${day.score}%` }} />
                    </span>
                    <span className="text-xs font-semibold tabular-nums text-text">{day.score}</span>
                  </span>
                )}
              </div>
              {day.short_forecast && (
                <div className="flex items-center gap-2" title={day.short_forecast}>
                  <WeatherIcon sky={day.sky} className="h-14 w-14" />
                  <span className="flex flex-col text-xs leading-tight">
                    <span className="font-semibold tabular-nums text-text">
                      {day.high_f != null && day.low_f != null ? (
                        <>
                          {degrees(day.high_f, units)}
                          <span className="font-normal text-text-muted">
                            {' / '}
                            {degrees(day.low_f, units)}
                          </span>
                        </>
                      ) : day.low_f != null ? (
                        // Evening: the forecast has only tonight left.
                        <span className="font-normal text-text-muted">Low {degrees(day.low_f, units)}</span>
                      ) : day.high_f != null ? (
                        <>High {degrees(day.high_f, units)}</>
                      ) : (
                        '—'
                      )}
                    </span>
                    <span className="line-clamp-1 text-text-muted">
                      {day.precip_pct ? `Up to ${day.precip_pct}% rain` : day.short_forecast}
                    </span>
                  </span>
                </div>
              )}
              <dl className="flex flex-col gap-0.5 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-text-muted">Wind</dt>
                  <dd className="flex items-center justify-end gap-1 whitespace-nowrap text-right font-semibold tabular-nums text-text">
                    {day.wind_range_kt && <WindArrow direction={day.wind_direction} />}
                    {day.wind_range_kt
                      ? `${day.wind_direction ? `${compassLabel(day.wind_direction)} ` : ''}${speedRange(day.wind_range_kt, units)}`
                      : '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-text-muted">{shoreWaves(day) ? 'Waves near shore' : 'Seas'}</dt>
                  <dd className="whitespace-nowrap text-right font-semibold tabular-nums text-text">
                    {shoreWaves(day)
                      ? heightRange(shoreWaves(day)!, units)
                      : day.wave_range_ft
                        ? heightRange(day.wave_range_ft, units)
                        : '—'}
                  </dd>
                </div>
              </dl>
              {day.comfort_reasons && day.comfort_reasons.length > 0 && (
                <p className="text-xs leading-snug text-marginal-text">
                  Over your limits: {day.comfort_reasons.join('; ')}
                </p>
              )}
              {day.method_wind && (
                <p className="text-xs leading-snug text-marginal-text">
                  For how you fish: {day.method_wind}
                </p>
              )}
              {day.fog && day.fog.length > 0 && (
                <p className="text-xs leading-snug text-marginal-text">
                  Fog possible{' '}
                  {day.fog
                    .map((span) => `${fogHour.format(new Date(span.start))}–${fogHour.format(new Date(span.end))}`)
                    .join(', ')}
                  , down to {visibility(Math.min(...day.fog.map((span) => span.min_nm)), units)}. It can come and go faster than forecast.
                </p>
              )}
              {day.gusts && day.gusts.length > 0 && (
                <p className="text-xs leading-snug text-marginal-text">
                  {day.gust_limit_kt != null ? `Gusts over your ${speed(day.gust_limit_kt, units)} limit ` : 'Gusts '}
                  {day.gusts.map((span) => spanText(span)).join(', ')} (up to{' '}
                  {speed(Math.max(...day.gusts.map((span) => span.peak)), units)})
                </p>
              )}
              {day.surf_over && day.surf_over.length > 0 && (
                <p className="text-xs leading-snug text-marginal-text">
                  Near-shore waves over your {height(day.surf_limit_ft ?? 0, units)} limit{' '}
                  {day.surf_over.map((span) => spanText(span)).join(', ')} (up to{' '}
                  {height(Math.max(...day.surf_over.map((span) => span.peak)), units)})
                </p>
              )}
              {day.rain_over && day.rain_over.length > 0 && (
                <p className="text-xs leading-snug text-marginal-text">
                  Rain chance over your {day.rain_limit_pct}% limit{' '}
                  {day.rain_over.map((span) => spanText(span)).join(', ')} (up to{' '}
                  {Math.round(Math.max(...day.rain_over.map((span) => span.peak)))}%)
                </p>
              )}
              {kayak && day.offshore_wind && day.offshore_wind.length > 0 && (
                <p className="text-xs leading-snug text-marginal-text">
                  Wind off the land {day.offshore_wind.map((span) => spanText(span)).join(', ')} (up to{' '}
                  {speed(Math.max(...day.offshore_wind.map((span) => span.peak)), units)}): it pushes a kayak away from
                  shore, so paddling back is into the wind.
                </p>
              )}
              {afloat &&
                day.wind_against_current?.map((span) => (
                  <p key={span.start} className="text-xs leading-snug text-marginal-text">
                    Wind against the {span.kind === 'ebb' ? 'outgoing' : 'incoming'} tide {spanText(span)}
                    {day.current_station ? ` near ${stationPlace(day.current_station)}` : ''} ({speed(span.wind_kt, units)}{' '}
                    wind on a {span.current_kt.toFixed(1)} kt current): inlets and channels stand up in steep, close chop.
                  </p>
                ))}
              {day.muddy_water && <p className="text-xs leading-snug text-text-muted">{day.muddy_water}</p>}
              {day.storms && day.storms.length > 0 && (
                <p className="text-xs leading-snug text-nogo-text">
                  Thunderstorms possible{' '}
                  {day.storms
                    .map((span) => `${fogHour.format(new Date(span.start))}–${fogHour.format(new Date(span.end))}`)
                    .join(', ')}{' '}
                  (up to {Math.round(Math.max(...day.storms.map((span) => span.max_pct)))}% chance). Off the water if you hear thunder.
                </p>
              )}
              {(() => {
                const window = windowFor(day)
                if (!window || new Date(window.end).getTime() <= nowMs) return null
                const why = day.date === today && todayRange ? window.reasons.join(' · ') : window.reasons.slice(1).join(' · ') || window.reasons[0]
                return (
                  <p className="rounded-md bg-primary-tint px-2.5 py-1.5 text-xs leading-snug text-text">
                    <span className="font-bold text-primary">
                      Go {tideTime.format(new Date(window.start))}–{tideTime.format(new Date(window.end))}
                    </span>
                    {why && <span className="block text-text-muted">{why}</span>}
                  </p>
                )
              })()}
              {overLimit(day) && (
                <span className="w-fit rounded-full bg-marginal-bg px-2 py-0.5 text-xs font-semibold text-marginal-text">
                  Over your limits
                </span>
              )}
              <div className="flex items-center gap-2 border-t border-border pt-2.5">
                <Moon ageDays={moonAge(day.moon_phase, day.illumination_pct)} className="h-10 w-10" />
                <span className="flex flex-col text-xs leading-tight">
                  <span className="font-semibold text-text">{day.moon_phase}</span>
                  <span className="text-text-muted">Solunar {day.solunar_rating.toLowerCase()}</span>
                </span>
              </div>
              {day.tides.length >= 2 ? (
                <TideDay
                  tides={day.tides}
                  startMs={localMidnight(day.date, timezone)}
                  timeZone={timezone}
                  range={tideRange}
                  nowMs={nowMs}
                  units={units}
                />
              ) : day.tides.length === 1 ? (
                <p className="flex justify-between gap-2 text-xs tabular-nums text-text-muted">
                  <span>{day.tides[0].kind === 'high' ? 'High' : 'Low'}</span>
                  <span className="text-text">{tideTime.format(new Date(day.tides[0].time))}</span>
                </p>
              ) : null}
            </li>
          )
        })}
      </ol>
    </Card>
  )
}
