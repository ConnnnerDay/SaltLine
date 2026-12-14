'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { NOTE_MAX, REPORT_KINDS, type ReportKind, type SpotReport } from '@/lib/spot-reports'
import { Button } from './ui'
import { cx } from './ui/cx'

const ago = new Intl.RelativeTimeFormat('en-US', { numeric: 'auto' })

function timeAgo(iso: string, now: number): string {
  // `now` is when the page loaded: a report posted since then is "just now", not "in 10 minutes".
  const minutes = Math.min(0, Math.round((new Date(iso).getTime() - now) / 60000))
  if (Math.abs(minutes) < 1) return 'just now'
  if (Math.abs(minutes) < 60) return ago.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return ago.format(hours, 'hour')
  return ago.format(Math.round(hours / 24), 'day')
}

async function send(url: string, init: RequestInit): Promise<string | null> {
  const resp = await fetch(url, { ...init, headers: { 'content-type': 'application/json' } }).catch(() => null)
  if (resp?.ok) return null
  const body = (await resp?.json().catch(() => null)) as { error?: string } | null
  return body?.error ?? 'Couldn’t send that. Try again.'
}

export function SpotReportsPanel({ locationId, reports }: { locationId: string; reports: SpotReport[] }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<ReportKind | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [now] = useState(() => Date.now())
  // Phones: reports fold to one line so today's score stays on the first
  // screen. Wide screens have the room and always show them in full.
  const [expanded, setExpanded] = useState(false)
  // Taking a report down asks once: there's no putting it back.
  const [confirmingId, setConfirmingId] = useState<number | null>(null)
  const folded = !expanded && !open

  const act = (url: string, init: RequestInit, after?: () => void) => {
    setError(null)
    startTransition(async () => {
      const problem = await send(url, init)
      if (problem) {
        setError(problem)
        return
      }
      after?.()
      router.refresh()
    })
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!kind) {
      setError('Pick what you’re reporting.')
      return
    }
    act('/api/spot-reports', { method: 'POST', body: JSON.stringify({ location_id: locationId, kind, note: note.trim() || null }) }, () => {
      setOpen(false)
      setKind(null)
      setNote('')
    })
  }

  if (reports.length === 0 && !open) {
    // Nothing reported: one slim line at the end of the forecast (order-last
    // in its flex column), not ahead of the score. Reports, when there are
    // any, stay up top.
    return (
      <section aria-labelledby="angler-reports" className="order-last flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-sm">
        <h2 id="angler-reports" className="text-text-muted">
          No angler reports here.
        </h2>
        <button type="button" onClick={() => setOpen(true)} className="font-semibold text-primary underline-offset-2 hover:underline">
          Report dredging, a closure or other problem
        </button>
      </section>
    )
  }

  return (
    <section aria-labelledby="angler-reports" className="flex flex-col gap-2 rounded-lg border border-border bg-surface px-4 py-3 shadow-card">
      {reports.length > 0 && (
        <button
          type="button"
          aria-expanded={!folded}
          aria-controls="angler-reports-body"
          onClick={() => setExpanded((value) => !value)}
          className="-my-1 flex min-h-9 items-center gap-2 text-left text-sm sm:hidden"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-marginal-text">
            <path d="M12 3 2 20h20L12 3z" />
            <path d="M12 10v4M12 17h.01" />
          </svg>
          <span className="min-w-0 flex-1 truncate">
            <span className="font-semibold text-text">
              {reports.length === 1 ? 'Angler report' : `${reports.length} angler reports`}:
            </span>{' '}
            <span className="text-text-muted">{reports[0].label}</span>
          </span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cx('shrink-0 text-text-muted transition-transform', !folded && 'rotate-180')}>
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      )}
      <div id="angler-reports-body" className={cx('flex flex-col gap-2', folded && reports.length > 0 && 'max-sm:hidden')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="angler-reports" className="section-label">
          Angler reports{reports.length > 0 && ` · ${reports.length}`}
        </h2>
        {!open && (
          <button type="button" onClick={() => setOpen(true)} className="text-sm font-semibold text-primary underline-offset-2 hover:underline">
            Report a problem here
          </button>
        )}
      </div>

      {reports.length > 0 && (
        <ul className="flex flex-col divide-y divide-border">
          {reports.map((report) => (
            <li key={report.id} className="flex flex-col gap-1 py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-semibold text-text">{report.label}</span>
                <span className="text-xs text-text-muted">
                  {report.mine ? 'You' : 'An angler'}, {timeAgo(report.created_at, now)}
                </span>
              </div>
              {report.note && <p className="break-words text-sm text-text">{report.note}</p>}
              <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
                {(report.still_there > 0 || report.cleared > 0) && (
                  <span>
                    {report.still_there} still there · {report.cleared} cleared
                  </span>
                )}
                {report.mine && confirmingId === report.id ? (
                  <span className="flex flex-wrap items-center gap-3" role="group" aria-label="Confirm take down">
                    <span className="font-semibold text-text">Take it down? It can&apos;t be put back.</span>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        setConfirmingId(null)
                        act(`/api/spot-reports/${report.id}`, { method: 'DELETE' })
                      }}
                      className="rounded-md border border-danger-text px-2.5 py-1 font-semibold text-danger-text hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                    >
                      Yes, take down
                    </button>
                    <button type="button" onClick={() => setConfirmingId(null)} className="font-semibold text-text-muted hover:text-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring">
                      Cancel
                    </button>
                  </span>
                ) : report.mine ? (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setConfirmingId(report.id)}
                    className="font-semibold text-text-muted underline-offset-2 hover:underline"
                  >
                    Take down
                  </button>
                ) : (
                  (['still', 'cleared'] as const).map((which) => {
                    const stillThere = which === 'still'
                    const chosen = report.my_vote === stillThere
                    return (
                      <button
                        key={which}
                        type="button"
                        disabled={pending}
                        aria-pressed={chosen}
                        onClick={() => act(`/api/spot-reports/${report.id}/vote`, { method: 'POST', body: JSON.stringify({ still_there: stillThere }) })}
                        className={cx(
                          'rounded-full border px-2.5 py-0.5 font-semibold',
                          chosen ? 'border-primary bg-primary-tint text-primary' : 'border-border text-text-muted hover:text-text',
                        )}
                      >
                        {stillThere ? 'Still there' : 'It’s cleared'}
                      </button>
                    )
                  })
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <form onSubmit={submit} className="flex flex-col gap-3 border-t border-border pt-3">
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold text-text">What’s going on?</legend>
            <div className="flex flex-wrap gap-2">
              {REPORT_KINDS.map((option) => (
                <label
                  key={option.kind}
                  className={cx(
                    'cursor-pointer rounded-full border px-3 py-1 text-sm',
                    kind === option.kind ? 'border-primary bg-primary-tint font-semibold text-primary' : 'border-border text-text',
                  )}
                >
                  <input
                    type="radio"
                    name="report-kind"
                    value={option.kind}
                    checked={kind === option.kind}
                    onChange={() => setKind(option.kind)}
                    className="sr-only"
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold text-text">Details (optional)</span>
            <textarea
              value={note}
              maxLength={NOTE_MAX}
              rows={2}
              onChange={(event) => setNote(event.target.value)}
              placeholder="e.g. Dredge pipe across the south end, water's muddy"
              className="rounded-md border border-border bg-surface-raised px-3 py-2 text-text"
            />
            <span className="text-xs text-text-muted">
              {note.length}/{NOTE_MAX} · Shown to other anglers without your name. No links or personal info.
            </span>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? 'Sending…' : 'Post report'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setOpen(false)
                setError(null)
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="text-sm font-semibold text-nogo-text">
          {error}
        </p>
      )}
      </div>
    </section>
  )
}
