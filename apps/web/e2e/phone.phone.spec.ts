import { expect, test } from '@playwright/test'
import { dots, loneDot, openNorthCarolinaMap } from './map'

test('fish filters fold behind a button on a phone', async ({ page }) => {
  await page.goto('/fish')
  const toggle = page.locator('button[aria-controls="fish-filters"]')
  await expect(toggle).toBeVisible()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('#fish-filters')).toBeHidden()
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('#fish-filters')).toBeVisible()
})

test('tapping a dot picks it on a touch screen', async ({ page }) => {
  await openNorthCarolinaMap(page)
  const { label, x, y } = await loneDot(page)
  await page.touchscreen.tap(x, y)
  await expect(dots(page).and(page.getByLabel(label, { exact: true }))).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('The 3 closest spots to your pin')).toHaveCount(0)
})

test('crowded dots group on the whole-country map, and a group zooms in', async ({ page }) => {
  await page.goto('/locations')
  const map = page.locator('svg title').locator('..')
  await map.scrollIntoViewIfNeeded()
  const groups = page.getByRole('button', { name: /^\d+ spots \(.*\): zoom in$/ })
  await expect(groups.first()).toBeVisible()
  const whole = (await map.getAttribute('viewBox'))!
  const singlesBefore = await dots(page).count()
  const box = (await groups.first().boundingBox())!
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  await expect(map).not.toHaveAttribute('viewBox', whole)
  await expect.poll(() => dots(page).count()).toBeGreaterThan(singlesBefore)
})

test('the account is a "You" tab on a phone, and re-tapping a tab goes to the top', async ({ page }) => {
  await page.goto('/fish')
  const tabs = page.getByRole('navigation', { name: 'Main' })
  // No account icon up in the header corner on a phone.
  await expect(page.getByRole('button', { name: /Account menu/ })).toBeHidden()
  await page.mouse.wheel(0, 3000)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await tabs.getByRole('link', { name: 'Guide' }).tap()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)

  await tabs.getByRole('link', { name: 'You' }).tap()
  await expect(page).toHaveURL(/\/account$/)
  await expect(tabs.getByRole('link', { name: 'You' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeAttached()
})

test('the You pages switch from the bar under the header on a phone', async ({ page }) => {
  await page.goto('/account')
  const bar = page.getByRole('navigation', { name: 'You' })
  await expect(bar.getByRole('link', { name: 'Account' })).toHaveAttribute('aria-current', 'page')
  await bar.getByRole('link', { name: /Your data/ }).tap()
  await expect(page).toHaveURL(/\/account\/data$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Your data' })).toBeVisible()
  await expect(bar.getByRole('link', { name: /Your data/ })).toHaveAttribute('aria-current', 'page')
})

test('the catch log shows one part at a time on a phone', async ({ page }) => {
  await page.goto('/log?location=wrightsville-beach-nc')
  const show = page.getByRole('group', { name: 'Show' })
  // Came from "Log a catch": the form first.
  await expect(show.getByRole('button', { name: 'Log a catch' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Log catch' })).toBeVisible()
  await show.getByRole('button', { name: /^Your log/ }).tap()
  await expect(page.getByRole('button', { name: 'Log catch' })).toBeHidden()
  await expect(page.getByRole('heading', { name: /^Your log/ })).toBeVisible()
})

test('the fish guide shows a short first page on a phone', async ({ page }) => {
  await page.goto('/fish')
  const cards = page.locator('main ul li:visible a[href^="/fish/"]')
  await expect(cards).toHaveCount(12)
  await page.getByRole('button', { name: /^Show 12 more/ }).tap()
  await expect(cards).toHaveCount(24)
})

test('the forecast tabs stay pinned under the header while scrolling', async ({ page }) => {
  await page.goto('/forecast/wrightsville-beach-nc', { timeout: 120_000 })
  const tabs = page.getByRole('tablist', { name: 'Forecast sections' })
  await expect(tabs).toBeVisible({ timeout: 60_000 })
  await page.mouse.wheel(0, 2500)
  // Pinned in the bar under the header, on the line below the spot's name.
  await expect.poll(async () => (await tabs.boundingBox())?.y ?? -1).toBeLessThan(130)
  await expect.poll(async () => (await tabs.boundingBox())?.y ?? -1).toBeGreaterThan(56)
})

test('re-tapping the open forecast tab goes back to the top of its panel', async ({ page }) => {
  await page.goto('/forecast/wrightsville-beach-nc#conditions', { timeout: 120_000 })
  const tabs = page.getByRole('tablist', { name: 'Forecast sections' })
  await expect(tabs).toBeVisible({ timeout: 60_000 })
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  const deep = await page.evaluate(() => window.scrollY)
  expect(deep).toBeGreaterThan(1000)
  await tabs.getByRole('tab', { name: /Conditions/ }).tap()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(deep - 500)
  await expect(tabs.getByRole('tab', { name: /Conditions/ })).toHaveAttribute('aria-selected', 'true')
})
