'use client'

import { createAuthClient } from 'better-auth/react'
import { twoFactorClient } from 'better-auth/client/plugins'
import { passkeyClient } from '@better-auth/passkey/client'

/**
 * Client-side Better Auth handle for Client Components (forms, session
 * state in the header). Talks to app/api/auth/[...all]/route.ts on the
 * same origin -- no baseURL needed, matching Better Auth's same-origin
 * default.
 *
 * Two-step sign-in: a password sign-in on an account with it turned on
 * returns `twoFactorRedirect` instead of a session; app/login sends the
 * visitor to /login/two-step for the code (no automatic redirect here, so
 * `?next=` survives).
 */
export const authClient = createAuthClient({
  plugins: [twoFactorClient(), passkeyClient()],
})

export const { signIn, signUp, signOut, useSession } = authClient
