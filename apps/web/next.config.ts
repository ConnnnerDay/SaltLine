import type { NextConfig } from 'next'

// R3 skeleton note (still true): no rewrites/env wiring to apps/api here.
// The browser must never call FastAPI directly (docs/CANONICAL_ROADMAP.md)
// — the signed internal request path from this BFF to apps/api is a
// server-side-only fetch (lib/internal-api-client.ts), not a rewrite.

// Security headers for every response. The Content Security Policy isn't
// here: it carries a fresh nonce per page view, so proxy.ts sets it
// (lib/csp.ts). `Permissions-Policy` scopes `geolocation` to `self` for
// the "use my location" button (app/components/use-my-location-button.tsx);
// `geolocation=()` silently broke it. Camera and microphone stay closed.

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Sprint 38 ("PWA baseline"): retries a soft (client-side) navigation,
  // prefetch, or Server Action once connectivity returns instead of
  // throwing, and exposes the `useOffline` hook (app/offline-banner.tsx)
  // -- see node_modules/next/dist/docs/01-app/02-guides/
  // offline-support.md. This only covers already-hydrated, in-app
  // navigation; a hard reload or a fresh/installed launch still needs a
  // real network response for the HTML itself, which is what
  // public/sw.js (registered by app/service-worker-registration.tsx)
  // separately provides. Experimental per Next 16's own docs -- no
  // stable alternative exists yet for this exact behavior.
  experimental: {
    useOffline: true,
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'interest-cohort=(), geolocation=(self), microphone=(), camera=()',
          },
          { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
          // Another site can't hold a handle to our window (no
          // window.opener tricks, no cross-window leaks) or pull our
          // responses into its pages. Sign-in redirects rather than
          // opening popups, so nothing here needs a cross-origin window.
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
          // Safe to send unconditionally: browsers ignore HSTS response
          // headers received over plain HTTP (dev), so this has no
          // effect until the app is actually served over TLS.
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=31536000; includeSubDomains',
          },
        ],
      },
      {
        // The service worker script itself must never be served stale
        // -- a cached /sw.js would mean the browser's update check
        // (which byte-compares a fresh fetch against the installed
        // worker) never sees a real change, silently freezing every
        // client on the first-ever version of the caching logic.
        source: '/sw.js',
        headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }],
      },
    ]
  },
}

export default nextConfig
