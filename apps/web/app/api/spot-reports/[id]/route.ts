import { NextResponse } from 'next/server'
import { internalApiFetch, InternalApiError } from '@/lib/internal-api-client'
import { requireSessionUserId } from '@/lib/require-session-user-id'
import { reportError } from '@/lib/spot-reports'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ id: string }> }

/** Take down your own report (apps/api answers 404 for anyone else's). */
export async function DELETE(_request: Request, { params }: Props): Promise<NextResponse> {
  const userId = await requireSessionUserId()
  if (typeof userId !== 'string') return userId
  const { id } = await params
  if (!/^\d{1,12}$/.test(id)) return NextResponse.json({ error: reportError(404) }, { status: 404 })

  try {
    await internalApiFetch<void>(`/v1/reports/${id}`, { method: 'DELETE', userId })
    return new NextResponse(null, { status: 204 })
  } catch (err) {
    const status = err instanceof InternalApiError ? err.status : 502
    return NextResponse.json({ error: reportError(status) }, { status })
  }
}
