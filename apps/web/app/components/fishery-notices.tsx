import { SectionIcon } from '@/app/components/section-icon'
import type { ForecastEnvelope } from './forecast-card'

type FisheryNotice = {
  title: string
  fishery: string
  action: string
  published: string
  effective: string | null
  url: string
}

const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const dateLabel = (iso: string) => day.format(new Date(`${iso}T12:00:00Z`))

/** apps/api's `conditions.fishery_notices`: NOAA Fisheries' recent rules
 * for this region's federal waters (closures, seasons, limit changes),
 * from the Federal Register. */
export function fisheryNoticesOf(forecast: ForecastEnvelope): FisheryNotice[] {
  return (forecast.conditions as { fishery_notices?: FisheryNotice[] } | null)?.fishery_notices ?? []
}

/**
 * "Federal rule changes" under Size & bag limits: each recent NOAA
 * Fisheries rule with its fishery, action and dates, linked to the full
 * notice. State waters can differ, and the card says so.
 */
export function FisheryNotices({ forecast, heading = true }: { forecast: ForecastEnvelope; heading?: boolean }) {
  const notices = fisheryNoticesOf(forecast)
  if (notices.length === 0) return null
  return (
    <section className="flex flex-col gap-2">
      {heading && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 className="section-label flex items-center gap-2"><SectionIcon title="Federal rule changes" />Federal rule changes</h3>
          <span className="text-xs text-text-muted">NOAA Fisheries, last 60 days</span>
        </div>
      )}
      <ul className="flex flex-col divide-y divide-border">
        {notices.map((notice) => (
          <li key={notice.url || notice.title} className="flex flex-col gap-0.5 py-2">
            <a href={notice.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-text no-underline hover:underline">
              {notice.title}
            </a>
            {notice.fishery && <span className="text-xs text-text-muted">{notice.fishery}</span>}
            <span className="text-xs text-text-muted">
              {notice.action} · published {dateLabel(notice.published)}
              {notice.effective && `, effective ${dateLabel(notice.effective)}`}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-text-muted">
        Federal waters only (beyond 3 miles; 9 off Texas and Florida&apos;s Gulf coast). State waters can have
        different rules.
      </p>
    </section>
  )
}
