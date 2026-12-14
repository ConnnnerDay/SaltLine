import { expect, test } from '@playwright/test'

test('"/" jumps to the fish search, but not while typing elsewhere', async ({ page }) => {
  await page.goto('/fish')
  const search = page.getByRole('searchbox', { name: 'Search fish' })
  // Keyboard shortcuts exist once the page's scripts have run.
  await page.waitForLoadState('networkidle')
  await page.keyboard.press('/')
  await expect(search).toBeFocused()
  await page.keyboard.type('drum/')
  // Inside the box, "/" is just a character.
  await expect(search).toHaveValue('drum/')
})

test('the You pages move through the bar under the header', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/preferences')
  const sidebar = page.getByRole('navigation', { name: 'You' })
  await expect(sidebar.getByRole('link', { name: /Fishing profile/ })).toHaveAttribute('aria-current', 'page')
  await sidebar.getByRole('link', { name: /Permits & licenses/ }).click()
  await expect(page).toHaveURL(/\/preferences\/permits$/)
  await expect(page.getByRole('heading', { name: 'Permits, tags & licenses' })).toBeVisible()
})

test('Ctrl+K jumps straight to a fish or a saved spot', async ({ page }) => {
  await page.goto('/saved')
  // Signed in and hydrated once the header's button shows.
  await expect(page.getByRole('button', { name: /Jump to/ })).toBeVisible()
  await page.keyboard.press('Control+k')
  const box = page.getByRole('combobox', { name: 'Jump to a page, spot or fish' })
  await expect(box).toBeFocused()
  await box.fill('red drum')
  await expect(page.getByRole('option').first()).toContainText('Red drum')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/fish\/red-drum$/)

  // The header button opens it too.
  await page.getByRole('button', { name: /Jump to/ }).click()
  await expect(box).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(box).toBeHidden()
})

test('the quick-jump fish list needs a session', async ({ playwright, baseURL }) => {
  const anonymous = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } })
  expect((await anonymous.get('/api/fish-index')).status()).toBe(401)
  await anonymous.dispose()
})

test('fish photos resolve only for catalogue ids, and only to their own image', async ({ request }) => {
  const known = await request.get('/api/fish-photo/red-drum', { maxRedirects: 0 })
  expect(known.status()).toBe(302)
  expect(known.headers().location).toMatch(/\/species\/red-drum\.jpg$/)
  for (const id of ['constructor', '__proto__', 'not-a-fish', '..%2F..%2Fetc']) {
    expect((await request.get(`/api/fish-photo/${id}`, { maxRedirects: 0 })).status()).toBe(404)
  }
})

test('each catch in the log shows its fish photo', async ({ page }) => {
  // A fresh test account: log one first.
  await page.goto('/log?location=wrightsville-beach-nc')
  await page.getByLabel('Species').fill('Red drum')
  await page.getByRole('button', { name: 'Log catch' }).click()
  const photo = page.locator('main img[src^="/api/fish-photo/"]').first()
  await expect(photo).toBeVisible()
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
})

test('a fish card\'s rig opens its details, which link to the rig\'s own page', async ({ page }) => {
  // The old Gear tab's link lands on Biting, which now holds the rigs.
  await page.goto('/forecast/wrightsville-beach-nc#gear', { timeout: 120_000 })
  const tabs = page.getByRole('tablist', { name: 'Forecast sections' })
  await expect(tabs.getByRole('tab', { name: 'Biting' })).toHaveAttribute('aria-selected', 'true', { timeout: 60_000 })
  await expect(tabs.getByRole('tab', { name: 'Gear' })).toHaveCount(0)
  await expect(tabs.getByRole('tab', { name: 'Rules' })).toBeVisible()
  // Rig details start folded; the rig named on a card opens its entry.
  const howTo = page.getByRole('link', { name: 'How to tie it, fish it and its knots' }).first()
  await expect(howTo).toBeHidden()
  // The first visible rig link is on the top "What's biting" card.
  const rigLink = page.locator('a[href^="/fish/rigs/"]:visible').first()
  const rigName = (await rigLink.textContent())!.trim()
  await rigLink.click()
  await expect(page).toHaveURL(/\/forecast\/wrightsville-beach-nc/)
  const entry = page.locator('details[id^="rig-"][open]', { hasText: rigName })
  await expect(entry).toBeVisible()
  await expect(entry.getByRole('link', { name: 'How to tie it, fish it and its knots' })).toBeInViewport()
  await entry.getByRole('link', { name: 'How to tie it, fish it and its knots' }).click()
  await expect(page).toHaveURL(/\/fish\/rigs\/[a-z-]+$/)
  await expect(page.getByRole('heading', { name: 'How to tie it' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Guide' }).getByRole('link', { name: 'Rigs & knots' })).toHaveAttribute('aria-current', 'page')
})

test('a rig page only exists for a real rig', async ({ page }) => {
  for (const slug of ['constructor', '__proto__', 'not-a-rig']) {
    const response = await page.goto(`/fish/rigs/${slug}`)
    expect(response?.status(), slug).toBe(404)
  }
})

test('the bait guide is its own Guide page, and a link to a folded bait opens it', async ({ page }) => {
  await page.goto('/fish/bait#bait-sand-fleas', { timeout: 120_000 })
  await expect(page.getByRole('heading', { name: 'Catch your own bait', level: 1 })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Guide' }).getByRole('link', { name: 'Bait' })).toHaveAttribute('aria-current', 'page')
  const card = page.locator('#bait-sand-fleas')
  await expect(card.getByText('Set the rake just below them', { exact: false })).toBeVisible()
  // Rigs & knots points here rather than repeating it.
  await page.goto('/fish/rigs')
  await page.getByRole('link', { name: /Catch your own bait/ }).click()
  await expect(page).toHaveURL(/\/fish\/bait$/)
})

test('a permit number is masked until its owner asks, and can be removed', async ({ page }) => {
  await page.goto('/preferences/permits')
  await page.getByLabel('Permit, tag or license').selectOption('tx-red-drum-tag')
  await page.getByLabel('Number on the license, tag or permit').fill('TX-24681357')
  const nextYear = new Date(Date.now() + 200 * 86_400_000).toISOString().slice(0, 10)
  await page.getByLabel('Expires').fill(nextYear)
  await page.getByRole('button', { name: 'Add permit' }).click()
  const number = page.getByRole('button', { name: 'Show full number' })
  await expect(number).toHaveText('•••• 1357')
  await number.click()
  await expect(page.getByRole('button', { name: 'Hide number' })).toHaveText('TX-24681357')
  // Removing asks first; Cancel keeps it.
  await page.getByRole('button', { name: 'Remove', exact: true }).first().click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('button', { name: 'Hide number' })).toHaveCount(1)
  await page.getByRole('button', { name: 'Remove', exact: true }).first().click()
  await page.getByRole('button', { name: 'Yes, remove' }).click()
  await expect(page.getByRole('button', { name: /Show full number|Hide number/ })).toHaveCount(0)
})

test('pages send the security headers that keep other sites out', async ({ request }) => {
  const res = await request.get('/login')
  const h = res.headers()
  expect(h['x-frame-options']).toBe('DENY')
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'")
  expect(h['cross-origin-opener-policy']).toBe('same-origin')
  expect(h['cross-origin-resource-policy']).toBe('same-origin')
  expect(h['x-content-type-options']).toBe('nosniff')
})
