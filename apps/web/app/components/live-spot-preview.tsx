import Link from 'next/link'
import { LocationForecastSummary } from '@/app/saved/saved-locations-list'
import { fetchForecast } from '@/lib/get-forecast'
import type { ForecastEnvelope } from './forecast-card'

/**
 * The landing page's "right now" card: today's real forecast for one
 * public spot (the same one /share/ serves to anyone), drawn with the
 * saved-spot card's summary, so a visitor sees what Saltline gives them
 * before signing up. Live data only: if the forecast can't be fetched,
 * nothing renders -- never a made-up example score (see app/page.tsx).
 */
export async function LiveSpotPreview({ locationId, label }: { locationId: string; label: string }) {
  let forecast: ForecastEnvelope | null = null
  try {
    forecast = await fetchForecast(locationId)
  } catch {
    return null
  }
  if (!forecast?.conditions?.score) return null

  return (
    <div className="flex w-full flex-col gap-3 rounded-xl border border-border bg-surface p-5 shadow-card">
      <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-text-muted">
        <span className="relative flex h-2 w-2" aria-hidden="true">
          <span className="live-ping absolute inline-flex h-full w-full rounded-full bg-tier-prime opacity-60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-tier-prime" />
        </span>
        Right now at {label}
      </span>
      <LocationForecastSummary forecast={forecast} units="imperial" nowMs={Date.now()} />
      <Link
        href={`/share/${encodeURIComponent(locationId)}`}
        className="mt-1 text-sm font-semibold text-primary no-underline hover:underline"
      >
        See the full forecast →
      </Link>
    </div>
  )
}
