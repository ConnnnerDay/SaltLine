import { NextResponse } from 'next/server'
import { fetchForecast } from '@/lib/get-forecast'
import { InternalApiError } from '@/lib/internal-api-client'
import { requireSessionUserId } from '@/lib/require-session-user-id'

export const dynamic = 'force-dynamic'

/** A curated id or a dropped pin (`pt_<lat>_<lng>`): letters, digits,
 * `_`, `-` and `.` only, so nothing else reaches apps/api's path. */
const LOCATION_ID = /^[A-Za-z0-9_.-]{1,80}$/

/**
 * Today's forecast for one spot, for profile setup's home-spot preview
 * (app/onboarding/profile-setup.tsx). Signed-in only, the same as the
 * forecast page itself, and personalized for the caller (their own
 * limits); never cached by the browser or a proxy.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const userId = await requireSessionUserId()
  if (typeof userId !== 'string') return userId
  const { id } = await params
  if (!LOCATION_ID.test(id)) return NextResponse.json({ error: 'unknown location' }, { status: 404 })
  try {
    const forecast = await fetchForecast(id, userId)
    return NextResponse.json(forecast, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    const status = err instanceof InternalApiError && err.status === 404 ? 404 : 502
    return NextResponse.json({ error: 'could not load the forecast' }, { status })
  }
}
