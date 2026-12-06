'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button, Card, Container, Field } from '@/app/components/ui'
import { authClient } from '@/lib/auth-client'
import { safeRedirectTarget } from '@/lib/safe-redirect'

function TwoStepForm() {
  const router = useRouter()
  const params = useSearchParams()
  const next = safeRedirectTarget(params.get('next'), '/')
  const [useBackup, setUseBackup] = useState(false)
  const [code, setCode] = useState('')
  const [trust, setTrust] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [expired, setExpired] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    const value = useBackup ? code.trim() : code.replace(/\s/g, '')
    if (!value) return setError(useBackup ? 'Enter one of your backup codes.' : 'Enter the 6-digit code.')
    setBusy(true)
    const { error: verifyError } = useBackup
      ? await authClient.twoFactor.verifyBackupCode({ code: value, trustDevice: trust })
      : await authClient.twoFactor.verifyTotp({ code: value, trustDevice: trust })
    setBusy(false)
    if (verifyError) {
      const errorCode = 'code' in verifyError ? verifyError.code : undefined
      if (errorCode === 'INVALID_TWO_FACTOR_COOKIE') {
        setExpired(true)
      } else if (verifyError.status === 429 || errorCode === 'ACCOUNT_TEMPORARILY_LOCKED') {
        setError('Too many wrong codes. Wait 15 minutes, then try again.')
      } else {
        setError(useBackup ? 'That backup code didn’t work. Each one works once.' : 'That code didn’t match. Codes change every 30 seconds; try the current one.')
      }
      return
    }
    router.push(next)
    router.refresh()
  }

  if (expired) {
    return (
      <Card className="flex flex-col gap-3">
        <p className="text-text">That sign-in timed out. Log in again to get a new code prompt.</p>
        <Link href={next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`} className="font-semibold text-primary">
          Back to log in
        </Link>
      </Card>
    )
  }

  return (
    <Card>
      <form method="post" onSubmit={submit} noValidate>
        {useBackup ? (
          <Field
            label="Backup code"
            name="backup-code"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            hint="One of the codes you saved when you set this up. Each works once."
            value={code}
            onChange={(event) => setCode(event.target.value)}
            error={error ?? undefined}
          />
        ) : (
          <Field
            label="Code from your authenticator app"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]*"
            maxLength={7}
            autoFocus
            value={code}
            onChange={(event) => setCode(event.target.value)}
            error={error ?? undefined}
          />
        )}
        <label className="-mt-1 mb-4 flex items-center gap-2 text-sm text-text-muted">
          <input
            type="checkbox"
            checked={trust}
            onChange={(event) => setTrust(event.target.checked)}
            className="h-4 w-4 accent-[var(--color-primary)]"
          />
          Don&apos;t ask again on this device for 30 days
        </label>
        <Button type="submit" variant="primary" className="w-full" disabled={busy}>
          {busy ? 'Checking…' : 'Continue'}
        </Button>
        <button
          type="button"
          onClick={() => {
            setUseBackup(!useBackup)
            setCode('')
            setError(null)
          }}
          className="mt-4 text-sm font-semibold text-primary"
        >
          {useBackup ? 'Use my authenticator app instead' : 'Lost your phone? Use a backup code'}
        </button>
      </form>
    </Card>
  )
}

export function TwoStepClient() {
  return (
    <main>
      <Container>
        <div className="mx-auto flex max-w-md flex-col gap-6 py-10 sm:py-14">
          <header>
            <h1 className="page-title">One more step</h1>
            <p className="mt-3 text-text-muted">
              Open your authenticator app and enter the code it shows for Saltline.
            </p>
          </header>
          <Suspense fallback={null}>
            <TwoStepForm />
          </Suspense>
        </div>
      </Container>
    </main>
  )
}
