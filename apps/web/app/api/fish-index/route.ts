import { NextResponse } from 'next/server'
import { internalApiFetch } from '@/lib/internal-api-client'
import { requireSessionUserId } from '@/lib/require-session-user-id'

export const dynamic = 'force-dynamic'

/** Every catalogue fish's id and name, for the quick-jump box
 * (app/components/quick-jump.tsx). Signed-in only, like the fish guide. */
export async function GET(): Promise<NextResponse> {
  const userId = await requireSessionUserId()
  if (typeof userId !== 'string') return userId
  const species = await internalApiFetch<{ id: string; name: string }[]>('/v1/species').catch(() => null)
  if (!species) return NextResponse.json({ error: 'could not load fish' }, { status: 502 })
  return NextResponse.json(
    species.map((fish) => ({ id: fish.id, name: fish.name })),
    { headers: { 'Cache-Control': 'private, max-age=3600' } },
  )
}
