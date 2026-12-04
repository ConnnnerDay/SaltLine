import { expect, test } from '@playwright/test'
import { dots, loneDot, openNorthCarolinaMap } from './map'

test.describe('spot map', () => {
  test('clicking a dot picks that spot', async ({ page }) => {
    await openNorthCarolinaMap(page)
    const { label, x, y } = await loneDot(page)
    await page.mouse.click(x, y)
    await expect(dots(page).and(page.getByLabel(label, { exact: true }))).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('The 3 closest spots to your pin')).toHaveCount(0)
  })

  test('a near miss snaps to the closest dot instead of dropping a pin', async ({ page }) => {
    await openNorthCarolinaMap(page)
    const { label, x, y } = await loneDot(page)
    // Outside the 28px button, inside the map's 24px snap radius.
    await page.mouse.click(x - 18, y)
    await expect(dots(page).and(page.getByLabel(label, { exact: true }))).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('The 3 closest spots to your pin')).toHaveCount(0)
  })

  test('a tap inland drops a pin and lists the 3 closest spots', async ({ page }) => {
    await openNorthCarolinaMap(page)
    const { x, y } = await loneDot(page)
    await page.mouse.click(x - 60, y)
    const heading = page.getByText('The 3 closest spots to your pin')
    await expect(heading).toBeVisible()
    const list = heading.locator('xpath=ancestor::div[@aria-live="polite"]').getByRole('listitem')
    await expect(list).toHaveCount(3)
  })

  test('a tap far from every spot explains instead of pinning', async ({ page }) => {
    await page.goto('/locations')
    const map = page.locator('svg title').locator('..')
    await map.scrollIntoViewIfNeeded()
    const box = (await map.boundingBox())!
    // The middle of the whole-US map is Kansas: hundreds of miles inland.
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.45)
    await expect(page.getByRole('status').filter({ hasText: /far from any spot/ })).toBeVisible()
    await expect(page.getByText('The 3 closest spots to your pin')).toHaveCount(0)
  })

  test('zoom buttons zoom in and back out', async ({ page }) => {
    const map = await openNorthCarolinaMap(page)
    const before = await map.getAttribute('viewBox')
    await page.getByRole('button', { name: 'Zoom in' }).click()
    await expect(map).not.toHaveAttribute('viewBox', before!)
    await page.getByRole('button', { name: 'Show the whole view' }).click()
    await expect(map).toHaveAttribute('viewBox', before!)
  })

  test('the keyboard zooms and pans the map', async ({ page }) => {
    const map = await openNorthCarolinaMap(page)
    const whole = (await map.getAttribute('viewBox'))!
    const frame = page.getByRole('group', { name: /^Spot map\./ })
    await frame.focus()
    await page.keyboard.press('+')
    await expect(map).not.toHaveAttribute('viewBox', whole)
    const zoomed = (await map.getAttribute('viewBox'))!
    await page.keyboard.press('ArrowLeft')
    await expect(map).not.toHaveAttribute('viewBox', zoomed)
    const [x1] = (await map.getAttribute('viewBox'))!.split(' ').map(Number)
    expect(x1).toBeLessThan(Number(zoomed.split(' ')[0]))
    await page.keyboard.press('0')
    await expect(map).toHaveAttribute('viewBox', whole)
  })
})
