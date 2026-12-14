'use client'

import { useMemo, useState } from 'react'
import { Button, Card, Field } from '@/app/components/ui'
import type { CatalogPermit, UserPermit } from '@/app/api/permits/route'

const STATE_NAMES: Record<string, string> = {
  US: 'Federal (any state)', AK: 'Alaska', AL: 'Alabama', CA: 'California', CT: 'Connecticut',
  DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', LA: 'Louisiana', MA: 'Massachusetts',
  MD: 'Maryland', ME: 'Maine', MS: 'Mississippi', NC: 'North Carolina', NH: 'New Hampshire',
  NJ: 'New Jersey', NY: 'New York', OR: 'Oregon', RI: 'Rhode Island', SC: 'South Carolina',
  TX: 'Texas', VA: 'Virginia', WA: 'Washington',
}

function expiresText(iso: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${iso}T12:00:00Z`),
  )
}

/** Only the last 4 characters on screen until the angler asks. */
function masked(number: string): string {
  return number.length <= 4 ? number : `•••• ${number.slice(-4)}`
}

/**
 * Permits, tags, stamps and licenses on file. Proof is the number printed
 * on it and its expiration date; the rules then show what each one
 * allows (a Texas red drum tag, New Jersey's striped bass bonus permit)
 * and mark the ones a rule requires as on file. An expired one stops
 * counting by itself.
 */
export function PermitsSection({
  catalog,
  initialPermits,
}: {
  catalog: CatalogPermit[]
  initialPermits: UserPermit[] | null
}) {
  const [permits, setPermits] = useState(initialPermits ?? [])
  // Removing asks once: its number and expiry would have to be typed again.
  const [confirmingId, setConfirmingId] = useState<number | null>(null)
  const [permitId, setPermitId] = useState('')
  const [number, setNumber] = useState('')
  const [expiresOn, setExpiresOn] = useState('')
  const [error, setError] = useState<string | null>(initialPermits === null ? 'Could not load your permits.' : null)
  const [saving, setSaving] = useState(false)
  const [shown, setShown] = useState<number | null>(null)

  const held = new Set(permits.map((permit) => permit.permit_id))
  const groups = useMemo(() => {
    const byState = new Map<string, CatalogPermit[]>()
    for (const permit of catalog) {
      const key = permit.states[0] ?? 'US'
      byState.set(key, [...(byState.get(key) ?? []), permit])
    }
    return [...byState.entries()].sort(([a], [b]) =>
      a === 'US' ? -1 : b === 'US' ? 1 : (STATE_NAMES[a] ?? a).localeCompare(STATE_NAMES[b] ?? b),
    )
  }, [catalog])
  const today = new Date().toISOString().slice(0, 10)

  async function add(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    if (!permitId) return setError('Pick which permit, tag or license this is.')
    setSaving(true)
    const response = await fetch('/api/permits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ permit_id: permitId, number: number.trim(), expires_on: expiresOn }),
    }).catch(() => null)
    setSaving(false)
    if (!response) return setError('Could not save it. Check your connection and try again.')
    const body = await response.json().catch(() => null)
    if (!response.ok) return setError(body?.error ? `Not saved: ${body.error}.` : 'Could not save it.')
    setPermits((current) => [...current, body as UserPermit])
    setPermitId('')
    setNumber('')
    setExpiresOn('')
  }

  async function remove(id: number) {
    setConfirmingId(null)
    const previous = permits
    setPermits((current) => current.filter((permit) => permit.id !== id))
    const response = await fetch(`/api/permits/${id}`, { method: 'DELETE' }).catch(() => null)
    if (!response?.ok) {
      setPermits(previous)
      setError('Could not remove it. Try again.')
    }
  }

  return (
    <Card className="flex flex-col gap-4">
      <div>
        <h2 className="text-xl font-bold text-text">Permits, tags &amp; licenses</h2>
        <p className="mt-1 text-sm text-text-muted">
          Add the ones you hold, with the number printed on each and when it expires. Your rules then show what they
          let you keep and which required ones you have. Only you can see these numbers, and we store them encrypted. We can’t check them with the
          state, so always carry the license or tag itself.
        </p>
      </div>

      {permits.length > 0 && (
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
          {permits.map((permit) => (
            <li key={permit.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
              <div className="flex min-w-0 flex-col">
                <span className="font-semibold text-text">{permit.name}</span>
                <span className="text-xs text-text-muted">
                  {STATE_NAMES[permit.states[0] ?? ''] ?? permit.states.join(', ')} · {permit.issuer}
                </span>
                <span className="text-sm text-text">
                  No.{' '}
                  {permit.number === null ? (
                    <span className="text-text-muted">unavailable right now</span>
                  ) : (
                    <button
                      type="button"
                      className="font-mono underline-offset-2 hover:underline"
                      onClick={() => setShown(shown === permit.id ? null : permit.id)}
                      aria-label={shown === permit.id ? 'Hide number' : 'Show full number'}
                    >
                      {shown === permit.id ? permit.number : masked(permit.number)}
                    </button>
                  )}
                  {' · '}
                  {permit.expired || permit.expires_on < today ? (
                    <span className="font-semibold text-nogo-text">Expired {expiresText(permit.expires_on)}: no longer counts</span>
                  ) : (
                    <span>Expires {expiresText(permit.expires_on)}</span>
                  )}
                </span>
              </div>
              {confirmingId === permit.id ? (
                <div className="flex flex-wrap items-center justify-end gap-3 text-xs" role="group" aria-label="Confirm remove">
                  <span className="font-semibold text-text">Remove it? You&apos;d have to add it again.</span>
                  <button type="button" onClick={() => remove(permit.id)} className="rounded-md border border-danger-text px-2.5 py-1 font-semibold text-danger-text hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring">
                    Yes, remove
                  </button>
                  <button type="button" onClick={() => setConfirmingId(null)} className="font-semibold text-text-muted hover:text-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring">
                    Cancel
                  </button>
                </div>
              ) : (
                <Button variant="secondary" type="button" onClick={() => setConfirmingId(permit.id)}>
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={add} className="flex flex-col gap-1">
        <label htmlFor="permit-kind" className="text-sm font-medium text-text">
          Permit, tag or license
        </label>
        <select
          id="permit-kind"
          value={permitId}
          onChange={(event) => setPermitId(event.target.value)}
          className="mb-4 rounded-md border border-border bg-surface px-3 py-2.5 text-text"
        >
          <option value="">Choose one…</option>
          {groups.map(([state, options]) => (
            <optgroup key={state} label={STATE_NAMES[state] ?? state}>
              {options.map((permit) => (
                <option key={permit.id} value={permit.id} disabled={held.has(permit.id)}>
                  {permit.name}
                  {held.has(permit.id) ? ' (on file)' : ''}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <Field
          label="Number on the license, tag or permit"
          value={number}
          onChange={(event) => setNumber(event.target.value)}
          required
          minLength={3}
          maxLength={30}
          autoComplete="off"
          spellCheck={false}
        />
        <Field
          label="Expires"
          type="date"
          value={expiresOn}
          min={today}
          onChange={(event) => setExpiresOn(event.target.value)}
          required
          hint="Licenses usually run to the end of the license year; lifetime licenses: pick a date a few years out."
        />
        {error && (
          <p role="alert" className="text-sm font-semibold text-nogo-text">
            {error}
          </p>
        )}
        <div>
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Add permit'}
          </Button>
        </div>
      </form>
    </Card>
  )
}
