'use client'

import { BaitText } from '@/app/components/bait-term'
import { CatchSplash } from '@/app/components/catch-splash'
import { EmptyScene } from '@/app/components/empty-scene'

import { SectionIcon } from '@/app/components/section-icon'

import { wallClock, wallClockToIso } from '@/lib/zoned-time'
import { fromDisplay, heightRange, length, speedRange, temp, unitLabel, weight, type Units } from '@/lib/units'

import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Button, Card } from '@/app/components/ui'
import { cx } from '@/app/components/ui/cx'
import type { CatchEntry } from '@/app/api/catches/route'
import { compassLabel } from '@/app/components/forecast-card'
import { CatchInsights, type CatchFilter } from './catch-insights'
import { WindArrow } from '@/app/components/wind-arrow'
import { PhaseMoon, Thermo, TideArrow } from '@/app/components/condition-glyphs'

/** `timezone` is the spot's IANA zone (null for a custom point), so the
 * "When" field is read as local time there. */
export type LocationOption = { id: string; label: string; timezone?: string | null }

const INPUT =
  'w-full rounded-md border border-border bg-surface px-3 py-2.5 text-text ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring'
const LABEL = 'text-sm font-medium text-text'

/** "YYYY-MM-DDTHH:mm" in the browser's local time, for datetime-local. */
function numberOrNull(value: FormDataEntryValue | null): number | null {
  const text = String(value ?? '').trim()
  return text === '' ? null : Number(text)
}

type ConditionChip = { key: string; text: string; icon?: ReactNode }

/** The forecast snapshot saved with a catch, as labeled chips, each with
 * a small picture where one helps (moon phase, wind direction, tide). */
function conditionChips(entry: CatchEntry, units: Units): ConditionChip[] {
  const c = entry.conditions
  if (!c) return []
  const chips: ConditionChip[] = []
  if (c.verdict) chips.push({ key: 'verdict', text: c.score !== null ? `${c.verdict} ${c.score}/100` : c.verdict })
  if (c.water_temp_f !== null)
    chips.push({
      key: 'water',
      text: `water ${temp(c.water_temp_f, units)}${c.water_temp_is_fallback ? ' (avg)' : ''}`,
      icon: <Thermo />,
    })
  if (c.wind_range_kt)
    chips.push({
      key: 'wind',
      text: `wind ${c.wind_direction ? `${compassLabel(c.wind_direction)} ` : ''}${speedRange(c.wind_range_kt, units)}`,
      icon: <WindArrow direction={c.wind_direction} className="h-3.5 w-3.5" />,
    })
  if (c.wave_range_ft) chips.push({ key: 'waves', text: `waves ${heightRange(c.wave_range_ft, units)}` })
  if (c.tide) chips.push({ key: 'tide', text: `${c.tide} tide`, icon: <TideArrow direction={c.tide} /> })
  if (c.moon_phase) chips.push({ key: 'moon', text: c.moon_phase.toLowerCase(), icon: <PhaseMoon phase={c.moon_phase} /> })
  if (c.solunar) chips.push({ key: 'solunar', text: `${c.solunar} solunar` })
  return chips
}

export function CatchLog({
  initialCatches,
  initialError,
  mySpots,
  otherSpots,
  speciesOptions,
  fishIds = {},
  defaultLocationId,
  units = 'imperial',
  startOnForm = false,
}: {
  units?: Units
  /** Phones open on the form (came from "Log a catch", or nothing logged
   * yet) rather than on the log. */
  startOnForm?: boolean
  initialCatches: CatchEntry[] | null
  initialError: string | null
  mySpots: LocationOption[]
  otherSpots: LocationOption[]
  speciesOptions: string[]
  /** Catalogue fish ids by lower-cased name, to link a catch to its page. */
  fishIds?: Record<string, string>
  defaultLocationId: string
}) {
  const [catches, setCatches] = useState<CatchEntry[]>(initialCatches ?? [])
  // Phones and tablets show one part at a time; wide screens show the
  // form beside the patterns and log.
  const [view, setView] = useState<CatchView>(startOnForm ? 'add' : 'log')
  // A bar tapped in "Your patterns": the log shows just those catches.
  const [filter, setFilter] = useState<CatchFilter | null>(null)
  // Typed in the reader's units; stored in inches / pounds.
  const inUs = (value: number | null, convert: (value: number, units: Units) => number) =>
    value === null ? null : convert(value, units)
  const [error, setError] = useState<string | null>(initialError)
  const [saving, setSaving] = useState(false)
  const [formKey, setFormKey] = useState(0)
  // Catches logged since the page opened: each one sets off the splash.
  const [landed, setLanded] = useState(0)
  const datalistId = useId()
  const spots = [...mySpots, ...otherSpots]
  const zoneOf = (id: string) => spots.find((spot) => spot.id === id)?.timezone ?? null
  const [caughtAt, setCaughtAt] = useState(() => wallClock(new Date(), zoneOf(defaultLocationId)))
  const [timeEdited, setTimeEdited] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setSaving(true)
    setError(null)
    try {
      const response = await fetch('/api/catches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          location_id: form.get('location_id'),
          species: String(form.get('species') ?? '').trim(),
          caught_at: wallClockToIso(String(form.get('caught_at')), zoneOf(String(form.get('location_id')))),
          length_in: inUs(numberOrNull(form.get('length_in')), fromDisplay.length),
          weight_lb: inUs(numberOrNull(form.get('weight_lb')), fromDisplay.weight),
          kept: form.get('kept') === 'on',
          bait: String(form.get('bait') ?? '').trim() || null,
          notes: String(form.get('notes') ?? '').trim() || null,
        }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) {
        setError(body?.error ?? 'Could not save that catch.')
        return
      }
      setCatches((current) =>
        [body as CatchEntry, ...current].sort((a, b) => b.caught_at.localeCompare(a.caught_at)),
      )
      setFormKey((key) => key + 1)
      setLanded((count) => count + 1)
      setCaughtAt(wallClock(new Date(), zoneOf(defaultLocationId)))
      setTimeEdited(false)
      // On a phone, show the new catch at the top of the log.
      setView('log')
    } catch {
      setError('Could not save that catch.')
    } finally {
      setSaving(false)
    }
  }

  // Deleting asks once ("Delete this catch? Yes / Cancel"): there's no
  // undo, and the button sits under a thumb on a phone.
  const [confirmingId, setConfirmingId] = useState<number | null>(null)

  async function handleDelete(id: number) {
    setConfirmingId(null)
    setError(null)
    const response = await fetch(`/api/catches/${id}`, { method: 'DELETE' }).catch(() => null)
    if (!response || !response.ok) {
      setError('Could not delete that catch.')
      return
    }
    setCatches((current) => current.filter((entry) => entry.id !== id))
  }

  // In the spot's own time zone, so a 1:30 PM catch reads 1:30 PM wherever
  // (and on whichever server) the log is rendered.
  const when = (entry: CatchEntry) =>
    new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      ...(entry.timezone ? { timeZone: entry.timezone } : {}),
    }).format(new Date(entry.caught_at))

  const hiddenUnless = (part: CatchView) => (view === part ? undefined : 'max-lg:hidden')

  return (
    <div className="flex flex-col gap-4">
    <ViewSwitch
      view={view}
      onChange={setView}
      options={[
        { key: 'log', label: `Your log (${catches.length})` },
        { key: 'add', label: 'Log a catch' },
        { key: 'patterns', label: 'Patterns' },
      ]}
    />
    {/* Wide screens: the form stays beside the log instead of above it. */}
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,30rem)_minmax(0,1fr)] lg:items-start">
      <div className="flex flex-col gap-6 lg:sticky lg:top-6">
      <Card className={hiddenUnless('add')}>
        <form key={formKey} onSubmit={handleSubmit} className="grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-x-4">
          <h2 className="section-label col-span-2 flex items-center gap-2"><SectionIcon title="Log a catch" />Log a catch</h2>

          <label className="flex flex-col gap-1.5 col-span-2">
            <span className={LABEL}>Spot</span>
            <select
              name="location_id"
              required
              defaultValue={defaultLocationId}
              onChange={(event) => {
                // Until the time is edited, keep it at "now" at the picked spot.
                if (!timeEdited) setCaughtAt(wallClock(new Date(), zoneOf(event.target.value)))
              }}
              className={INPUT}
            >
              {mySpots.length > 0 && (
                <optgroup label="Your spots">
                  {mySpots.map((spot) => (
                    <option key={spot.id} value={spot.id}>
                      {spot.label}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="All spots">
                {otherSpots.map((spot) => (
                  <option key={spot.id} value={spot.id}>
                    {spot.label}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>

          {/* Species and When take the full row: in two columns the
              date-time box clipped its own time ("07:53 P"). */}
          <label className="flex flex-col gap-1.5 col-span-2">
            <span className={LABEL}>Species</span>
            <input
              name="species"
              required
              maxLength={80}
              list={datalistId}
              placeholder="e.g. Red drum"
              autoComplete="off"
              className={INPUT}
            />
            <datalist id={datalistId}>
              {speciesOptions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </label>

          <label className="flex flex-col gap-1.5 col-span-2">
            <span className={LABEL}>When</span>
            <input
              name="caught_at"
              type="datetime-local"
              required
              value={caughtAt}
              onChange={(event) => {
                setCaughtAt(event.target.value)
                setTimeEdited(true)
              }}
              className={INPUT}
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className={LABEL}>Length ({unitLabel('length', units)}, optional)</span>
            <input name="length_in" type="number" min="0.1" max={units === 'metric' ? 305 : 120} step="0.1" className={INPUT} />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className={LABEL}>Weight ({unitLabel('weight', units)}, optional)</span>
            <input name="weight_lb" type="number" min="0.05" max={units === 'metric' ? 225 : 500} step="0.01" className={INPUT} />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className={LABEL}>Bait (optional)</span>
            <input name="bait" maxLength={120} className={INPUT} />
          </label>

          <label className="flex items-center gap-2 self-end pb-2.5">
            <input name="kept" type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" />
            <span className={LABEL}>Kept it</span>
          </label>

          <label className="flex flex-col gap-1.5 col-span-2">
            <span className={LABEL}>Notes (optional)</span>
            <textarea name="notes" maxLength={1000} rows={2} className={INPUT} />
          </label>

          <div className="col-span-2">
            <Button variant="primary" type="submit" disabled={saving} className="w-full sm:w-auto">
              {saving ? 'Saving…' : 'Log catch'}
            </Button>
          </div>
        </form>
      </Card>

      {error && (
        <p role="alert" className="text-sm text-danger-text">
          {error}
        </p>
      )}
      </div>

      <div className="flex min-w-0 flex-col gap-6">
      <div className={hiddenUnless('patterns')}>
        <CatchInsights
          catches={catches}
          units={units}
          active={filter?.key ?? null}
          onPick={(next) => {
            setFilter(next)
            // Phones show one part at a time: go to the filtered log.
            if (next) setView('log')
            // and bring the filtered list into view.
            if (next) requestAnimationFrame(() => document.getElementById('log-heading')?.parentElement?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
          }}
        />
      </div>

      <section aria-labelledby="log-heading" className={cx('flex flex-col gap-3', hiddenUnless('log'))}>
        <h2 id="log-heading" className="section-label max-lg:sr-only">
          Your log ({catches.length})
        </h2>
        {landed > 0 && <CatchSplash key={landed} />}
        {filter && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/40 bg-primary-tint px-3 py-2 text-sm">
            <span>
              <span className="font-semibold">{filter.label}:</span> {catches.filter(filter.test).length} of {catches.length}{' '}
              catches
            </span>
            <button type="button" onClick={() => setFilter(null)} className="text-xs font-semibold text-primary underline">
              Show all
            </button>
          </div>
        )}
        {catches.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border px-4 py-8 text-center">
            <EmptyScene />
            <p className="text-sm text-text-muted">
              No catches yet.{' '}
              <button type="button" onClick={() => setView('add')} className="font-semibold text-primary lg:hidden">
                Log your first one
              </button>
              <span className="max-lg:hidden">Log your first one with the form.</span>
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {catches.filter((entry) => !filter || filter.test(entry)).map((entry) => {
              const conditions = conditionChips(entry, units)
              const size = [
                entry.length_in !== null && length(entry.length_in, units),
                entry.weight_lb !== null && weight(entry.weight_lb, units),
              ]
                .filter(Boolean)
                .join(' · ')
              return (
                <li key={entry.id}>
                  <Card className="flex flex-col gap-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3.5">
                      {fishIds[entry.species.trim().toLowerCase()] && (
                        // The fish's guide photo (credited on its fish page,
                        // which this links to); hides itself if there's none.
                        <a
                          href={`/fish/${encodeURIComponent(fishIds[entry.species.trim().toLowerCase()])}`}
                          tabIndex={-1}
                          aria-hidden="true"
                          className="photo-zoom relative h-12 w-16 shrink-0 overflow-hidden rounded-md bg-bg ring-1 ring-inset ring-border sm:h-16 sm:w-24"
                        >
                          <img
                            src={`/api/fish-photo/${encodeURIComponent(fishIds[entry.species.trim().toLowerCase()])}`}
                            alt=""
                            loading="lazy"
                            onError={(event) => {
                              const frame = event.currentTarget.parentElement
                              if (frame) frame.hidden = true
                            }}
                            className="h-full w-full object-cover transition-transform duration-500 hover:scale-105"
                          />
                        </a>
                      )}
                      {!fishIds[entry.species.trim().toLowerCase()] && (
                        // A fish the guide doesn't know by that name: a plain
                        // drawing keeps the log's cards lined up.
                        <span
                          aria-hidden="true"
                          className="flex h-12 w-16 shrink-0 items-center justify-center rounded-md bg-bg ring-1 ring-inset ring-border sm:h-16 sm:w-24"
                        >
                          <svg viewBox="0 0 64 40" className="h-full w-full p-3 text-text-muted/40">
                            <path d="M6 20c8-10 26-12 40-4l10-7v22l-10-7C32 32 14 30 6 20z" fill="currentColor" />
                          </svg>
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="font-bold text-text">
                          {fishIds[entry.species.trim().toLowerCase()] ? (
                            <a
                              href={`/fish/${encodeURIComponent(fishIds[entry.species.trim().toLowerCase()])}`}
                              className="text-text no-underline hover:underline"
                            >
                              {entry.species}
                            </a>
                          ) : (
                            entry.species
                          )}
                          {size && <span className="font-normal text-text-muted"> · {size}</span>}
                        </p>
                        <p className="text-sm text-text-muted">
                          {entry.location_id ? (
                            <a
                              href={`/forecast/${encodeURIComponent(entry.location_id)}`}
                              className="text-text-muted no-underline hover:text-text hover:underline"
                            >
                              {entry.location_name}
                            </a>
                          ) : (
                            entry.location_name
                          )}{' '}
                          · {when(entry)}
                        </p>
                      </div>
                      </div>
                      <span
                        className={
                          'shrink-0 rounded-md border px-2 py-0.5 text-xs font-semibold ' +
                          (entry.kept
                            ? 'border-marginal-border bg-marginal-bg text-marginal-text'
                            : 'border-go-border bg-go-bg text-go-text')
                        }
                      >
                        {entry.kept ? 'Kept' : 'Released'}
                      </span>
                    </div>
                    {entry.bait && (
                      <p className="text-sm text-text">
                        Bait: <BaitText text={entry.bait} />
                      </p>
                    )}
                    {entry.notes && (
                      <p className="text-sm leading-relaxed text-text-muted">{entry.notes}</p>
                    )}
                    {conditions.length > 0 && (
                      <ul aria-label="Conditions when caught" className="mt-1 flex flex-wrap gap-1.5">
                        {conditions.map((chip) => (
                          <li
                            key={chip.key}
                            className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-raised px-2.5 py-0.5 text-xs text-text-muted"
                          >
                            {chip.icon}
                            {chip.text}
                          </li>
                        ))}
                      </ul>
                    )}
                    {confirmingId === entry.id ? (
                      <div className="flex flex-wrap items-center gap-3 text-xs" role="group" aria-label="Confirm delete">
                        <span className="font-semibold text-text">Delete this catch? This can&apos;t be undone.</span>
                        <button
                          type="button"
                          onClick={() => handleDelete(entry.id)}
                          className="rounded-md border border-danger-text px-2.5 py-1 font-semibold text-danger-text hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                        >
                          Yes, delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingId(null)}
                          className="font-semibold text-text-muted hover:text-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div>
                        <button
                          type="button"
                          onClick={() => setConfirmingId(entry.id)}
                          className="-m-1 min-h-6 p-1 text-xs font-semibold text-danger-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                          aria-label={`Delete ${entry.species} catch from ${when(entry)}`}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </Card>
                </li>
              )
            })}
          </ul>
        )}
      </section>
      </div>
    </div>
    </div>
  )
}

type CatchView = 'log' | 'add' | 'patterns'

/** Phones and tablets: which part of the catch log is showing. A row of
 * pressed/unpressed buttons, one screen per part instead of three
 * stacked. Hidden on wide screens, which show every part. */
function ViewSwitch({
  view,
  onChange,
  options,
}: {
  view: CatchView
  onChange: (view: CatchView) => void
  options: { key: CatchView; label: string }[]
}) {
  return (
    <div role="group" aria-label="Show" className="flex gap-1 rounded-lg border border-border bg-surface p-1 shadow-card lg:hidden">
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          aria-pressed={view === option.key}
          onClick={() => onChange(option.key)}
          className={cx(
            'min-h-10 flex-1 rounded-md px-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
            view === option.key ? 'bg-primary-tint text-primary' : 'text-text-muted hover:text-text',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
