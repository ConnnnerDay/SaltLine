import { expect, test } from '@playwright/test'

test('removing a saved spot can be undone', async ({ page }) => {
  await page.goto('/saved')
  const remove = page.getByRole('button', { name: 'Remove Cape Hatteras from saved spots' })
  await remove.click()
  await expect(remove).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(remove).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Remove Cape Hatteras from saved spots' })).toBeVisible()
})
