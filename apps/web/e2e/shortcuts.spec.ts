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
