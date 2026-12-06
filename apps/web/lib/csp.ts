/**
 * The page Content Security Policy, built fresh for every page view by
 * proxy.ts.
 *
 * Scripts: only ones carrying this request's nonce run. Next.js reads the
 * nonce from this header and stamps it on its own scripts (framework,
 * page bundles, the inline hydration data); the root layout stamps it on
 * the theme script. Anything else is refused, so even if text from a user
 * ever made it into a page as markup, a <script>, an onerror= or a
 * javascript: link would not run. `'strict-dynamic'` lets the stamped
 * scripts load their own chunks.
 *
 * Styles: <style> and <link> need the nonce too. Inline style="" attributes
 * stay allowed (React writes them for widths, chart colors and the like);
 * they can't run code, and images (the only way CSS reaches the network)
 * are still limited to `img-src`.
 */
export const NONCE_HEADER = 'x-nonce'

export function newNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return btoa(String.fromCharCode(...bytes))
}

export function pageCsp(nonce: string, { dev, https }: { dev: boolean; https: boolean }): string {
  return [
    "default-src 'self'",
    // React's dev overlay needs eval; production never does.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    // 'strict-dynamic' would otherwise stop the service worker registering.
    "worker-src 'self'",
    // Dev: React's error overlay injects unstamped styles.
    dev ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    // iNaturalist's photo hosts, for the CC-licensed photos in "Fish seen
    // nearby lately" (app/components/seen-nearby.tsx) -- nothing else.
    "img-src 'self' data: https://inaturalist-open-data.s3.amazonaws.com https://static.inaturalist.org",
    "font-src 'self'",
    "connect-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Only on a site actually served over TLS (see next.config.ts): on a
    // plain-http install it sends every asset request to an https://
    // nothing listens on.
    ...(https && !dev ? ['upgrade-insecure-requests'] : []),
  ].join('; ')
}

/** API responses are data, never pages: nothing in them may load or run. */
export const API_CSP = "default-src 'none'; frame-ancestors 'none'"
