import { type NextRequest, NextResponse } from 'next/server'
import { internalApiFetch, InternalApiError } from '@/lib/internal-api-client'
import { requireSessionUserId } from '@/lib/require-session-user-id'
import { reportError, type SpotReport } from '@/lib/spot-reports'

export const dynamic = 'force-dynamic'

/**
 * BFF for filing an angler report: `POST { location_id, kind, note }` to
 * apps/api's `/v1/locations/{location_id}/reports` as the signed-in
 * angler. apps/api validates the kind, cleans the note and enforces the
 * per-account limits; this only forwards the three fields it needs.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const userId = await requireSessionUserId()
  if (typeof userId !== 'string') return userId

  const body = (await request.json().catch(() => null)) as { location_id?: unknown; kind?: unknown; note?: unknown } | null
  const locationId = typeof body?.location_id === 'string' ? body.location_id : ''
  if (!locationId || locationId.length > 64) {
    return NextResponse.json({ error: 'unknown location' }, { status: 400 })
  }

  try {
    const report = await internalApiFetch<SpotReport>(`/v1/locations/${encodeURIComponent(locationId)}/reports`, {
      method: 'POST',
      body: { kind: body?.kind, note: typeof body?.note === 'string' ? body.note : null },
      userId,
    })
    return NextResponse.json(report, { status: 201 })
  } catch (err) {
    const status = err instanceof InternalApiError ? err.status : 502
    const detail = err instanceof Error ? err.message : undefined
    return NextResponse.json({ error: reportError(status, detail) }, { status })
  }
}
