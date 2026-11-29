import { type NextRequest, NextResponse } from 'next/server'
import { internalApiFetch, InternalApiError } from '@/lib/internal-api-client'
import { requireSessionUserId } from '@/lib/require-session-user-id'
import { reportError, type SpotReport } from '@/lib/spot-reports'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ id: string }> }

/** "Still there" (`{ still_there: true }`) or "cleared" on someone else's report. */
export async function POST(request: NextRequest, { params }: Props): Promise<NextResponse> {
  const userId = await requireSessionUserId()
  if (typeof userId !== 'string') return userId
  const { id } = await params
  if (!/^\d{1,12}$/.test(id)) return NextResponse.json({ error: reportError(404) }, { status: 404 })
  const body = (await request.json().catch(() => null)) as { still_there?: unknown } | null
  if (typeof body?.still_there !== 'boolean') {
    return NextResponse.json({ error: reportError(422) }, { status: 400 })
  }

  try {
    const report = await internalApiFetch<SpotReport>(`/v1/reports/${id}/vote`, {
      method: 'POST',
      body: { still_there: body.still_there },
      userId,
    })
    return NextResponse.json(report)
  } catch (err) {
    const status = err instanceof InternalApiError ? err.status : 502
    const detail = err instanceof Error ? err.message : undefined
    return NextResponse.json({ error: reportError(status, detail) }, { status })
  }
}
