'use client'

import { useEffect, useRef, useState } from 'react'
import { NearbySpots } from './nearby-spots'
import { FishingTypeIcon } from '@/app/components/fishing-type-icon'
import { GearIcon, MethodIcon, TargetIcon, TideIcon, TimeIcon } from '@/app/components/setup-icons'
import { ComfortPreview } from '@/app/components/comfort-preview'
import { useRouter } from 'next/navigation'
import { Button, Card } from '@/app/components/ui'
import { cx } from '@/app/components/ui/cx'
import { LocationSearch } from '@/app/components/location-search'
import type { LocationSearchResult } from '@/app/api/locations/search/route'
import {
  COMFORT_PRESETS,
  FISHING_TIMES,
  FISHING_METHODS,
  FISHING_TYPES,
  TARGET_GROUPS,
  TIDE_PREFERENCES,
  type Gear,
} from '@/lib/profile-options'
import type { Preferences } from '@/app/api/preferences/route'
import { SpotMap, type MapSpot } from '@/app/components/spot-map'
import { unitLabel, type Units } from '@/lib/units'
import { useUnitInput } from '@/lib/use-unit-input'
import { ThemePicker } from '@/app/components/theme-picker'
import { markThemeSynced, pickTheme, readThemeChoice, type ThemeId } from '@/lib/themes'

const STEP_TITLES = [
  'Where do you fish most?',
  'How do you fish?',
  'What are you mostly fishing for?',
  'When do you usually fish?',
  'What do you fish with?',
  'Your comfort limits',
  'Your experience',
  'Pick your look',
]

function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value]
}

const CHIP =
  'rounded-md border px-3 py-2 text-sm font-semibold transition-colors ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring'

function Chip({
  selected,
  onClick,
  children,
}: {
  selected: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cx(
        CHIP,
        selected
          ? 'border-primary bg-primary-tint text-primary'
          : 'border-border bg-surface text-text-muted hover:border-primary',
      )}
    >
      {children}
    </button>
  )
}

function GearRow({
  label,
  value,
  onChange,
  icon,
}: {
  icon?: React.ReactNode
  label: string
  value: Gear | null
  onChange: (value: Gear) => void
}) {
  return (
    <div className="flex flex-col gap-2" role="group" aria-label={label}>
      <span className="flex items-center gap-2 text-sm font-medium text-text">
        {icon}
        {label}
      </span>
      <div className="flex gap-2">
        {(['yes', 'sometimes', 'no'] as const).map((option) => (
          <Chip key={option} selected={value === option} onClick={() => onChange(option)}>
            {option === 'yes' ? 'Yes' : option === 'sometimes' ? 'Sometimes' : 'No'}
          </Chip>
        ))}
      </div>
    </div>
  )
}

/**
 * The setup wizard. Five short steps, each skippable; "Finish" saves
 * everything in one PATCH (marking the profile complete) and goes to the
 * home spot's forecast, or to search if no spot was picked.
 */
export function ProfileSetup({ next, spots = [] }: { next: string; spots?: MapSpot[] }) {
  const router = useRouter()
  const [step, setStep] = useState(0)
  const [home, setHome] = useState<LocationSearchResult | null>(null)
  const [savedHomeId, setSavedHomeId] = useState<string | null>(null)
  // The saved profile has loaded (or failed to): until then, "Find spots
  // near me" mustn't auto-pick over a home spot that's about to appear.
  const [profileLoaded, setProfileLoaded] = useState(false)
  const [targets, setTargets] = useState<string[]>([])
  const [times, setTimes] = useState<string[]>([])
  const [tide, setTide] = useState<string | null>(null)
  const [types, setTypes] = useState<string[]>([])
  const [methods, setMethods] = useState<string[]>([])
  const [lures, setLures] = useState<Gear | null>(null)
  const [liveBait, setLiveBait] = useState<Gear | null>(null)
  const [cutBait, setCutBait] = useState<Gear | null>(null)
  const [comfort, setComfort] = useState<string | null>(null)
  // Limits are stored in knots / feet and typed in the chosen units.
  const [units, setUnits] = useState<Units>('imperial')
  // Units has a default, so "untouched" needs its own flag (see the effect below).
  const unitsTouched = useRef(false)
  const [windKt, setWindKt] = useState<number | null>(null)
  const [surfFt, setSurfFt] = useState<number | null>(null)
  const windInput = useUnitInput(windKt, 'speed', units, (value) => {
    setWindKt(value)
    setComfort(null)
  })
  const surfInput = useUnitInput(surfFt, 'height', units, (value) => {
    setSurfFt(value)
    setComfort(null)
  })
  const [experience, setExperience] = useState<string | null>(null)
  // The theme picked on the last step (null: not touched, keep as is),
  // and whether this is a brand-new account's first setup (not "walk
  // through setup again"), which gets a "change it anytime" note.
  const [theme, setTheme] = useState<ThemeId | null>(null)
  const [firstSetup, setFirstSetup] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const isLast = step === STEP_TITLES.length - 1

  // Re-running setup (Preferences, "Walk through setup again") edits the saved
  // profile rather than starting from blank.
  useEffect(() => {
    let cancelled = false
    fetch('/api/preferences')
      .then((response) => (response.ok ? (response.json() as Promise<Preferences>) : null))
      .then((saved) => {
        if (cancelled) return
        setProfileLoaded(true)
        if (!saved) return
        setFirstSetup(!saved.profile_completed)
        // Fill only answers the user hasn't touched yet: this request can
        // land after they've already tapped choices, and must never undo them.
        setSavedHomeId(saved.default_location_id)
        setTypes((current) => (current.length ? current : (saved.fishing_types ?? [])))
        setMethods((current) => (current.length ? current : (saved.fishing_methods ?? [])))
        setTargets((current) => (current.length ? current : (saved.target_groups ?? [])))
        setTimes((current) => (current.length ? current : (saved.fishing_times ?? [])))
        setTide((current) => current ?? saved.tide_preference)
        setLures((current) => current ?? saved.uses_lures)
        setLiveBait((current) => current ?? saved.uses_live_bait)
        setCutBait((current) => current ?? saved.uses_cut_bait)
        setWindKt((current) => current ?? saved.wind_threshold_kt)
        setSurfFt((current) => current ?? saved.surf_threshold_ft)
        if (!unitsTouched.current) setUnits(saved.units)
        setExperience((current) => current ?? saved.experience)
      })
      .catch(() => {
        if (!cancelled) setProfileLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function save(body: Record<string, unknown>) {
    setSaving(true)
    setError(null)
    try {
      const response = await fetch('/api/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) throw new Error()
      if (typeof body.theme === 'string') markThemeSynced(body.theme)
      const homeId = home?.id ?? savedHomeId
      router.push(homeId && next === '/locations' ? `/forecast/${encodeURIComponent(homeId)}` : next)
      router.refresh()
    } catch {
      setError('Could not save your profile. Try again.')
      setSaving(false)
    }
  }

  function finish() {
    // Every answer is sent, including cleared ones (null), so re-running
    // setup can also remove an answer.
    save({
      ...(home ? { default_location_id: home.id } : {}),
      fishing_types: types.length ? types : null,
      fishing_methods: methods.length ? methods : null,
      target_groups: targets.length ? targets : null,
      fishing_times: times.length ? times : null,
      tide_preference: tide,
      uses_lures: lures,
      uses_live_bait: liveBait,
      uses_cut_bait: cutBait,
      wind_threshold_kt: windKt,
      surf_threshold_ft: surfFt,
      units,
      experience,
      ...(theme ? { theme } : {}),
      profile_completed: true,
    })
  }

  function choosePreset(value: string) {
    const preset = COMFORT_PRESETS.find((candidate) => candidate.value === value)
    if (!preset) return
    setComfort(value)
    setWindKt(preset.wind)
    setSurfFt(preset.surf)
  }

  return (
    <Card className="flex min-h-[26rem] flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-1 flex-col gap-1.5">
          <p className="section-label" aria-live="polite">
            Step {step + 1} of {STEP_TITLES.length}
          </p>
          <div className="h-1 w-full max-w-40 overflow-hidden rounded-full bg-border" aria-hidden="true">
            <div
              className="h-full bg-primary transition-all"
              style={{ width: `${((step + 1) / STEP_TITLES.length) * 100}%` }}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() =>
            // A home spot already chosen (or picked as nearest) is kept:
            // skipping goes to its forecast, so it should also be home.
            save({
              profile_completed: true,
              ...(home ? { default_location_id: home.id } : {}),
              ...(theme ? { theme } : {}),
            })
          }
          disabled={saving}
          className="-my-1 py-1 text-sm font-semibold text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          Skip setup
        </button>
      </div>
      <h1 className="text-2xl font-bold text-text sm:text-3xl">{STEP_TITLES[step]}</h1>

      {step === 0 && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-text-muted">
            Your home spot is the forecast Saltline opens to. You can change it any time.
          </p>
          <NearbySpots
            spots={spots}
            units={units}
            selectedId={home?.id ?? savedHomeId}
            autoPick={profileLoaded && !home && !savedHomeId}
            onSelect={(spot) => setHome({ id: spot.id, name: spot.name, state: spot.state, lat: spot.lat, lng: spot.lng })}
          />
          <LocationSearch onSelect={setHome} label="Or search for your spot" />
          {spots.length > 0 && (
            <>
              <div className="flex items-center gap-3 text-xs text-text-muted">
                <span className="h-px flex-1 bg-border" aria-hidden="true" />
                or pick one on the map
                <span className="h-px flex-1 bg-border" aria-hidden="true" />
              </div>
              <SpotMap
                units={units}
                spots={spots}
                selectedId={home?.id ?? savedHomeId}
                onSelect={(spot) => setHome({ id: spot.id, name: spot.name, state: spot.state, lat: spot.lat, lng: spot.lng })}
              />
            </>
          )}
          {home ? (
            <p className="text-sm text-text" role="status">
              Home spot: <span className="font-bold">{home.name}{home.state ? `, ${home.state}` : ''}</span>
            </p>
          ) : (
            savedHomeId &&
            (() => {
              // Name it when it's a listed spot; a custom pinned spot isn't in `spots`.
              const current = spots.find((spot) => spot.id === savedHomeId)
              return (
                <p className="text-sm text-text-muted">
                  {current ? (
                    <>
                      Home spot: <span className="font-bold text-text">{current.name}{current.state ? `, ${current.state}` : ''}</span>{' '}
                      (current). Search or tap the map only to change it.
                    </>
                  ) : (
                    'You already have a home spot. Search only to change it.'
                  )}
                </p>
              )
            })()
          )}
        </div>
      )}

      {step === 1 && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-text-muted">Pick all that apply.</p>
          <div className="flex flex-wrap gap-2">
            {FISHING_TYPES.map((type) => (
              <Chip
                key={type.value}
                selected={types.includes(type.value)}
                onClick={() =>
                  setTypes((current) =>
                    current.includes(type.value)
                      ? current.filter((value) => value !== type.value)
                      : [...current, type.value],
                  )
                }
              >
                <span className="flex items-center gap-2">
                  <FishingTypeIcon type={type.value} className="h-6 w-8 shrink-0" />
                  {type.label}
                </span>
              </Chip>
            ))}
          </div>
          {types.length > 1 && (
            // The first fishing type is the main one (apps/api's
            // personalize.main_style): without this, it was whichever
            // chip happened to be tapped first.
            <div className="mt-2 flex flex-col gap-2">
              <p className="text-sm font-semibold text-text" aria-hidden="true">
                Mainly fish from
              </p>
              <div role="group" aria-label="Mainly fish from" className="flex flex-wrap gap-2">
                {FISHING_TYPES.filter((type) => types.includes(type.value)).map((type) => (
                  <Chip
                    key={type.value}
                    selected={types[0] === type.value}
                    onClick={() => setTypes((current) => [type.value, ...current.filter((value) => value !== type.value)])}
                  >
                    {type.label}
                  </Chip>
                ))}
              </div>
              <p className="text-xs text-text-muted">
                Your day&apos;s rating is worked out for this: surf that keeps a surf caster home may be fine
                from a pier.
              </p>
            </div>
          )}
          <div className="mt-2 flex flex-col gap-2">
            <p className="text-sm font-semibold text-text" aria-hidden="true">
              How do you fish there?
            </p>
            <div role="group" aria-label="How do you fish there?" className="flex flex-wrap gap-2">
              {FISHING_METHODS.map((method) => (
                <Chip
                  key={method.value}
                  selected={methods.includes(method.value)}
                  onClick={() => setMethods((current) => toggle(current, method.value))}
                >
                  <span className="flex items-center gap-2">
                    <MethodIcon method={method.value} className="h-6 w-8 shrink-0" />
                    {method.label}
                  </span>
                </Chip>
              ))}
            </div>
            <p className="text-xs text-text-muted">
              Picks the rigs and knots you&apos;re shown: someone trolling from a kayak needs different gear
              than someone soaking bait off a jetty.
            </p>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-text-muted">
            These move up in &quot;What&apos;s biting&quot;. Leave it empty for whatever&apos;s
            biting.
          </p>
          <div className="flex flex-col gap-2">
            {TARGET_GROUPS.map((group) => (
              <button
                key={group.value}
                type="button"
                aria-pressed={targets.includes(group.value)}
                onClick={() => setTargets((current) => toggle(current, group.value))}
                className={cx(
                  CHIP,
                  'flex items-center gap-3 text-left',
                  targets.includes(group.value)
                    ? 'border-primary bg-primary-tint text-primary'
                    : 'border-border bg-surface text-text hover:border-primary',
                )}
              >
                <TargetIcon group={group.value} className="h-9 w-12 shrink-0" />
                <span className="flex flex-col items-start">
                  <span>{group.label}</span>
                  <span
                    className={cx(
                      'text-xs font-normal',
                      targets.includes(group.value) ? 'opacity-80' : 'text-text-muted',
                    )}
                  >
                    {group.examples}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-text-muted">
            Your forecast will show the best window inside these times.
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Usual times">
            {FISHING_TIMES.map((time) => (
              <Chip
                key={time.value}
                selected={times.includes(time.value)}
                onClick={() => setTimes((current) => toggle(current, time.value))}
              >
                <span className="flex items-center gap-2">
                  <TimeIcon time={time.value} className="h-6 w-8 shrink-0" />
                  {time.label}
                </span>
              </Chip>
            ))}
          </div>
          <div className="flex flex-col gap-2" role="group" aria-label="Preferred tide">
            <span className="text-sm font-medium text-text">Preferred tide (optional)</span>
            <div className="flex flex-wrap gap-2">
              {TIDE_PREFERENCES.map((option) => (
                <Chip
                  key={option.value}
                  selected={tide === option.value}
                  onClick={() => setTide((current) => (current === option.value ? null : option.value))}
                >
                  <span className="flex items-center gap-2">
                    <TideIcon tide={option.value} className="h-6 w-8 shrink-0" />
                    {option.label}
                  </span>
                </Chip>
              ))}
            </div>
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-text-muted">
            &quot;Pack for today&quot; will only suggest what you actually use.
          </p>
          <GearRow label="Lures" icon={<GearIcon gear="lures" className="h-7 w-9 text-primary" />} value={lures} onChange={setLures} />
          <GearRow label="Live bait" icon={<GearIcon gear="live" className="h-7 w-9 text-primary" />} value={liveBait} onChange={setLiveBait} />
          <GearRow label="Cut bait" icon={<GearIcon gear="cut" className="h-7 w-9 text-primary" />} value={cutBait} onChange={setCutBait} />
        </div>
      )}

      {step === 5 && (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-text-muted">
            Days over your limits get flagged and rated a step lower.
          </p>
          <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Units">
            <span className="text-sm font-medium text-text">Units</span>
            {(['imperial', 'metric'] as const).map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={units === option}
                onClick={() => {
                  unitsTouched.current = true
                  setUnits(option)
                }}
                className={cx(
                  'rounded-full border px-3 py-1 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
                  units === option
                    ? 'border-primary bg-primary-tint text-primary'
                    : 'border-border text-text-muted hover:border-primary hover:text-text',
                )}
              >
                {option === 'imperial' ? 'Imperial (°F, ft, kt)' : 'Metric (°C, m, km/h)'}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {COMFORT_PRESETS.map((preset) => (
              <Chip
                key={preset.value}
                selected={comfort === preset.value}
                onClick={() => choosePreset(preset.value)}
              >
                {preset.label}
              </Chip>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-text">Max wind ({unitLabel('speed', units)})</span>
              <input
                type="number"
                min="0"
                max={units === 'metric' ? 185 : 100}
                {...windInput}
                className="rounded-md border border-border bg-surface px-3 py-2.5 text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-text">Max surf ({unitLabel('height', units)})</span>
              <input
                type="number"
                min="0"
                max={units === 'metric' ? 18 : 60}
                step="any"
                {...surfInput}
                className="rounded-md border border-border bg-surface px-3 py-2.5 text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              />
            </label>
          </div>
          <ComfortPreview windKt={windKt} surfFt={surfFt} units={units} />
        </div>
      )}

      {step === 6 && (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-text-muted">
            Just starting out gets you extra beginner tips with today&apos;s gear and more step-by-step pictures.
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Experience">
            {(
              [
                ['beginner', 'Just starting out'],
                ['intermediate', 'I know the basics'],
                ['experienced', 'Experienced'],
              ] as const
            ).map(([value, label]) => (
              <Chip key={value} selected={experience === value} onClick={() => setExperience(value)}>
                {label}
              </Chip>
            ))}
          </div>
        </div>
      )}

      {step === 7 && (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-text-muted">Colors for the whole app. Tap one to see it.</p>
          <ThemePicker
            current={theme ?? readThemeChoice()}
            onChoose={(id) => {
              pickTheme(id)
              setTheme(id)
            }}
            setupNote={firstSetup}
          />
        </div>
      )}

      <div className="flex-1" />
      {error && (
        <p role="alert" className="text-sm text-danger-text">
          {error}
        </p>
      )}
      <div className="flex justify-between gap-3">
        <Button
          type="button"
          variant="secondary"
          onClick={() => setStep((current) => Math.max(0, current - 1))}
          disabled={step === 0 || saving}
        >
          Back
        </Button>
        {isLast ? (
          <Button type="button" variant="primary" onClick={finish} disabled={saving}>
            {saving ? 'Saving…' : 'Finish'}
          </Button>
        ) : (
          <Button type="button" variant="primary" onClick={() => setStep((current) => current + 1)}>
            Next
          </Button>
        )}
      </div>
    </Card>
  )
}
