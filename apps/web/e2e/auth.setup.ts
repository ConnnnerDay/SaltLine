import { expect, test as setup } from '@playwright/test'

/** A brand-new account for this run: its own saved spots and catches, so
 * no test ever reads someone else's data. */
setup('sign up a fresh test account', async ({ page, baseURL }) => {
  const email = `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`
  const origin = new URL(baseURL!).origin
  const signUp = await page.request.post('/api/auth/sign-up/email', {
    headers: { Origin: origin },
    data: { email, password: `E2e-${Math.random().toString(36).slice(2)}-Pass1!`, name: 'E2E angler' },
  })
  expect(signUp.ok(), await signUp.text()).toBeTruthy()

  // Two saved spots: the Undo test removes one and puts it back.
  for (const location_id of ['wrightsville-beach-nc', 'cape-hatteras-nc']) {
    const saved = await page.request.post('/api/saved-locations', {
      headers: { Origin: origin },
      data: { location_id },
    })
    expect(saved.ok(), await saved.text()).toBeTruthy()
  }

  await page.context().storageState({ path: 'e2e/.auth/user.json' })
})
