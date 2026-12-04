import { expect, test } from '@playwright/test'

test('deleting a catch asks first, and Cancel keeps it', async ({ page, baseURL }) => {
  // Two days ago: outside the conditions-snapshot window, so logging it
  // never waits on live weather services.
  const caughtAt = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString()
  const species = `Test pompano ${Date.now()}`
  const created = await page.request.post('/api/catches', {
    headers: { Origin: new URL(baseURL!).origin },
    data: { location_id: 'wrightsville-beach-nc', species, caught_at: caughtAt },
  })
  expect(created.ok(), await created.text()).toBeTruthy()

  await page.goto('/log')
  const remove = page.getByRole('button', { name: new RegExp(`^Delete ${species} catch`) })
  await remove.click()
  const confirm = page.getByRole('group', { name: 'Confirm delete' })
  await expect(confirm).toContainText(/be undone/)
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  await expect(confirm).toHaveCount(0)
  await expect(page.getByText(species)).toBeVisible()

  await remove.click()
  await page.getByRole('group', { name: 'Confirm delete' }).getByRole('button', { name: 'Yes, delete' }).click()
  await expect(page.getByText(species)).toHaveCount(0)
  await page.reload()
  await expect(page.getByText(species)).toHaveCount(0)
})
