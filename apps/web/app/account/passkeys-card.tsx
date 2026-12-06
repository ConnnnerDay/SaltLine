'use client'

import { useState, useSyncExternalStore } from 'react'
import { Button, Card } from '@/app/components/ui'
import { authClient } from '@/lib/auth-client'

export type PasskeyRow = { id: string; name: string | null; createdAt: string }

const dayFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const noop = () => () => {}

/**
 * Passkeys (Account page): sign in with Face ID, a fingerprint or a
 * security key instead of a password. A passkey only ever answers this
 * site, so a fake login page can't phish it. Adding or removing one is
 * emailed to the owner (lib/auth.ts SECURITY_NOTICES).
 */
export function PasskeysCard({ passkeys: initial }: { passkeys: PasskeyRow[] }) {
  const [passkeys, setPasskeys] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Passkeys need a browser that can do them, over https (or localhost).
  const supported = useSyncExternalStore(
    noop,
    () => typeof window.PublicKeyCredential === 'function' && window.isSecureContext,
    () => true,
  )

  async function refresh() {
    const { data } = await authClient.$fetch<PasskeyRow[]>('/passkey/list-user-passkeys', { method: 'GET' })
    if (data) setPasskeys(data.map((row) => ({ id: row.id, name: row.name ?? null, createdAt: String(row.createdAt) })))
  }

  async function add() {
    setError(null)
    setBusy(true)
    const { error: addError } = await authClient.passkey.addPasskey({ name: deviceName() })
    setBusy(false)
    if (addError) {
      if (!('code' in addError) || !String(addError.code).includes('CANCEL')) {
        setError('That passkey wasn’t saved. Try again.')
      }
      return
    }
    await refresh()
  }

  async function remove(id: string) {
    setError(null)
    const { error: deleteError } = await authClient.$fetch('/passkey/delete-passkey', { method: 'POST', body: { id } })
    if (deleteError) return setError('Couldn’t remove that passkey. Try again.')
    setPasskeys((rows) => rows.filter((row) => row.id !== id))
  }

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-semibold text-text">Passkeys</h2>
      <p className="text-sm text-text-muted">
        Log in with Face ID, a fingerprint or a security key instead of typing a password. A passkey only
        works on Saltline, so a fake login page can&apos;t steal it.
      </p>
      {passkeys.length > 0 && (
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
          {passkeys.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-medium text-text">{row.name || 'Passkey'}</span>
                <span className="text-text-muted">Added {dayFormat.format(new Date(row.createdAt))}</span>
              </span>
              <Button type="button" variant="secondary" onClick={() => void remove(row.id)} aria-label={`Remove ${row.name || 'passkey'}`}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {supported ? (
        <Button type="button" variant="secondary" className="w-fit" onClick={() => void add()} disabled={busy}>
          {busy ? 'Waiting for your device…' : 'Add a passkey'}
        </Button>
      ) : (
        <p className="text-sm text-text-muted">This browser can&apos;t make passkeys here (they need a secure https address).</p>
      )}
      {error && (
        <p role="alert" className="text-sm text-text">
          {error}
        </p>
      )}
    </Card>
  )
}

/** A label for the new passkey, from this browser ("iPhone", "Mac"). */
function deviceName(): string {
  const agent = navigator.userAgent
  if (/iPhone/.test(agent)) return 'iPhone'
  if (/iPad/.test(agent)) return 'iPad'
  if (/Android/.test(agent)) return 'Android phone'
  if (/Mac OS X/.test(agent)) return 'Mac'
  if (/Windows/.test(agent)) return 'Windows PC'
  if (/Linux/.test(agent)) return 'Linux computer'
  return 'Passkey'
}
