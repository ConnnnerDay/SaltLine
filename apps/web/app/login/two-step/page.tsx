import type { Metadata } from 'next'
import { TwoStepClient } from './two-step-client'

export const metadata: Metadata = { title: 'Two-step sign-in' }

/** The second step of a password sign-in on an account with two-step
 * sign-in on (lib/auth.ts). Better Auth holds the half-finished sign-in
 * in a short-lived cookie; without it this page sends you back to log in. */
export default function TwoStepPage() {
  return <TwoStepClient />
}
