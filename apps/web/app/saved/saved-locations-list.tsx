'use client'

import { EmptyScene } from '@/app/components/empty-scene'

import { airTempNow, type AirTempWeather } from '@/lib/air-temp'
import { heightRange, localizeText, speedRange, temp, type Units } from '@/lib/units'
import { useState } from 'react'
import { Button, Card } from '@/app/components/ui'
import { cx } from '@/app/components/ui/cx'
import {
  deriveBestWindow,
  formatBestWindowRange,
  VERDICT_GLOW,
  VERDICT_TEXT,
  type ForecastEnvelope,
} from '@/app/components/forecast-card'
import { WeatherIcon } from '@/app/components/weather-icon'
import type { SavedLocation } from '@/app/api/saved-locations/route'
import { TideDay } from '@/app/components/tide-day'
import { WindArrow } from '@/app/components/wind-arrow'
import { BestBet } from './best-bet'

export type SavedLocationWithForecast = SavedLocation & { forecast: ForecastEnvelope | null }

/**
 * Sprint 32's multi-location dashboard: `app/saved/page.tsx` fetches
 * each saved location's own forecast server-side (in parallel, one
 * `fetchForecast` per location) and passes the result here rather than
 * this component re-fetching client-side -- the same data the old
 * bare-links version needed anyway, so there's no reason to pay for it
 * twice or show a loading flicker for it. Delete still goes through the
 * `/api/saved-locations/[id]` BFF proxy client-side (the browser never
 * calls apps/api directly, ADR-004) and just removes the row from local
 * state -- no need to touch its forecast data.
 */
export function SavedLocationsList({
  initialLocations,
  initialError,
  units = 'imperial',
  initialHomeId = null,
  nowMs,
}: {
  /** The server's clock when the page was made, for the tide curves' now
   * marker (one value on server and client, so they render the same). */
  nowMs: number
  initialLocations: SavedLocationWithForecast[] | null
  initialError: string | null
  units?: Units
  /** The home spot (the forecast Saltline opens to), set from here too. */
  initialHomeId?: string | null
}) {
  const [locations, setLocations] = useState(initialLocations)
  const [error] = useState(initialError)
  const [removingId, setRemovingId] = useState<number | null>(null)
  const [homeId, setHomeId] = useState(initialHomeId)
  const [homeError, setHomeError] = useState<string | null>(null)

  async function handleMakeHome(locationId: string) {
    const previous = homeId
    setHomeId(locationId)
    setHomeError(null)
    const response = await fetch('/api/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ default_location_id: locationId }),
    }).catch(() => null)
    if (!response?.ok) {
      setHomeId(previous)
      setHomeError('Could not change your home spot. Try again.')
    }
  }

  // The spot just removed, so a stray tap on the bin can be undone.
  const [removed, setRemoved] = useState<{ spot: SavedLocationWithForecast; index: number } | null>(null)

  async function handleRemove(id: number) {
    setRemovingId(id)
    setHomeError(null)
    const response = await fetch(`/api/saved-locations/${id}`, { method: 'DELETE' }).catch(() => null)
    setRemovingId(null)
    if (!response?.ok) {
      setHomeError('Could not remove that spot. Try again.')
      return
    }
    const index = locations?.findIndex((loc) => loc.id === id) ?? -1
    if (locations && index >= 0) setRemoved({ spot: locations[index], index })
    setLocations((current) => current?.filter((loc) => loc.id !== id) ?? current)
  }

  async function handleUndo() {
    if (!removed) return
    const { spot, index } = removed
    setRemoved(null)
    const response = await fetch('/api/saved-locations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ location_id: spot.location_id }),
    }).catch(() => null)
    if (!response || (!response.ok && response.status !== 409)) {
      setHomeError(`Could not put ${spot.name} back. Save it again from its forecast.`)
      return
    }
    // The new row has a new id; the forecast shown before still applies.
    const saved: Partial<SavedLocation> = response.ok ? await response.json().catch(() => ({})) : {}
    setLocations((current) => {
      const list = [...(current ?? [])]
      list.splice(Math.min(index, list.length), 0, { ...spot, id: saved.id ?? spot.id })
      return list
    })
  }

  const undoBar = removed && (
    <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text">
      Removed {removed.spot.name}.
      <button
        type="button"
        onClick={handleUndo}
        className="font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        Undo
      </button>
    </p>
  )

  if (error) {
    return (
      <Card>
        <p className="text-sm text-danger-text" role="alert">
          {error}
        </p>
      </Card>
    )
  }

  if (locations === null) return null

  if (locations.length === 0) {
    return (
      <Card className="flex flex-col items-center gap-3 text-center">
        {undoBar}
        <EmptyScene />
        <p className="max-w-sm text-text-muted">
          No saved spots yet. Save the beaches, piers and docks you fish and you&apos;ll see today&apos;s call for each one here.
        </p>
        <Button variant="primary" href="/locations">
          Find your spot
        </Button>
      </Card>
    )
  }

  return (
    <>
      {/* Here, not on the page: it follows removals and Undo. */}
      <BestBet spots={locations} units={units} />
      {homeError && (
        <p role="alert" className="text-sm text-danger-text">
          {homeError}
        </p>
      )}
      {undoBar}
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {locations.map((location) => (
        // A spot being removed slips under before it leaves the list.
        <li key={location.id} className={cx('relative', removingId === location.id && 'sink-away')}>
          <a
            href={`/forecast/${encodeURIComponent(location.location_id)}`}
            className={cx(
              'flex h-full flex-col gap-3 rounded-lg border border-border bg-surface p-5 pr-12 text-text no-underline shadow-card transition-[border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-primary/60',
              // Room for "Make home" under the tide times.
              location.location_id !== homeId && 'pb-11',
            )}
            // The day's mood as a soft glow from the corner, like the
            // forecast's own hero.
            style={{
              backgroundImage: `radial-gradient(ellipse 70% 80% at 100% 100%, color-mix(in srgb, ${VERDICT_GLOW[location.forecast?.conditions?.score?.verdict ?? 'Unknown']} 14%, transparent), transparent 70%)`,
            }}
          >
            <span>
              <span className="block text-lg font-bold leading-tight">
                {localizeText(location.name, units)}
                {location.location_id === homeId && (
                  <span className="ml-2 rounded-full bg-primary-tint px-2 py-0.5 align-middle text-xs font-bold text-primary">Home</span>
                )}
              </span>
              <span className="block text-sm text-text-muted">{location.state}</span>
            </span>
            <LocationForecastSummary forecast={location.forecast} units={units} nowMs={nowMs} />
          </a>
          <button
            type="button"
            onClick={() => handleRemove(location.id)}
            disabled={removingId === location.id}
            aria-label={`Remove ${location.name} from saved spots`}
            className="absolute right-3 top-3 rounded-md p-2 text-text-muted hover:bg-bg hover:text-danger-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:opacity-50"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4 7 L20 7" />
              <path d="M9 7 V5 a1 1 0 0 1 1 -1 h4 a1 1 0 0 1 1 1 V7" />
              <path d="M6 7 L7 20 a1 1 0 0 0 1 1 h8 a1 1 0 0 0 1 -1 L19 7" />
            </svg>
          </button>
          {location.location_id !== homeId && (
            <button
              type="button"
              onClick={() => handleMakeHome(location.location_id)}
              className="absolute bottom-3 right-3 rounded-md px-2 py-1 text-xs font-semibold text-primary hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              Make home
            </button>
          )}
        </li>
      ))}
      {/* The list's own way onward, so it doesn't end at the last card. */}
      <li>
        <a
          href="/locations"
          className="flex h-full min-h-24 items-center justify-center gap-2 rounded-lg border border-dashed border-border p-5 text-sm font-semibold text-primary no-underline transition-colors hover:border-primary/60 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
          Add a spot
        </a>
      </li>
    </ul>
    </>
  )
}

const SCORE_METER: Record<string, string> = {
  Excellent: 'bg-go-text',
  Good: 'bg-go-text',
  Fair: 'bg-marginal-text',
  Challenging: 'bg-accent',
  Poor: 'bg-danger-text',
}

export function LocationForecastSummary({
  forecast,
  units,
  nowMs,
}: {
  forecast: ForecastEnvelope | null
  units: Units
  nowMs: number
}) {
  if (!forecast) {
    return <p className="text-sm text-text-muted">Couldn&apos;t get this spot&apos;s forecast just now. Check back in a minute.</p>
  }

  const score = forecast.conditions?.score
  const verdict = score?.verdict ?? 'Unknown'
  const conditions = forecast.conditions
  const bestWindow = forecast.hourly_outlook ? deriveBestWindow(forecast.hourly_outlook) : null
  // From a little before now to a day ahead, with a turn either side.
  const windowStart = nowMs - 3 * 3_600_000
  const windowEnd = windowStart + 24 * 3_600_000
  const tides = (forecast.tides?.predictions ?? []).filter((tide) => {
    const at = Date.parse(tide.time)
    return at >= windowStart - 8 * 3_600_000 && at <= windowEnd + 8 * 3_600_000
  })
  const tideHeights = tides.map((tide) => tide.height_ft)
  const tideRange: [number, number] = tideHeights.length ? [Math.min(...tideHeights), Math.max(...tideHeights)] : [0, 1]
  const facts = [
    conditions?.water_temperature &&
      `${temp(conditions.water_temperature.value, units)} water${conditions.water_temperature.is_fallback ? ' (monthly avg)' : ''}`,
    conditions?.wave_range_ft && `${heightRange(conditions.wave_range_ft, units)} waves`,
  ].filter(Boolean)

  const sky = (conditions as { weather?: { now?: { sky: string; temperature_f: number | null; is_daytime?: boolean } | null } | null } | null)
    ?.weather?.now
  const airNow = airTempNow((conditions as { weather?: AirTempWeather | null } | null)?.weather, nowMs)

  return (
    <span className="mt-auto flex flex-col gap-2">
      <span className="flex items-end justify-between gap-3">
        <span className={cx('font-serif text-3xl leading-none', VERDICT_TEXT[verdict])}>
          {verdict}
          {score && score.score !== null && (
            <span className="ml-2 text-base font-bold normal-case text-text-muted">
              {score.score}/100
            </span>
          )}
        </span>
        {sky && (
          <span className="-mb-1 flex shrink-0 items-center gap-1 text-text">
            <WeatherIcon sky={sky.sky} night={sky.is_daytime === false} className="h-14 w-14" />
            {airNow && (
              <span className="text-lg font-bold tabular-nums">{temp(airNow.value_f, units)}</span>
            )}
          </span>
        )}
      </span>
      {score && score.score !== null && (
        // The day's score as a bar in the verdict's color (the Week tab's
        // meter), so a row of saved spots compares at a glance.
        <span aria-hidden="true" className="h-1.5 w-full overflow-hidden rounded-full bg-border">
          <span className={cx('bar-grow-x block h-full rounded-full', SCORE_METER[verdict] ?? 'bg-text-muted')} style={{ width: `${score.score}%` }} />
        </span>
      )}
      {score?.style && <span className="-mt-1 text-xs font-semibold text-text-muted">For {score.style} fishing</span>}
      {(facts.length > 0 || conditions?.wind_range_kt) && (
        <span className="flex flex-wrap items-center gap-x-1.5 text-sm text-text-muted">
          {conditions?.wind_range_kt && (
            <span className="inline-flex items-center gap-1">
              <WindArrow direction={conditions.wind_direction} className="h-3.5 w-3.5" />
              {speedRange(conditions.wind_range_kt, units)} wind
              {facts.length > 0 && ' ·'}
            </span>
          )}
          {facts.join(' · ')}
        </span>
      )}
      {tides.length >= 2 && (
        <span className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-text-muted">Tide, next 24 h</span>
          <TideDay
            tides={tides}
            startMs={nowMs - 3 * 3_600_000}
            hours={24}
            timeZone={forecast.location.timezone}
            range={tideRange}
            nowMs={nowMs}
            units={units}
          />
        </span>
      )}
      {bestWindow && (
        <span className="text-sm text-text">
          <span className="text-text-muted">Best </span>
          {formatBestWindowRange(bestWindow, forecast.location.timezone)}
        </span>
      )}
    </span>
  )
}
