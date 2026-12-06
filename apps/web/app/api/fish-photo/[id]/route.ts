import { NextResponse } from 'next/server'
import { SPECIES_PHOTOS } from '@/app/components/species-photo'

/**
 * A fish's photo by catalogue id, as a redirect to the image itself:
 * lets the catch log show a thumbnail per catch without shipping the
 * whole photo table (lib/species-photos.json) to the browser. Only ids
 * in that table resolve, and only to the URL stored there, so this
 * can't be used to redirect anywhere else. The photos are the same
 * openly licensed ones the fish guide shows; nothing user-specific.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await params
  const photo = Object.hasOwn(SPECIES_PHOTOS, id) ? SPECIES_PHOTOS[id] : undefined
  if (!photo) return new NextResponse(null, { status: 404 })
  const target = photo.src.startsWith('/') ? new URL(photo.src, process.env.NEXT_PUBLIC_SITE_URL || request.url) : new URL(photo.src)
  const response = NextResponse.redirect(target, 302)
  response.headers.set('Cache-Control', 'public, max-age=86400')
  return response
}
