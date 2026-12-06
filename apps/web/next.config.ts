import type { NextConfig } from 'next'

// R3 skeleton note (still true): no rewrites/env wiring to apps/api here.
// The browser must never call FastAPI directly (docs/CANONICAL_ROADMAP.md)
// — the signed internal request path from this BFF to apps/api is a
// server-side-only fetch (lib/internal-api-client.ts), not a rewrite.

// Sprint 44's remaining "security hardening" piece (CSP + security
// headers), adapted from the legacy Flask app's `_set_security_headers`
// (app.py) rather than ported verbatim: apps/web has no third-party
// scripts or non-self image origins (unlike the legacy app's map
// tiles/CDN allowances), so this CSP is otherwise self-only, no
// allow-listed external hosts to grow stale. Fonts (Manrope/Instrument
// Serif, the original Saltline look) are self-hosted from public/fonts,
// so no Google Fonts allowance is needed either.
// `'unsafe-inline'` on `script-src`/`style-src` is
// still required without a nonce: Next.js inlines its hydration payload
// and (in dev) React's error-overlay styles, per
// node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md's
// "Without Nonces" section — nonce-based CSP is documented there as
// requiring *every* page to be dynamically rendered (no static
// prerendering), a real cost this app isn't paying yet for pages with no
// user data and no third-party scripts to justify it. `Permissions-Policy`
// scopes `geolocation` to `self` now that sprint 31's device-geolocation
// sub-item (`app/components/use-my-location-button.tsx`) actually uses
// it — first-party only, never a third-party embed, matching the
// legacy app's own `self`-scoped precedent for the same feature. This
// was found the hard way: the flat `geolocation=()` this policy shipped
// with before that feature existed silently broke it in a real browser
// (`Permissions policy violation`, not a JS error a type checker or
// unit test would catch) during this sprint's own end-to-end
// verification. `camera`/`microphone` stay fully closed — nothing in
// this app uses either.
const isDev = process.env.NODE_ENV === 'development'

// Only a site actually served over TLS may tell browsers to upgrade its
// requests to https. A self-hosted install on a plain-http LAN address
// (install.sh, http://192.168.x.x:5757) that sent
// `upgrade-insecure-requests` had every same-origin script and stylesheet
// rewritten to https://, which nothing serves -- the page rendered as bare,
// unstyled, non-interactive HTML (no search, no sign-up flow, no forecast
// navigation). Read at build time, when this config's headers() is
// evaluated; Vercel is always TLS.
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? ''
const servedOverHttps = SITE_URL.startsWith('https://') || process.env.VERCEL === '1'

const CSP_DIRECTIVES = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  // iNaturalist's photo hosts, for the CC-licensed photos in "Fish seen
  // nearby lately" (app/components/seen-nearby.tsx) -- nothing else.
  "img-src 'self' data: https://inaturalist-open-data.s3.amazonaws.com https://static.inaturalist.org",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  // Upgrading insecure requests only makes sense when this app is
  // actually served over TLS (see `servedOverHttps` above) -- in dev or
  // on a plain-http self-hosted install it makes the browser re-fetch
  // every same-origin asset over https://, which nothing is listening
  // on, breaking the page.
  ...(!isDev && servedOverHttps ? ['upgrade-insecure-requests'] : []),
]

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
          { key: 'Content-Security-Policy', value: CSP_DIRECTIVES.join('; ') },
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
