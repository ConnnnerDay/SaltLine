import { expect, type Locator, type Page } from '@playwright/test'

/** The /locations spot map, narrowed to North Carolina. */
export async function openNorthCarolinaMap(page: Page): Promise<Locator> {
  await page.goto('/locations')
  await page.getByRole('button', { name: 'Atlantic', exact: true }).click()
  await page.getByRole('button', { name: 'NC', exact: true }).click()
  const map = page.locator('svg title').locator('..')
  await map.scrollIntoViewIfNeeded()
  await expect(dots(page).first()).toBeVisible()
  return map
}

/** The map's spot dots (absolute buttons labelled "Name, ST"). */
export function dots(page: Page): Locator {
  return page.locator('button.absolute[aria-pressed][aria-label*=", "]')
}

/** The dot whose nearest neighbour is farthest away, with its centre, so a
 * tap just beside it can't be mistaken for a tap near another dot. */
export async function loneDot(page: Page): Promise<{ label: string; x: number; y: number }> {
  const all = await dots(page).evaluateAll((buttons) =>
    buttons.map((b) => {
      const r = b.getBoundingClientRect()
      return { label: b.getAttribute('aria-label') ?? '', x: r.x + r.width / 2, y: r.y + r.height / 2 }
    }),
  )
  expect(all.length).toBeGreaterThan(1)
  const gap = (d: (typeof all)[number]) =>
    Math.min(...all.filter((o) => o !== d).map((o) => Math.hypot(o.x - d.x, o.y - d.y)))
  return all.reduce((best, d) => (gap(d) > gap(best) ? d : best))
}
