import { internalApiFetch } from '@/lib/internal-api-client'
import type { SpotReport } from '@/lib/spot-reports'
import { SpotReportsPanel } from './spot-reports-panel'

/**
 * "Angler reports" for a spot: what anglers say is going on there that no
 * data feed knows (dredging, a closed pier, a tournament, weed, dirty
 * water). Streams in under the alerts; signed-in only. A failure to load
 * shows nothing rather than an error: it's an extra, not the forecast.
 */
export async function SpotReports({ locationId, userId }: { locationId: string; userId: string }) {
  const reports = await internalApiFetch<SpotReport[]>(`/v1/locations/${encodeURIComponent(locationId)}/reports`, {
    userId,
  }).catch(() => null)
  if (reports === null) return null
  return <SpotReportsPanel locationId={locationId} reports={reports} />
}
