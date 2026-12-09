import { SectionIcon } from '@/app/components/section-icon'
import Link from 'next/link'
import { Card } from '@/app/components/ui'
import { cx } from '@/app/components/ui/cx'
import { todaysBestRange, VERDICT_TEXT, type ForecastEnvelope } from '@/app/components/forecast-card'
import type { DayOutlook } from '@/app/components/next-days'
import { localizeText, type Units } from '@/lib/units'

type Spot = { location_id: string; name: string; forecast: ForecastEnvelope | null }
type Window = { start: string; end: string; reasons: string[] }
type Day = DayOutlook & { best_window?: Window | null }

/**
 * "Best bet this week": across the angler's saved spots, the day and spot
 * with the best rating in the 5-day outlook (each forecast is already
 * rated for their main style and limits), and the best stretch of that
 * day from apps/api (`best_window`: dawn or dusk, with a tide turn or
 * feeding period). Ties go to the sooner day. Nothing shows without at
 * least one scored day.
 */
/** "YYYY-MM-DD" for *now* in *timezone*. */
function localDate(now: Date, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    now,
  )
}

/** Whole days from *today* to *date* (both "YYYY-MM-DD"). */
function daysFrom(today: string, date: string): number {
  return Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000)
}

export function BestBet({ spots, units, now = new Date() }: { spots: Spot[]; units: Units; now?: Date }) {
  // Ranked by date, not position: a forecast built before the spot's
  // midnight still starts with yesterday.
  const candidates = spots.flatMap((spot) => {
    const today = localDate(now, spot.forecast?.location.timezone ?? 'UTC')
    return ((spot.forecast?.conditions as { days?: Day[] } | null)?.days ?? [])
      .map((day) => ({ spot, day, index: daysFrom(today, day.date) }))
      .filter(({ day, index }) => day.score !== null && index >= 0)
  })
  if (candidates.length === 0) return null
  const best = candidates.reduce((top, next) =>
    (next.day.score ?? 0) > (top.day.score ?? 0) ||
    ((next.day.score ?? 0) === (top.day.score ?? 0) && next.index < top.index)
      ? next
      : top,
  )
  const { spot, day, index } = best
  const timezone = spot.forecast?.location.timezone ?? 'UTC'
  const clock = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: 'numeric', minute: '2-digit' })
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long' })
  const when = index === 0 ? 'Today' : index === 1 ? 'Tomorrow' : weekday.format(new Date(`${day.date}T12:00:00Z`))
  const style = (spot.forecast?.conditions?.score as { style?: string } | null | undefined)?.style
  // Today's best stretch is no use once it's over.
  // Today uses the hourly outlook, like the spot's own card; later days
  // the day outlook's dawn/dusk window.
  const todayRange = index === 0 && spot.forecast ? todaysBestRange(spot.forecast, now.getTime()) : undefined
  const candidate = todayRange !== undefined ? todayRange : (day.best_window ?? null)
  const window = candidate && new Date(candidate.end).getTime() > now.getTime() ? candidate : null

  return (
    <Card className="flex flex-col gap-2 border-primary/40">
      <h2 className="section-label flex items-center gap-2"><SectionIcon title="Best bet this week" />Best bet this week</h2>
      <p className="text-lg font-bold text-text">
        {when} at{' '}
        <Link href={`/forecast/${encodeURIComponent(spot.location_id)}`} className="no-underline hover:underline">
          {localizeText(spot.name, units)}
        </Link>
        {': '}
        <span className={cx(VERDICT_TEXT[day.verdict])}>{day.verdict}</span>{' '}
        <span className="text-base font-semibold text-text-muted">{day.score}/100</span>
      </p>
      {window && (
        <p className="text-sm text-text">
          <span className="font-semibold">
            {clock.format(new Date(window.start))} – {clock.format(new Date(window.end))}
          </span>
          <span className="text-text-muted"> · {window.reasons.join(' · ')}</span>
        </p>
      )}
      <p className="text-xs text-text-muted">
        The top day of the week across all your spots{style ? `, for ${style} fishing` : ''}.
        {spots.length < 2 && ' Save more spots to compare them.'}
      </p>
    </Card>
  )
}
