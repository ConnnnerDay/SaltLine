'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button, Card, Field } from '@/app/components/ui'
import { QrCode } from '@/app/components/qr-code'
import { authClient } from '@/lib/auth-client'

type Step =
  | { kind: 'idle' }
  | { kind: 'scan'; uri: string; secret: string; codes: string[] }
  | { kind: 'codes'; codes: string[]; fresh: boolean }

/** The setup key inside an otpauth:// URI, in groups of 4 for typing. */
function secretOf(uri: string): string {
  const secret = new URL(uri).searchParams.get('secret') ?? ''
  return secret.replace(/(.{4})/g, '$1 ').trim()
}

/**
 * Two-step sign-in (Account page): after the password, a code from an
 * authenticator app, with one-time backup codes for a lost phone. Every
 * change needs the current password, and the owner is emailed about it
 * (lib/auth.ts SECURITY_NOTICES).
 */
export function TwoStepCard({ enabled, hasPassword }: { enabled: boolean; hasPassword: boolean }) {
  const router = useRouter()
  const [step, setStep] = useState<Step>({ kind: 'idle' })
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [action, setAction] = useState<'enable' | 'disable' | 'codes' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (!hasPassword) {
    return (
      <Card className="flex flex-col gap-1">
        <h2 className="font-semibold text-text">Two-step sign-in</h2>
        <p className="text-sm text-text-muted">
          You sign in with Google or Apple, so turn on two-step sign-in there. A passkey (below) also
          works.
        </p>
      </Card>
    )
  }

  function reset() {
    setPassword('')
    setCode('')
    setError(null)
    setAction(null)
  }

  async function withPassword(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    if (!password) return setError('Enter your password.')
    setBusy(true)
    if (action === 'enable') {
      const { data, error: enableError } = await authClient.twoFactor.enable({ password })
      setBusy(false)
      if (enableError || !data || !('totpURI' in data)) return setError(enableError?.message ?? 'Could not start setup.')
      setStep({ kind: 'scan', uri: data.totpURI, secret: secretOf(data.totpURI), codes: data.backupCodes })
      setPassword('')
      return
    }
    if (action === 'disable') {
      const { error: disableError } = await authClient.twoFactor.disable({ password })
      setBusy(false)
      if (disableError) return setError(disableError.message ?? 'Could not turn it off.')
      reset()
      router.refresh()
      return
    }
    const { data, error: codesError } = await authClient.twoFactor.generateBackupCodes({ password })
    setBusy(false)
    if (codesError || !data) return setError(codesError?.message ?? 'Could not make new codes.')
    reset()
    setStep({ kind: 'codes', codes: data.backupCodes, fresh: false })
  }

  async function confirmCode(event: React.FormEvent) {
    event.preventDefault()
    if (step.kind !== 'scan') return
    setError(null)
    const value = code.replace(/\s/g, '')
    if (!/^\d{6}$/.test(value)) return setError('Enter the 6-digit code your app shows.')
    setBusy(true)
    const { error: verifyError } = await authClient.twoFactor.verifyTotp({ code: value })
    setBusy(false)
    if (verifyError) return setError('That code didn’t match. Check your phone’s clock, then try the current code.')
    setCode('')
    setStep({ kind: 'codes', codes: step.codes, fresh: true })
  }

  if (step.kind === 'scan') {
    return (
      <Card className="flex flex-col gap-4">
        <h2 className="font-semibold text-text">Set up two-step sign-in</h2>
        <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-text-muted">
          <li>Open an authenticator app (Google Authenticator, Authy, 1Password, your phone’s passwords app).</li>
          <li>Scan this code, or type the key below.</li>
          <li>Enter the 6-digit code it shows.</li>
        </ol>
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
          <QrCode value={step.uri} label="QR code to add Saltline to your authenticator app" />
          <div className="flex flex-col gap-1 text-sm">
            <span className="text-text-muted">Setup key</span>
            <code className="break-all rounded bg-surface-raised px-2 py-1 font-mono text-text">{step.secret}</code>
            <a href={step.uri} className="font-semibold text-primary">
              Open in an authenticator app on this device
            </a>
          </div>
        </div>
        <form method="post" onSubmit={confirmCode} noValidate>
          <Field
            label="6-digit code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            error={error ?? undefined}
          />
          <div className="flex gap-3">
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? 'Checking…' : 'Turn it on'}
            </Button>
            <Button type="button" variant="secondary" onClick={() => (setStep({ kind: 'idle' }), reset())}>
              Cancel
            </Button>
          </div>
        </form>
      </Card>
    )
  }

  if (step.kind === 'codes') {
    const text = step.codes.join('\n')
    return (
      <Card className="flex flex-col gap-3">
        <h2 className="font-semibold text-text">{step.fresh ? 'Two-step sign-in is on' : 'Your new backup codes'}</h2>
        <p className="text-sm text-text-muted">
          Save these somewhere safe, like a password manager. If you lose your phone, each one gets you in
          once. {step.fresh ? '' : 'Your old codes no longer work. '}You won’t see them again.
        </p>
        <ul className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-md border border-border bg-surface-raised p-3 font-mono text-sm text-text">
          {step.codes.map((backup) => (
            <li key={backup}>{backup}</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3">
          <Button type="button" variant="secondary" onClick={() => void navigator.clipboard?.writeText(text)}>
            Copy
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              const link = document.createElement('a')
              link.href = URL.createObjectURL(new Blob([`Saltline backup codes\n\n${text}\n`], { type: 'text/plain' }))
              link.download = 'saltline-backup-codes.txt'
              link.click()
              URL.revokeObjectURL(link.href)
            }}
          >
            Download
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => {
              setStep({ kind: 'idle' })
              router.refresh()
            }}
          >
            I’ve saved them
          </Button>
        </div>
      </Card>
    )
  }

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-semibold text-text">Two-step sign-in</h2>
      <p className="text-sm text-text-muted">
        {enabled
          ? 'On. Logging in with your password also needs a code from your authenticator app.'
          : 'Off. Turn it on so a stolen password alone can’t get into your account: you’ll also enter a code from an app on your phone.'}
      </p>
      {action ? (
        <form method="post" onSubmit={withPassword} noValidate>
          <Field
            label="Your password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={error ?? undefined}
          />
          <div className="flex gap-3">
            <Button type="submit" variant={action === 'disable' ? 'secondary' : 'primary'} disabled={busy}>
              {busy ? 'One moment…' : action === 'enable' ? 'Continue' : action === 'disable' ? 'Turn off' : 'Make new codes'}
            </Button>
            <Button type="button" variant="secondary" onClick={reset}>
              Cancel
            </Button>
          </div>
        </form>
      ) : enabled ? (
        <div className="flex flex-wrap gap-3">
          <Button type="button" variant="secondary" onClick={() => setAction('codes')}>
            New backup codes
          </Button>
          <Button type="button" variant="secondary" onClick={() => setAction('disable')}>
            Turn off
          </Button>
        </div>
      ) : (
        <Button type="button" variant="primary" className="w-fit" onClick={() => setAction('enable')}>
          Set up
        </Button>
      )}
    </Card>
  )
}
