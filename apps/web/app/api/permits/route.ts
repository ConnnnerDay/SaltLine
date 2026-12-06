import { type NextRequest, NextResponse } from 'next/server'
import { internalApiFetch, InternalApiError } from '@/lib/internal-api-client'
import { requireSessionUserId } from '@/lib/require-session-user-id'

export const dynamic = 'force-dynamic'

/** A permit, tag, stamp or license on the signed-in angler's profile. */
export type UserPermit = {
  id: number
  permit_id: string
  name: string
  issuer: string
  url: string
  states: string[]
  /** null when the server can't decrypt it (its key isn't configured). */
  number: string | null
  expires_on: string
  expired: boolean
  added_at: string
}

/** One permit anyone can add (apps/api `/v1/permits`). */
export type CatalogPermit = {
  id: string
  name: string
  issuer: string
  url: string
  states: string[]
}

/**
 * BFF proxy for `/v1/me/permits` (same pattern and auth check as
 * app/api/saved-locations/route.ts). Permit numbers only ever travel
 * between this angler's browser, this proxy and apps/api; `DELETE` lives
 * in `[id]/route.ts`.
 */
export async function GET(): Promise<NextResponse> {
  const userId = await requireSessionUserId()
  if (typeof userId !== 'string') return userId
  try {
    const permits = await internalApiFetch<UserPermit[]>('/v1/me/permits', { userId })
    return NextResponse.json(permits, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    const status = err instanceof InternalApiError ? err.status : 502
    return NextResponse.json({ error: 'could not load your permits' }, { status })
  }
}

/** apps/api's own validation message for a 422 ("this one has already
 * expired"), else a generic one. */
function validationMessage(err: InternalApiError): string {
  try {
    const detail = JSON.parse(err.bodyText)?.detail
    const msg = Array.isArray(detail) ? detail[0]?.msg : null
    if (typeof msg === 'string') return msg.replace(/^Value error, /, '')
  } catch {
    // fall through
  }
  return 'check the number and expiration date'
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const userId = await requireSessionUserId()
  if (typeof userId !== 'string') return userId
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'invalid request' }, { status: 400 })
  }
  const { permit_id, number, expires_on } = body as Record<string, unknown>
  try {
    const saved = await internalApiFetch<UserPermit>('/v1/me/permits', {
      method: 'POST',
      body: { permit_id, number, expires_on },
      userId,
    })
    return NextResponse.json(saved, { status: 201 })
  } catch (err) {
    const status = err instanceof InternalApiError ? err.status : 502
    const message =
      err instanceof InternalApiError && status === 422
        ? validationMessage(err)
        : status === 409
          ? 'that permit is already on file: remove it to replace it'
          : status === 403
            ? 'you’ve reached the limit of 60 permits'
            : 'could not save that permit'
    return NextResponse.json({ error: message }, { status })
  }
}
