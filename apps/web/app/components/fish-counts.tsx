import { SectionIcon } from '@/app/components/section-icon'
import type { ForecastEnvelope } from './forecast-card'

type FishCount = { name: string; fish_id: string; count: number; last_year: number | null }
type FishCountReport = {
  site: string
  river: string
  days: number
  through: string
  counts: FishCount[]
  source: string
  source_url: string
}

/** How this week's count compares with the same week last year. */
export function versusLastYear(count: number, lastYear: number | null): string | null {
  if (lastYear === null) return null
  if (lastYear === 0) return 'none counted this week last year'
  const ratio = count / lastYear
  if (ratio >= 2) return `${ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1)}× last year`
  if (ratio >= 1.15) return `${Math.round((ratio - 1) * 100)}% ahead of last year`
  if (ratio > 0.87) return 'about the same as last year'
  return `${Math.round((1 - ratio) * 100)}% behind last year`
}

/**
 * "Fish counts" in Runs & migrations: last week's salmon and steelhead
 * over the nearest counting dam (apps/api's `conditions.fish_counts`, only
 * for spots near the mouth of the river they're running up), against the
 * same week last year. The numbers Northwest anglers plan around.
 */
export function FishCounts({ forecast, linkFish }: { forecast: ForecastEnvelope; linkFish: boolean }) {
  const report = (forecast.conditions as { fish_counts?: FishCountReport | null } | null)?.fish_counts
  if (!report || report.counts.length === 0) return null
  const through = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${report.through}T12:00:00Z`),
  )
  const number = new Intl.NumberFormat('en-US')

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="section-label flex items-center gap-2"><SectionIcon title="Fish counts" />Fish counts</h3>
        <span className="text-xs text-text-muted">
          {report.site}, last {report.days} days through {through}
        </span>
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {report.counts.map((row) => {
          const trend = versusLastYear(row.count, row.last_year)
          return (
            <li key={row.fish_id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
              <span className="font-semibold text-text">
                {linkFish ? (
                  <a href={`/fish/${row.fish_id}`} className="no-underline hover:underline">
                    {row.name}
                  </a>
                ) : (
                  row.name
                )}
              </span>
              <span className="text-sm text-text">
                <span className="font-bold tabular-nums">{number.format(row.count)}</span>
                {trend && <span className="text-text-muted"> · {trend}</span>}
              </span>
            </li>
          )
        })}
      </ul>
      <p className="text-xs text-text-muted">
        Counted over the fish ladders at {report.site} on the {report.river}; fish pass the river mouth a few days
        to a week earlier. Source:{' '}
        <a href={report.source_url} target="_blank" rel="noopener noreferrer">
          {report.source}
        </a>
        .
      </p>
    </section>
  )
}
