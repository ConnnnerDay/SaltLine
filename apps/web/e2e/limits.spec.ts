import { expect, test } from '@playwright/test'

// Sign-in limits are counted atomically in the database
// (lib/shared-limit.ts): a burst of parallel guesses gets no more tries
// than slow ones would, and the count is shared by every server instance.
test('a burst of parallel password guesses gets at most 5 tries a minute', async ({ playwright, baseURL }) => {
  const api = await playwright.request.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
    extraHTTPHeaders: { Origin: new URL(baseURL!).origin },
  })
  const email = `burst-${Date.now()}@example.com`
  const statuses = await Promise.all(
    Array.from({ length: 15 }, (_, i) =>
      api
        .post('/api/auth/sign-in/email', { data: { email, password: `wrong-guess-${i}-xx` } })
        .then((res) => res.status()),
    ),
  )
  const tried = statuses.filter((status) => status === 401).length
  expect(tried).toBeGreaterThan(0)
  expect(tried).toBeLessThanOrEqual(5)
  expect(statuses.filter((status) => status === 429).length).toBe(15 - tried)
  await api.dispose()
})
