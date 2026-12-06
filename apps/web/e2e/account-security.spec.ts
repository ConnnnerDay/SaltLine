import { createHmac } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'

// Two-step sign-in and passkeys, end to end, on a throwaway account of
// their own (turning two-step on for the shared test account would break
// every other test). Named to run before limits.spec.ts, whose burst of
// wrong passwords uses up this address's sign-in allowance for a minute.

/** The current 6-digit code for a base32 setup key (RFC 6238, 30 s, SHA-1). */
function totp(base32: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const char of base32.replace(/[\s=]/g, '').toUpperCase()) {
    bits += alphabet.indexOf(char).toString(2).padStart(5, '0')
  }
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)))
  const hmac = createHmac('sha1', key).update(counter).digest()
  const offset = hmac[hmac.length - 1] & 0xf
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

const password = `Two-Step-${Math.random().toString(36).slice(2)}-Pass1!`

async function signUp(page: Page, baseURL: string): Promise<string> {
  const email = `e2e-2fa-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`
  const res = await page.request.post('/api/auth/sign-up/email', {
    headers: { Origin: new URL(baseURL).origin },
    data: { email, password, name: 'Two-step angler' },
  })
  expect(res.ok(), await res.text()).toBeTruthy()
  return email
}

async function logInWithPassword(page: Page, email: string) {
  await page.goto('/login?next=/account')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Log in', exact: true }).click()
}

async function signOut(page: Page) {
  await page.context().clearCookies()
}

test.use({ storageState: { cookies: [], origins: [] } })

test('two-step sign-in: set up, then a password alone is not enough', async ({ page, baseURL }) => {
  const email = await signUp(page, baseURL!)
  await page.goto('/account')
  const card = page.locator('section, div').filter({ has: page.getByRole('heading', { name: 'Two-step sign-in' }) }).last()
  await card.getByRole('button', { name: 'Set up' }).click()
  await card.getByLabel('Your password').fill(password)
  await card.getByRole('button', { name: 'Continue' }).click()

  await expect(page.getByRole('img', { name: /QR code/ })).toBeVisible()
  const key = (await page.locator('code').first().textContent())!.replace(/\s/g, '')
  await page.getByLabel('6-digit code').fill(totp(key))
  await page.getByRole('button', { name: 'Turn it on' }).click()

  await expect(page.getByRole('heading', { name: 'Two-step sign-in is on' })).toBeVisible()
  const backupCodes = await page.locator('ul.font-mono li').allTextContents()
  expect(backupCodes).toHaveLength(10)
  await page.getByRole('button', { name: 'I’ve saved them' }).click()
  await expect(page.getByText(/^On\. Logging in with your password also needs a code/)).toBeVisible()

  // The right password now only gets you to the code step.
  await signOut(page)
  await logInWithPassword(page, email)
  await expect(page).toHaveURL(/\/login\/two-step/)
  expect((await page.request.get('/api/permits')).status()).toBe(401)

  // A wrong code is refused.
  await page.getByLabel('Code from your authenticator app').fill('000000' === totp(key) ? '111111' : '000000')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText(/didn’t match/)).toBeVisible()

  // A backup code works, once.
  await page.getByRole('button', { name: /Use a backup code/ }).click()
  await page.getByLabel('Backup code').fill(backupCodes[0])
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page).toHaveURL(/\/account$/)

  await signOut(page)
  await logInWithPassword(page, email)
  await expect(page).toHaveURL(/\/login\/two-step/)
  await page.getByRole('button', { name: /Use a backup code/ }).click()
  await page.getByLabel('Backup code').fill(backupCodes[0])
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText(/That backup code didn’t work/)).toBeVisible()

  // The authenticator code works.
  await page.getByRole('button', { name: /Use my authenticator app/ }).click()
  await page.getByLabel('Code from your authenticator app').fill(totp(key))
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page).toHaveURL(/\/account$/)
})

test('a passkey signs in without a password', async ({ page, baseURL }) => {
  // A virtual authenticator stands in for Face ID / a security key.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })

  await signUp(page, baseURL!)
  await page.goto('/account')
  await page.getByRole('button', { name: 'Add a passkey' }).click()
  await expect(page.getByRole('button', { name: /^Remove / })).toBeVisible()

  await signOut(page)
  await page.goto('/login?next=/account')
  await page.getByRole('button', { name: 'Log in with a passkey' }).click()
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByRole('heading', { name: 'Passkeys' })).toBeVisible()
})
