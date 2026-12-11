import { SectionIcon } from '@/app/components/section-icon'
import type { ForecastEnvelope } from './forecast-card'
import { Card } from './ui'
import { cx } from './ui/cx'
import { requestUnits } from '@/lib/request-units'
import { timeIn } from './sky-shared'
import { SkyDay } from './sky-day'

export { Moon } from './sky-shared'

/**
 * Two pieces built from data apps/api already computes in
 * `conditions` (astronomy is pure computation, so it is always there):
 *
 * - `WeatherAlerts`: NWS alerts for the spot (Small Craft Advisory,
 *   Gale Warning, Rip Current Statement...), shown first, colored by
 *   severity, with the full text one tap away. apps/api drops NWS test
 *   messages and cancellations before they get here.
 * - `SunAndMoon`: the daylight arc (sunrise to sunset, with the sun's
 *   position now), the moon drawn in its actual phase, and a 24-hour
 *   solunar bar with the major and minor feeding periods.
 *
 * Every time is shown in the location's own timezone.
 */

export type WeatherAlert = {
  event: string
  severity: string
  headline: string
  description: string
  expires?: string | null
}

type Period = { start: string; end: string }

export type SkyConditions = {
  /** polar: 'night' (the sun doesn't rise today) or 'day' (it doesn't set):
   * far-north Alaska. Sunrise and sunset then aren't real events. */
  sun_times?: { sunrise: string; sunset: string; polar?: 'night' | 'day' | null } | null
  twilight?: { civil_dawn: string; civil_dusk: string } | null
  lunar?: { moonrise: string; moonset: string; age_days: number } | null
  solunar?: {
    major_periods: Period[]
    minor_periods: Period[]
    moon_phase: string
    illumination_pct: number
    rating: string
  } | null
  alerts?: WeatherAlert[] | null
}

const SEVERITY_STYLE: Record<string, string> = {
  Extreme: 'border-nogo-border bg-nogo-bg text-nogo-text',
  Severe: 'border-nogo-border bg-nogo-bg text-nogo-text',
  Moderate: 'border-marginal-border bg-marginal-bg text-marginal-text',
}

// Most serious first; anything NWS doesn't grade (or Saltline's own
// heads-ups) after the graded ones.
const SEVERITY_RANK: Record<string, number> = { Extreme: 0, Severe: 1, Moderate: 2, Minor: 3 }
const SEVERITY_DOT: Record<string, string> = {
  Extreme: 'bg-nogo-text',
  Severe: 'bg-nogo-text',
  Moderate: 'bg-marginal-text',
}

function AlertIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 shrink-0">
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
      <path d="M12 9v4M12 17h.01" />
    </svg>
  )
}

function Until({ alert, timezone }: { alert: WeatherAlert; timezone: string }) {
  if (!alert.expires) return null
  return <span className="font-semibold opacity-80"> · until {timeIn(timezone, alert.expires, true)}</span>
}

/**
 * Every alert for the spot in one card, however many there are (NWS
 * warnings, red tide, runoff, storms, rule changes, MPAs, holidays):
 * closed, it shows the most serious one and names the rest; open, it
 * lists them all, most serious first, each with its full text a tap
 * away. Colored by the most serious alert.
 */
export function WeatherAlerts({ alerts, timezone }: { alerts: WeatherAlert[]; timezone: string }) {
  if (alerts.length === 0) return null
  const sorted = [...alerts].sort(
    (a, b) => (SEVERITY_RANK[a.severity] ?? 4) - (SEVERITY_RANK[b.severity] ?? 4),
  )
  const [top, ...rest] = sorted
  const many = rest.length > 0

  return (
    <section aria-label={many ? `${sorted.length} alerts` : 'Alert'}>
      <details
        className={cx(
          'collapsible group rounded-lg border px-4 py-3 shadow-card',
          SEVERITY_STYLE[top.severity] ?? 'border-primary/40 bg-primary-tint text-text',
        )}
      >
        <summary className="flex cursor-pointer items-start gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring">
          <AlertIcon />
          {/* Open, the list below repeats the top alert: the summary just counts them. */}
          {many && <span className="hidden flex-1 font-bold group-open:inline">{sorted.length} alerts</span>}
          <span className={cx('flex min-w-0 flex-1 flex-col gap-0.5', many && 'group-open:hidden')}>
            <span className="font-bold">
              {top.event}
              <Until alert={top} timezone={timezone} />
            </span>
            <span className="text-sm opacity-90">{top.headline}</span>
            {many && (
              <span className="text-xs font-semibold opacity-90">
                +{rest.length} more: {rest.map((alert) => alert.event).join(' · ')}
              </span>
            )}
          </span>
          <span className="mt-1 shrink-0 text-xs font-semibold underline-offset-2 group-open:hidden">
            {many ? `All ${sorted.length}` : 'Details'}
          </span>
        </summary>

        {many ? (
          <ul className="mt-3 flex flex-col divide-y divide-current/20 border-t border-current/20">
            {sorted.map((alert) => (
              <li key={`${alert.event}-${alert.headline}`}>
                <details className="group/item py-2">
                  <summary className="flex cursor-pointer items-start gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring">
                    <span
                      aria-hidden="true"
                      className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', SEVERITY_DOT[alert.severity] ?? 'bg-primary')}
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-sm font-bold">
                        {alert.event}
                        <Until alert={alert} timezone={timezone} />
                      </span>
                      <span className="text-sm opacity-90">{alert.headline}</span>
                    </span>
                    {alert.description && (
                      <span className="mt-0.5 shrink-0 text-xs font-semibold group-open/item:hidden">More</span>
                    )}
                  </summary>
                  {alert.description && (
                    <p className="ml-4.5 mt-2 whitespace-pre-line break-words text-sm opacity-90">{alert.description}</p>
                  )}
                </details>
              </li>
            ))}
          </ul>
        ) : (
          top.description && (
            <p className="mt-3 whitespace-pre-line break-words border-t border-current/20 pt-3 text-sm opacity-90">
              {top.description}
            </p>
          )
        )}
      </details>
    </section>
  )
}

export function SunAndMoon({ forecast, now }: { forecast: ForecastEnvelope; now: Date }) {
  const sky = (forecast.conditions ?? {}) as SkyConditions
  const timezone = forecast.location.timezone
  if (!sky.sun_times && !sky.solunar) return null

  return (
    <Card className="tint-dusk flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="section-label flex items-center gap-2"><SectionIcon title="Sun & moon" />Sun &amp; moon</h2>
        {sky.solunar && (
          <span className="text-xs text-text-muted">
            Solunar rating:{' '}
            <span className="font-bold text-text">{sky.solunar.rating}</span>
          </span>
        )}
      </div>

      <SkyDay
        sky={sky}
        timezone={timezone}
        nowMs={now.getTime()}
        tides={forecast.tides?.predictions ?? []}
        hours={forecast.hourly_outlook?.hours ?? []}
        units={requestUnits()}
      />
    </Card>
  )
}

const WAXING = new Set(['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous'])

/** Moon age (days into the cycle) from a phase name and % lit -- enough
 * to draw the moon for a day when only those two are known. */
export function moonAge(phase: string, illuminationPct: number): number {
  const cycle = 29.530588
  const lit = Math.min(1, Math.max(0, illuminationPct / 100))
  const angle = Math.acos(1 - 2 * lit) // 0 at new, pi at full
  const fraction = angle / (2 * Math.PI)
  return (WAXING.has(phase) ? fraction : 1 - fraction) * cycle
}
