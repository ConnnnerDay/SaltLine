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
