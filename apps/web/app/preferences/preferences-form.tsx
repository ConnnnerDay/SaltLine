'use client'

import { FishingTypeIcon } from '@/app/components/fishing-type-icon'
import { GearIcon, LevelIcon, MethodIcon, TargetIcon, TimeIcon } from '@/app/components/setup-icons'
import { ComfortPreview } from '@/app/components/comfort-preview'
import { WeatherLimits } from '@/app/components/weather-limits'
import { DayStrip } from '@/app/components/day-strip'
import { TidePicker } from '@/app/components/tide-picker'
import { unitLabel } from '@/lib/units'
import { useUnitInput } from '@/lib/use-unit-input'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Card, Field } from '@/app/components/ui'
import { cx } from '@/app/components/ui/cx'
import type { Preferences } from '@/app/api/preferences/route'
import { LocationSearch } from '@/app/components/location-search'
import { coastFor } from '@/lib/bait-catching'
import {
  EXPERIENCE,
  FISHING_TIMES,
  FISHING_METHODS,
  FISHING_TYPES,
  TARGET_GROUPS,
  targetGroupsFor,
  type Gear,
  KEEP_FISH,
  TACKLE,
} from '@/lib/profile-options'

const EMPTY: Preferences = {
  units: 'imperial',
  fishing_style: null,
  wind_threshold_kt: null,
  surf_threshold_ft: null,
  default_location_id: null,
  fishing_types: null,
  fishing_methods: null,
  uses_lures: null,
  uses_live_bait: null,
  uses_cut_bait: null,
  keep_fish: null,
  tackle: null,
  sight_fishing: null,
  experience: null,
  profile_completed: false,
  target_groups: null,
  fishing_times: null,
  tide_preference: null,
}

const CHOICE =
  'min-h-10 rounded-md border px-3.5 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring'
const CHOICE_ON = 'border-primary bg-primary-tint text-primary'
const CHOICE_OFF = 'border-border bg-transparent text-text-muted hover:border-primary hover:text-text'

/** One titled block of the form; blocks are separated by hairlines. */
function Group({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-4 border-t border-border py-6 first:border-t-0 first:pt-0">
      <div className="flex flex-col gap-1">
        <h2 className="section-label text-text!">{title}</h2>
        {description && <p className="text-sm text-text-muted">{description}</p>}
      </div>
      {children}
    </section>
  )
}

/** A labeled row of toggle chips (multi- or single-select). */
function Chips({
  label,
  options,
  isOn,
  onToggle,
  icon,
}: {
  label: string
  options: { value: string; label: string }[]
  isOn: (value: string) => boolean
  onToggle: (value: string) => void
  /** A small picture before each option's label. */
  icon?: (value: string) => React.ReactNode
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold text-text">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={isOn(option.value)}
            onClick={() => onToggle(option.value)}
            className={cx(CHOICE, isOn(option.value) ? CHOICE_ON : CHOICE_OFF, icon && 'inline-flex items-center gap-2')}
          >
            {icon?.(option.value)}
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

function toggleIn(list: string[] | null, value: string): string[] | null {
  const current = list ?? []
  const next = current.includes(value)
    ? current.filter((item) => item !== value)
    : [...current, value]
  return next.length ? next : null
}

const GEAR_OPTIONS = [
  { value: 'yes', label: 'Yes' },
  { value: 'sometimes', label: 'Sometimes' },
  { value: 'no', label: 'No' },
]



export function PreferencesForm({
  locationNames = {},
  locationCoords = {},
}: {
  /** Curated location id -> "Name, ST", to show the home spot by name. */
  locationNames?: Record<string, string>
  /** Curated location id -> [lat, lng], to order the fish groups for the
   * home spot's coast. */
  locationCoords?: Record<string, [number, number]>
}) {
  const [preferences, setPreferences] = useState<Preferences>(EMPTY)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  // Sprint 47 ("Degraded-mode UX"): a failed *load* and a failed *save*
  // used to share one `error` string, rendered as if it were a
  // validation message on the last field ("Default location ID") --
  // actively misleading for a load failure, which has nothing to do
  // with that field, and which left the form silently showing `EMPTY`
  // defaults a user could submit and overwrite their real saved
  // preferences with, with no warning that's what "Save" would do.
  // Split into two distinct states instead: a load failure replaces
  // the whole form with a retryable error state (never renders `EMPTY`
  // as if it were real data), a save failure stays attached to the
  // field it's shown next to, same as before.
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  // The profile as last loaded or saved, so the Save bar can say when
  // there's something to save and stay in view until it's saved.
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null)
  const [homeName, setHomeName] = useState<string | null>(null)
  const [homeCoords, setHomeCoords] = useState<[number, number] | null>(null)
  const requestIdRef = useRef(0)
  // Limits are typed in the chosen units, stored in knots / feet.
  const windInput = useUnitInput(preferences.wind_threshold_kt, 'speed', preferences.units, (value) =>
    setPreferences((p) => ({ ...p, wind_threshold_kt: value })),
  )
  const surfInput = useUnitInput(preferences.surf_threshold_ft, 'height', preferences.units, (value) =>
    setPreferences((p) => ({ ...p, surf_threshold_ft: value })),
  )

  const load = useCallback(() => {
    const requestId = ++requestIdRef.current
    setIsLoading(true)
    setLoadError(null)
    fetch('/api/preferences')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('load failed'))))
      .then((data: Preferences) => {
        if (requestId === requestIdRef.current) {
          setPreferences(data)
          setSavedSnapshot(JSON.stringify(data))
        }
      })
      .catch(() => {
        if (requestId === requestIdRef.current) {
          setLoadError('Could not load your preferences.')
        }
      })
      .finally(() => {
        if (requestId === requestIdRef.current) setIsLoading(false)
      })
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setSaveError(null)
    setSaved(false)
    setIsSaving(true)
    const response = await fetch('/api/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(preferences),
    })
    setIsSaving(false)
    if (!response.ok) {
      setSaveError('Could not save your preferences.')
      return
    }
    const next: Preferences = await response.json()
    setPreferences(next)
    setSavedSnapshot(JSON.stringify(next))
    setSaved(true)
  }

  const dirty = savedSnapshot !== null && JSON.stringify(preferences) !== savedSnapshot

  // Back to what's saved: for a change made by accident.
  function undoChanges() {
    if (savedSnapshot === null) return
    setPreferences(JSON.parse(savedSnapshot) as Preferences)
    setHomeName(null)
    setHomeCoords(null)
    setSaved(false)
    setSaveError(null)
  }

  // Leaving (closing the tab, reloading) with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  if (isLoading) return null

  if (loadError) {
    return (
      <Card>
        <p className="text-sm text-danger-text" role="alert">
          {loadError}
        </p>
        <Button type="button" variant="primary" className="mt-3" onClick={load}>
          Try again
        </Button>
      </Card>
    )
  }

  // The home spot's coast puts its fish groups first: a picked spot, a
  // curated one, or a dropped pin (its id is "pt_<lat>_<lng>").
  const pin = /^pt_(-?\d+(?:\.\d+)?)_(-?\d+(?:\.\d+)?)$/.exec(preferences.default_location_id ?? '')
  const homeAt: [number, number] | null =
    homeCoords ??
    (preferences.default_location_id ? locationCoords[preferences.default_location_id] : undefined) ??
    (pin ? [Number(pin[1]), Number(pin[2])] : null)
  const currentHome = homeName ?? (preferences.default_location_id ? (locationNames[preferences.default_location_id] ?? 'A custom spot') : null)

  return (
    <Card>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col">
        <Group title="Home spot" description="The forecast Saltline opens to.">
          <p className="flex items-center gap-2 rounded-md border border-border bg-surface-raised px-3.5 py-3 text-sm">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="shrink-0 text-primary">
              <circle cx="12" cy="10" r="3" />
              <path d="M12 2a8 8 0 0 0-8 8c0 5.4 7.1 11.5 7.4 11.8a1 1 0 0 0 1.2 0C12.9 21.5 20 15.4 20 10a8 8 0 0 0-8-8z" />
            </svg>
            <span className={currentHome ? 'font-semibold text-text' : 'text-text-muted'}>
              {currentHome ?? 'None yet'}
            </span>
          </p>
          <LocationSearch
            label="Change home spot"
            onSelect={(location) => {
              setHomeName(`${location.name}, ${location.state}`)
              setHomeCoords([location.lat, location.lng])
              setPreferences((p) => ({ ...p, default_location_id: location.id }))
            }}
          />
        </Group>

        <Group title="How you fish">
          <Chips
            label="Where"
            options={FISHING_TYPES}
            icon={(value) => <FishingTypeIcon type={value} className="h-6 w-8 shrink-0" />}
            isOn={(value) => preferences.fishing_types?.includes(value) ?? false}
            onToggle={(value) =>
              setPreferences((p) => ({ ...p, fishing_types: toggleIn(p.fishing_types, value) }))
            }
          />
          {(preferences.fishing_types?.length ?? 0) > 0 && (
            <div id="mainly" className="flex scroll-mt-24 flex-col gap-2">
              <Chips
                label="Mainly fish from"
                options={FISHING_TYPES.filter((option) => preferences.fishing_types?.includes(option.value))}
                isOn={(value) => preferences.fishing_types?.[0] === value}
                onToggle={(value) =>
                  // The first fishing type is the main one: move it to the front.
                  setPreferences((p) => ({
                    ...p,
                    fishing_types: [value, ...(p.fishing_types ?? []).filter((item) => item !== value)],
                  }))
                }
              />
              <p className="text-xs text-text-muted">
                Your day&apos;s rating is worked out for this. A pier angler doesn&apos;t mind surf that
                keeps a surf caster home; a kayaker minds wind most of all.
              </p>
            </div>
          )}
          <Chips
            label="How you fish there"
            options={FISHING_METHODS}
            icon={(value) => <MethodIcon method={value} className="h-6 w-8 shrink-0" />}
            isOn={(value) => preferences.fishing_methods?.includes(value) ?? false}
            onToggle={(value) =>
              setPreferences((p) => ({ ...p, fishing_methods: toggleIn(p.fishing_methods ?? null, value) }))
            }
          />
          <p className="-mt-1 text-xs text-text-muted">Picks the rigs and knots you&apos;re shown.</p>
          <Chips
            label="Do you sight fish?"
            options={[{ value: 'yes', label: 'Yes: flats, tailing or cruising fish' }]}
            isOn={() => preferences.sight_fishing === true}
            onToggle={() => setPreferences((p) => ({ ...p, sight_fishing: p.sight_fishing ? null : true }))}
          />
          <p className="-mt-1 text-xs text-text-muted">Your best window looks for the sun well up, a mostly clear sky and light wind, when some of your hours have them.</p>
          <Chips
            label="Mostly fishing for"
            options={targetGroupsFor(coastFor(homeAt?.[0], homeAt?.[1]))}
            icon={(value) => <TargetIcon group={value} className="h-6 w-8 shrink-0" />}
            isOn={(value) => preferences.target_groups?.includes(value) ?? false}
            onToggle={(value) =>
              setPreferences((p) => ({ ...p, target_groups: toggleIn(p.target_groups, value) }))
            }
          />
          <Chips
            label="Experience"
            options={[...EXPERIENCE]}
            icon={(value) => <LevelIcon level={EXPERIENCE.findIndex((option) => option.value === value) + 1} className="h-6 w-9 shrink-0" />}
            isOn={(value) => preferences.experience === value}
            onToggle={(value) =>
              setPreferences((p) => ({
                ...p,
                experience:
                  p.experience === value ? null : (value as Preferences['experience']),
              }))
            }
          />
          {preferences.experience && (
            <p className="-mt-1 text-xs text-text-muted">
              {EXPERIENCE.find((option) => option.value === preferences.experience)?.detail}
            </p>
          )}
        </Group>

        <Group title="When you fish" description="Your forecast shows the best window inside these times.">
          <Chips
            label="Usual times"
            options={FISHING_TIMES}
            icon={(value) => <TimeIcon time={value} className="h-6 w-8 shrink-0" />}
            isOn={(value) => preferences.fishing_times?.includes(value) ?? false}
            onToggle={(value) =>
              setPreferences((p) => ({ ...p, fishing_times: toggleIn(p.fishing_times, value) }))
            }
          />
          <DayStrip
            times={preferences.fishing_times ?? []}
            onChange={(times) => setPreferences((p) => ({ ...p, fishing_times: times }))}
          />
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-text">Preferred tide</span>
            <TidePicker
              value={preferences.tide_preference ?? null}
              onChange={(value) =>
                setPreferences((p) => ({ ...p, tide_preference: value as Preferences['tide_preference'] }))
              }
            />
          </div>
        </Group>

        <Group title="Gear" description="Pack for today skips what you never use.">
          <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:gap-x-10">
            {(
              [
                ['uses_lures', 'Lures'],
                ['uses_live_bait', 'Live bait'],
                ['uses_cut_bait', 'Cut bait'],
              ] as const
            ).map(([field, label]) => (
              <div key={field} className="flex items-start gap-2">
                <GearIcon
                  gear={field === 'uses_lures' ? 'lures' : field === 'uses_live_bait' ? 'live' : 'cut'}
                  className="mt-0.5 h-7 w-9 shrink-0 text-primary"
                />
                <Chips
                  label={label}
                  options={GEAR_OPTIONS}
                  isOn={(value) => preferences[field] === value}
                  onToggle={(value) =>
                    setPreferences((p) => ({
                      ...p,
                      [field]: p[field] === value ? null : (value as Gear),
                    }))
                  }
                />
              </div>
            ))}
          </div>
          <div className="mt-4">
            <Chips
              label="Keep fish to eat?"
              options={[...KEEP_FISH]}
              isOn={(value) => preferences.keep_fish === value}
              onToggle={(value) =>
                setPreferences((p) => ({
                  ...p,
                  keep_fish: p.keep_fish === value ? null : (value as Preferences['keep_fish']),
                }))
              }
            />
            <p className="mt-1 text-xs text-text-muted">
              Keepers see fish commonly kept to eat higher up. What you can keep still depends on the rules where you fish.
            </p>
          </div>
          <div className="mt-4">
            <Chips
              label="Heaviest rod and line you usually bring"
              options={TACKLE.map(({ value, label }) => ({ value, label }))}
              isOn={(value) => preferences.tackle === value}
              onToggle={(value) =>
                setPreferences((p) => ({
                  ...p,
                  tackle: p.tackle === value ? null : (value as Preferences['tackle']),
                }))
              }
            />
            <p className="mt-1 text-xs text-text-muted">
              {TACKLE.find((option) => option.value === preferences.tackle)?.detail ??
                'Fish usually caught on heavier gear move down your list.'}
            </p>
          </div>
        </Group>

        <Group
          title="Comfort limits"
          description="Days over your limits get flagged and rated a step lower."
        >
          <div className="grid grid-cols-2 gap-3 [&>div]:mb-0">
            <Field
              label={`Max wind (${unitLabel('speed', preferences.units)})`}
              type="number"
              inputMode="decimal"
              min={0}
              max={preferences.units === 'metric' ? 185 : 100}
              placeholder="No limit"
              {...windInput}
            />
            <Field
              label={`Max surf (${unitLabel('height', preferences.units)})`}
              type="number"
              inputMode="decimal"
              step="any"
              min={0}
              max={preferences.units === 'metric' ? 18 : 60}
              placeholder="No limit"
              {...surfInput}
            />
          </div>
          <ComfortPreview
            windKt={preferences.wind_threshold_kt}
            surfFt={preferences.surf_threshold_ft}
            units={preferences.units}
            onWindChange={(kt) => setPreferences((p) => ({ ...p, wind_threshold_kt: kt }))}
            onSurfChange={(ft) => setPreferences((p) => ({ ...p, surf_threshold_ft: ft }))}
          />
          <WeatherLimits
            rainPct={preferences.rain_limit_pct ?? null}
            minHighF={preferences.min_air_temp_f ?? null}
            units={preferences.units}
            onRainChange={(value) => setPreferences((p) => ({ ...p, rain_limit_pct: value }))}
            onMinHighChange={(value) => setPreferences((p) => ({ ...p, min_air_temp_f: value }))}
            fogNm={preferences.min_visibility_nm ?? null}
            onFogChange={(value) => setPreferences((p) => ({ ...p, min_visibility_nm: value }))}
          />
        </Group>

        <Group title="Units">
          <div className="flex gap-2" role="radiogroup" aria-label="Units">
            {(['imperial', 'metric'] as const).map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={preferences.units === option}
                onClick={() => setPreferences((p) => ({ ...p, units: option }))}
                className={cx(
                  CHOICE,
                  'capitalize',
                  preferences.units === option ? CHOICE_ON : CHOICE_OFF,
                )}
              >
                {option}
              </button>
            ))}
          </div>
        </Group>

        {/* Sprint 47: a save failure is a whole-form outcome (the PATCH
            either applied or it didn't), not a validation error on
            whichever field happens to be last -- shown as its own
            status line instead of Field's per-field error slot. */}
        {saveError && (
          <p className="mb-4 text-sm text-danger-text" role="alert">
            {saveError}
          </p>
        )}
        {saved && !saveError && (
          <p className="mb-4 text-sm text-go-text" role="status">
            Saved.
          </p>
        )}

        {/* With unsaved changes the button sticks to the bottom of the
            screen (above the phone tab bar), so a change near the top
            doesn't need a scroll to the end to keep. */}
        <div
          className={cx(
            'mt-2',
            dirty &&
              'sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 -mx-2 rounded-lg border border-border bg-surface/95 p-2 shadow-card backdrop-blur-sm sm:bottom-4',
          )}
        >
          {dirty && (
            <p className="mb-2 flex items-center justify-center gap-2 text-xs text-text-muted">
              You have unsaved changes.
              <button
                type="button"
                onClick={undoChanges}
                className="rounded font-semibold text-primary underline underline-offset-2 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              >
                Undo changes
              </button>
            </p>
          )}
          <Button type="submit" variant="primary" className="w-full" disabled={isSaving}>
            {isSaving ? 'Saving…' : 'Save profile'}
          </Button>
        </div>
      </form>
    </Card>
  )
}
