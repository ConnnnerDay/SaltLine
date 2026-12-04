import { expect, test } from '@playwright/test'

test('"/" jumps to the fish search, but not while typing elsewhere', async ({ page }) => {
  await page.goto('/fish')
  const search = page.getByRole('searchbox', { name: 'Search fish' })
  await page.keyboard.press('/')
  await expect(search).toBeFocused()
  await page.keyboard.type('drum/')
  // Inside the box, "/" is just a character.
  await expect(search).toHaveValue('drum/')
})

test('the You pages have a sidebar on a wide screen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/preferences')
  const sidebar = page.getByRole('navigation', { name: 'You' })
  await expect(sidebar.getByRole('link', { name: /Fishing profile/ })).toHaveAttribute('aria-current', 'page')
  await sidebar.getByRole('link', { name: /Permits & licenses/ }).click()
  await expect(page).toHaveURL(/\/preferences\/permits$/)
  await expect(page.getByRole('heading', { name: 'Permits, tags & licenses' })).toBeVisible()
})
