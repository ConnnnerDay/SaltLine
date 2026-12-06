import { expect, test, type Page } from '@playwright/test'

// The page CSP (lib/csp.ts) only runs scripts stamped with the request's
// nonce. These pages must work under it, with nothing of ours blocked.
const PAGES = [
  '/forecast/wrightsville-beach-nc',
  '/saved',
  '/locations',
  '/fish',
  '/fish/rigs',
  '/fish/rigs/fish-finder',
  '/log',
  '/account',
  '/preferences',
  '/preferences/permits',
  '/account/theme',
  '/account/data',
  '/offline',
]

function watchViolations(page: Page): string[] {
  const seen: string[] = []
  page.on('console', (msg) => {
    if (/Content Security Policy|Refused to (execute|load|apply)/i.test(msg.text())) seen.push(msg.text())
  })
  return seen
}

test('every page runs under the nonce CSP with nothing of ours blocked', async ({ page }) => {
  const violations = watchViolations(page)
  for (const path of PAGES) {
    const res = await page.goto(path)
    expect(res?.status(), path).toBeLessThan(400)
    const csp = res?.headers()['content-security-policy'] ?? ''
    expect(csp, path).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/)
    expect(csp, path).not.toContain("script-src 'self' 'unsafe-inline'")
    // Hydrated: client navigation works.
    await page.waitForLoadState('networkidle')
  }
  expect(violations).toEqual([])
})

test('each page view gets a different nonce', async ({ request }) => {
  const nonce = async () =>
    /'nonce-([^']+)'/.exec((await request.get('/login')).headers()['content-security-policy'] ?? '')?.[1]
  const [a, b] = [await nonce(), await nonce()]
  expect(a).toBeTruthy()
  expect(a).not.toBe(b)
})

test('markup injected into a page cannot run script', async ({ page }) => {
  // Stored XSS, simulated: the server's own HTML comes back with attacker
  // markup in it (as if user text had been rendered unescaped), under the
  // page's real CSP header.
  const payload =
    '<script>window.__pwned_script=1</script>' +
    '<img src="/x.png" onerror="window.__pwned_img=1">' +
    '<a id="pwn" href="javascript:window.__pwned_link=1">x</a>' +
    '<svg onload="window.__pwned_svg=1"></svg>'
  await page.route('**/fish', async (route) => {
    const res = await route.fetch()
    const body = (await res.text()).replace('<body', `<body data-x="1"><div>${payload}</div><span`)
    await route.fulfill({ response: res, body })
  })
  const violations = watchViolations(page)
  await page.goto('/fish', { waitUntil: 'commit' })
  // Click the javascript: link as soon as the parser has it, before React
  // hydrates (and may replace the stray markup).
  await page.waitForSelector('#pwn', { state: 'attached' })
  await page.evaluate(() => document.getElementById('pwn')?.click())
  await page.waitForLoadState('networkidle')
  const ran = await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>
    return [w.__pwned_script, w.__pwned_img, w.__pwned_link, w.__pwned_svg]
  })
  expect(ran).toEqual([undefined, undefined, undefined, undefined])
  // Blocked by the policy, not by luck.
  expect(violations.length).toBeGreaterThan(0)
  // The real app still hydrated and works around it.
  await expect(page.getByRole('searchbox', { name: 'Search fish' })).toBeVisible()
})
