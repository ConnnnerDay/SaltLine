import { NextResponse, type NextRequest } from 'next/server'
import { CLIENT_IP_HEADER, clientIp } from '@/lib/client-ip'
import { SharedWindow } from '@/lib/shared-limit'
import { API_CSP, NONCE_HEADER, newNonce, pageCsp } from '@/lib/csp'

/**
 * Abuse protection at the front of the app (Next.js "proxy", formerly
 * middleware). It does not stop a volumetric DDoS -- that needs a network
 * shield in front (Cloudflare, Vercel's firewall), see apps/web/README.md
 * "Abuse protection" -- but it keeps one client from running up the
 * app's expensive work:
 *
 * 1. Resolves a trustworthy client IP (lib/client-ip.ts) and passes it on
 *    in CLIENT_IP_HEADER, overwriting whatever the client sent; Better
 *    Auth's sign-in/sign-up limits read that header (lib/auth.ts).
 * 2. Caps request bodies to the app's own API routes (64 KB is far more
 *    than any form here sends) and refuses bodies of unknown length.
 * 3. Per-IP request limits, tightest where a request fans out to
 *    upstream weather/tide services: forecasts, spot lookups, fish pages.
 *    /api/auth is left to Better Auth's own per-route limits.
 * 4. The Content Security Policy (lib/csp.ts), with a fresh nonce per
 *    page view, so only the app's own scripts run.
 */

const CSP_OPTIONS = {
  dev: process.env.NODE_ENV === 'development',
  https: (process.env.NEXT_PUBLIC_SITE_URL ?? '').startsWith('https://') || process.env.VERCEL === '1',
}

const MAX_BODY_BYTES = 64 * 1024

// Counted in the database (lib/shared-limit.ts), so the limits hold
// across every server instance and restart.
const HEAVY = new SharedWindow('heavy', 60, 60_000) // forecasts and lookups
const API = new SharedWindow('api', 120, 60_000)
const PAGES = new SharedWindow('pages', 240, 60_000)
// Link prefetches never reach the proxy (see `config.matcher`).

function tierFor(path: string): SharedWindow | null {
  if (path.startsWith('/api/auth/')) return null
  if (
    path.startsWith('/forecast/') ||
    path.startsWith('/share/') ||
    // Fish pages fetch the catalogue and regulations; the rig guide
    // (/fish/rigs) is static how-to content, an ordinary page.
    (path.startsWith('/fish/') && !path.startsWith('/fish/rigs')) ||
    path.startsWith('/api/locations/')
  ) {
    return HEAVY
  }
  if (path.startsWith('/api/')) return API
  return PAGES
}

function tooMany(path: string, retryAfter: number): NextResponse {
  const headers = { 'Retry-After': String(retryAfter) }
  return path.startsWith('/api/')
    ? NextResponse.json({ error: 'too many requests' }, { status: 429, headers })
    : new NextResponse('Too many requests. Wait a minute and try again.', {
        status: 429,
        headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' },
      })
}

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname
  const ip = clientIp(request.headers)

  if (path.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    const length = request.headers.get('content-length')
    if (length === null && request.headers.has('transfer-encoding')) {
      return NextResponse.json({ error: 'length required' }, { status: 411 })
    }
    if (length !== null && Number(length) > MAX_BODY_BYTES) {
      return NextResponse.json({ error: 'request too large' }, { status: 413 })
    }
  }

  const tier = tierFor(path)
  const wait = tier ? await tier.hit(ip) : null
  if (wait) return tooMany(path, wait)

  const headers = new Headers(request.headers)
  headers.set(CLIENT_IP_HEADER, ip)
  if (path.startsWith('/api/')) {
    const response = NextResponse.next({ request: { headers } })
    response.headers.set('Content-Security-Policy', API_CSP)
    return response
  }
  // Next reads the nonce from the request's CSP and stamps its scripts
  // with it; the browser gets the same policy on the response.
  const nonce = newNonce()
  const csp = pageCsp(nonce, CSP_OPTIONS)
  headers.set(NONCE_HEADER, nonce)
  headers.set('Content-Security-Policy', csp)
  const response = NextResponse.next({ request: { headers } })
  response.headers.set('Content-Security-Policy', csp)
  return response
}

export const config = {
  // Everything except build assets, static files and the router's link
  // prefetches. Next strips the prefetch headers from `request.headers`
  // here, so the proxy can't tell a prefetch from a page view; only a
  // matcher can. A genuine prefetch carries both `rsc` and
  // `next-router-prefetch` and renders only up to the route's loading
  // boundary (no forecast assembly). Without this, every link on screen
  // (the nav bars, a saved spot's forecast) counted as a full page view
  // and ate the visitor's forecast allowance.
  //
  // A request that sends `next-router-prefetch` without `rsc` is served
  // as a full page by Next, so it still goes through the limits (B), and
  // nothing under /api ever skips the proxy (C).
  matcher: [
    // A: not a prefetch.
    {
      source:
        '/((?!_next/static|_next/image|favicon\\.ico|sw\\.js|manifest\\.webmanifest|.*\\.(?:png|jpg|jpeg|webp|svg|ico|woff2?|css|js|map|txt|json)$).*)',
      missing: [{ type: 'header', key: 'next-router-prefetch' }],
    },
    // B: claims to be a prefetch but isn't a router (RSC) request.
    {
      source:
        '/((?!_next/static|_next/image|favicon\\.ico|sw\\.js|manifest\\.webmanifest|.*\\.(?:png|jpg|jpeg|webp|svg|ico|woff2?|css|js|map|txt|json)$).*)',
      has: [{ type: 'header', key: 'next-router-prefetch' }],
      missing: [{ type: 'header', key: 'rsc' }],
    },
    // C: the API, always, whatever headers a request claims: its limits,
    // the body cap and the trusted client IP (Better Auth's sign-in
    // limits key on it) must never be skippable.
    '/api/:path*',
  ],
}
