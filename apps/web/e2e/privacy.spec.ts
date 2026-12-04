import { expect, request, test, type APIRequestContext } from '@playwright/test'

/** No cookies: inside a test, a new request context would otherwise
 * start with the project's signed-in storage state. */
const SIGNED_OUT = { cookies: [], origins: [] }

/** A second, separate account: what it can see and touch of the first's. */
async function newAccount(baseURL: string, tag: string): Promise<APIRequestContext> {
  const api = await request.newContext({ baseURL, storageState: SIGNED_OUT, extraHTTPHeaders: { Origin: new URL(baseURL).origin } })
  const signUp = await api.post('/api/auth/sign-up/email', {
    data: {
      email: `e2e-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`,
      password: `E2e-${Math.random().toString(36).slice(2)}-Pass1!`,
      name: 'E2E other angler',
    },
  })
  expect(signUp.ok(), await signUp.text()).toBeTruthy()
  return api
}

test('one account cannot see or delete another account’s data', async ({ baseURL }) => {
  const owner = await newAccount(baseURL!, 'owner')
  const other = await newAccount(baseURL!, 'other')

  const caught = await owner.post('/api/catches', {
    data: {
      location_id: 'wrightsville-beach-nc',
      species: 'Private pompano',
      caught_at: new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString(),
    },
  })
  expect(caught.ok(), await caught.text()).toBeTruthy()
  const catchId = (await caught.json()).id
  const saved = await owner.post('/api/saved-locations', { data: { location_id: 'cape-hatteras-nc' } })
  expect(saved.ok(), await saved.text()).toBeTruthy()
  const savedId = (await saved.json()).id

  // The other account's lists and export never include them...
  expect(JSON.stringify(await (await other.get('/api/catches')).json())).not.toContain('Private pompano')
  const otherSaved = (await (await other.get('/api/saved-locations')).json()) as { id: number }[]
  expect(otherSaved.map((s) => s.id)).not.toContain(savedId)
  expect(await (await other.get('/api/account/export')).text()).not.toContain('Private pompano')

  // ...and deleting them by id fails without touching them.
  expect((await other.delete(`/api/catches/${catchId}`)).status()).toBe(404)
  expect((await other.delete(`/api/saved-locations/${savedId}`)).status()).toBe(404)
  expect(JSON.stringify(await (await owner.get('/api/catches')).json())).toContain('Private pompano')
  const ownerSaved = (await (await owner.get('/api/saved-locations')).json()) as { id: number }[]
  expect(ownerSaved.map((s) => s.id)).toContain(savedId)

  // A request from another site is refused even for the owner.
  const crossSite = await owner.delete(`/api/catches/${catchId}`, { headers: { Origin: 'https://evil.example' } })
  expect(crossSite.status()).toBe(403)
  const crossSiteNoOrigin = await owner.get('/api/catches', { headers: { Origin: '', 'Sec-Fetch-Site': 'cross-site' } })
  expect(crossSiteNoOrigin.status()).toBe(403)

  // Signed out: nothing.
  const anonymous = await request.newContext({ baseURL, storageState: SIGNED_OUT })
  for (const path of ['/api/catches', '/api/saved-locations', '/api/account/export', '/api/preferences']) {
    expect((await anonymous.get(path)).status(), path).toBe(401)
  }
  await Promise.all([owner.dispose(), other.dispose(), anonymous.dispose()])
})
