'use client'

import { useEffect, useRef, useState } from 'react'
import { NearbySpots } from './nearby-spots'
import { FishingTypeIcon } from '@/app/components/fishing-type-icon'
import { GearIcon, LevelIcon, MethodIcon, TargetIcon, TimeIcon } from '@/app/components/setup-icons'
import { ComfortPreview } from '@/app/components/comfort-preview'
import { WeatherLimits } from '@/app/components/weather-limits'
import { TidePicker } from '@/app/components/tide-picker'
import { DayStrip } from '@/app/components/day-strip'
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
  targetGroupsFor,
  TIDE_PREFERENCES,
  EXPERIENCE,
  type Gear,
  type GroupPhoto,
  KEEP_FISH,
  TACKLE,
} from '@/lib/profile-options'
import type { Preferences } from '@/app/api/preferences/route'
import { SpotMap, type MapSpot } from '@/app/components/spot-map'
import { LocationForecastSummary } from '@/app/saved/saved-locations-list'
import type { ForecastEnvelope } from '@/app/components/forecast-card'
import { height, speed, temp, unitLabel, visibility, type Units } from '@/lib/units'
import { limitsFor } from '@/lib/fishing-style'
import { coastFor } from '@/lib/bait-catching'
import { useUnitInput } from '@/lib/use-unit-input'
import { ThemePicker } from '@/app/components/theme-picker'
import { markThemeSynced, pickTheme, readThemeChoice, type ThemeId } from '@/lib/themes'

const STEP_TITLES = [
  'Where do you fish most?',
  'What do you fish from?',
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
  onChange: (value: Gear | null) => void
}) {
  return (
    <div className="flex flex-col gap-2" role="group" aria-label={label}>
      <span className="flex items-center gap-2 text-sm font-medium text-text">
        {icon}
        {label}
      </span>
      <div className="flex gap-2">
        {(['yes', 'sometimes', 'no'] as const).map((option) => (
          // Tapping the chosen answer again clears it (a mis-tap isn't stuck).
          <Chip key={option} selected={value === option} onClick={() => onChange(value === option ? null : option)}>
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
export function ProfileSetup({
  next,
  spots = [],
  userId,
  groupPhotos = {},
}: {
  next: string
  spots?: MapSpot[]
  /** Example fish photos per "fishing for" group (onboarding/page.tsx). */
  groupPhotos?: Record<string, GroupPhoto[]>
  /** Keys the in-progress draft to this account (see `draftKey`). */
  userId: string
}) {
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
  const [keepFish, setKeepFish] = useState<string | null>(null)
  const [tackle, setTackle] = useState<string | null>(null)
  const [sight, setSight] = useState(false)
  const [comfort, setComfort] = useState<string | null>(null)
  // Limits are stored in knots / feet and typed in the chosen units.
  const [units, setUnits] = useState<Units>('imperial')
  // Units has a default, so "untouched" needs its own flag (see the effect below).
  const unitsTouched = useRef(false)
  const [windKt, setWindKt] = useState<number | null>(null)
  const [surfFt, setSurfFt] = useState<number | null>(null)
  const [rainPct, setRainPct] = useState<number | null>(null)
  const [minHighF, setMinHighF] = useState<number | null>(null)
  const [fogNm, setFogNm] = useState<number | null>(null)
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
  // Today's forecast for the chosen home spot, as a preview on step 1.
  const previewId = home?.id ?? savedHomeId
  const [preview, setPreview] = useState<{ id: string; forecast: ForecastEnvelope | null } | null>(null)
  useEffect(() => {
    if (!previewId) return
    let cancelled = false
    fetch(`/api/forecast-preview/${encodeURIComponent(previewId)}`)
      .then((response) => (response.ok ? (response.json() as Promise<ForecastEnvelope>) : null))
      .catch(() => null)
      .then((forecast) => {
        if (!cancelled) setPreview({ id: previewId, forecast })
      })
    return () => {
      cancelled = true
    }
  }, [previewId])
  const [error, setError] = useState<string | null>(null)

  const isLast = step === STEP_TITLES.length - 1
  // Whether the current step has an answer yet: "Next" says "Skip" when
  // it doesn't, so it's clear every step is optional.
  const answered = [
    Boolean(home ?? savedHomeId),
    types.length > 0 || methods.length > 0 || sight,
    targets.length > 0,
    times.length > 0 || tide !== null,
    lures !== null || liveBait !== null || cutBait !== null || keepFish !== null || tackle !== null,
    windKt !== null || surfFt !== null || rainPct !== null || minHighF !== null || fogNm !== null,
    experience !== null,
    true,
  ][step]
  // Anything answered beyond the home spot: "Skip setup" would throw it
  // away, so the top button saves it instead.
  const hasAnswers =
    types.length > 0 ||
    methods.length > 0 ||
    targets.length > 0 ||
    times.length > 0 ||
    tide !== null ||
    lures !== null ||
    liveBait !== null ||
    cutBait !== null ||
    windKt !== null ||
    surfFt !== null ||
    experience !== null
  // A typical limit for the craft they fish from (kayak or small boat),
  // offered on the comfort step when they haven't set one.
  const craft = limitsFor({ fishing_types: types } as Preferences)

  // A new step starts at its top: after a long step (the map), "Next"
  // otherwise leaves the page scrolled past the new step's heading.
  const cardRef = useRef<HTMLDivElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const firstRender = useRef(true)
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    const top = cardRef.current?.getBoundingClientRect().top ?? 0
    if (top < 0) cardRef.current?.scrollIntoView({ block: 'start' })
    headingRef.current?.focus({ preventScroll: true })
  }, [step])

  // Answers in progress are kept in this tab (sessionStorage, keyed to
  // the account), so a reload or a trip to another page partway through
  // doesn't lose them. Cleared once setup is saved or skipped. Declared
  // before the saved-profile fetch below so the draft wins: that fetch
  // only fills answers that are still empty.
  const draftKey = `saltline-setup-draft:${userId}`
  const [draftReady, setDraftReady] = useState(false)
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(draftKey)
      const draft = raw ? (JSON.parse(raw) as Partial<Draft>) : null
      if (draft) {
        if (typeof draft.step === 'number' && draft.step >= 0 && draft.step < STEP_TITLES.length) setStep(draft.step)
        if (draft.home) setHome(draft.home)
        if (draft.types?.length) setTypes(draft.types)
        if (draft.methods?.length) setMethods(draft.methods)
        if (draft.sight) setSight(true)
        if (draft.targets?.length) setTargets(draft.targets)
        if (draft.times?.length) setTimes(draft.times)
        if (draft.tide) setTide(draft.tide)
        if (draft.lures) setLures(draft.lures)
        if (draft.liveBait) setLiveBait(draft.liveBait)
        if (draft.cutBait) setCutBait(draft.cutBait)
        if (typeof draft.keepFish === 'string') setKeepFish(draft.keepFish)
        if (typeof draft.tackle === 'string') setTackle(draft.tackle)
        if (typeof draft.windKt === 'number') setWindKt(draft.windKt)
        if (typeof draft.surfFt === 'number') setSurfFt(draft.surfFt)
        if (typeof draft.rainPct === 'number') setRainPct(draft.rainPct)
        if (typeof draft.minHighF === 'number') setMinHighF(draft.minHighF)
        if (typeof draft.fogNm === 'number') setFogNm(draft.fogNm)
        if (draft.units === 'metric' || draft.units === 'imperial') {
          unitsTouched.current = true
          setUnits(draft.units)
        }
        if (draft.experience) setExperience(draft.experience as typeof experience)
      }
    } catch {
      // No storage (private mode, blocked): setup still works, just unsaved.
    }
    setDraftReady(true)
  }, [draftKey])
  useEffect(() => {
    if (!draftReady) return
    // A dropped pin is an exact position (apps/api stores it encrypted):
    // only named public spots are kept in the draft.
    const draftHome = home && !home.id.startsWith('pt_') ? home : null
    const draft: Draft = { step, home: draftHome, types, methods, targets, times, tide, lures, liveBait, cutBait, keepFish, tackle, sight, windKt, surfFt, rainPct, minHighF, fogNm, units, experience }
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(draft))
    } catch {
      // As above.
    }
  }, [draftReady, draftKey, step, home, types, methods, targets, times, tide, lures, liveBait, cutBait, keepFish, tackle, sight, windKt, surfFt, rainPct, minHighF, fogNm, units, experience])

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
        setSight((current) => current || saved.sight_fishing === true)
        setTargets((current) => (current.length ? current : (saved.target_groups ?? [])))
        setTimes((current) => (current.length ? current : (saved.fishing_times ?? [])))
        setTide((current) => current ?? saved.tide_preference)
        setLures((current) => current ?? saved.uses_lures)
        setLiveBait((current) => current ?? saved.uses_live_bait)
        setCutBait((current) => current ?? saved.uses_cut_bait)
        setKeepFish((current) => current ?? saved.keep_fish ?? null)
        setTackle((current) => current ?? saved.tackle ?? null)
        setWindKt((current) => current ?? saved.wind_threshold_kt)
        setSurfFt((current) => current ?? saved.surf_threshold_ft)
        setRainPct((current) => current ?? saved.rain_limit_pct ?? null)
        setMinHighF((current) => current ?? saved.min_air_temp_f ?? null)
        setFogNm((current) => current ?? saved.min_visibility_nm ?? null)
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
      try {
        sessionStorage.removeItem(draftKey)
      } catch {
        // Nothing stored.
      }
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
      sight_fishing: sight ? true : null,
      target_groups: targets.length ? targets : null,
      fishing_times: times.length ? times : null,
      tide_preference: tide,
      uses_lures: lures,
      uses_live_bait: liveBait,
      uses_cut_bait: cutBait,
      keep_fish: keepFish as Preferences['keep_fish'],
      tackle: tackle as Preferences['tackle'],
      wind_threshold_kt: windKt,
      surf_threshold_ft: surfFt,
      rain_limit_pct: rainPct,
      min_air_temp_f: minHighF,
      min_visibility_nm: fogNm,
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
    <Card ref={cardRef} className="flex min-h-[26rem] scroll-mt-20 flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-1 flex-col gap-1.5">
          <p className="section-label" aria-live="polite">
            Step {step + 1} of {STEP_TITLES.length}
          </p>
          {/* One segment per step; every step is optional, so any can be
              jumped to. */}
          <div className="flex w-full max-w-56 gap-1">
            {STEP_TITLES.map((title, index) => (
              <button
                key={title}
                type="button"
                onClick={() => setStep(index)}
                aria-label={`Step ${index + 1}: ${title}`}
                aria-current={index === step ? 'step' : undefined}
                className="group flex-1 py-1.5 focus-visible:outline-none"
              >
                <span
                  className={cx(
                    'block h-1.5 rounded-full transition-colors group-focus-visible:ring-2 group-focus-visible:ring-focus-ring',
                    // Finished steps are water: the fill keeps flowing.
                    index <= step ? 'tide-fill' : 'bg-border group-hover:bg-text-muted',
                  )}
                />
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={() =>
            hasAnswers
              ? // Keep what's been answered so far; the rest stays unset.
                finish()
              : // A home spot already chosen (or picked as nearest) is kept:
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
          {hasAnswers ? 'Save and finish' : 'Skip setup'}
        </button>
      </div>
      <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold text-text focus:outline-none sm:text-3xl">
        {STEP_TITLES[step]}
      </h1>

      {step === 0 && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-text-muted">
            Your home spot is the forecast Saltline opens to. You can change it any time.
          </p>
          <p className="text-sm text-text-muted">
            Setup takes about two minutes, every question is optional, and you can save and finish at any step.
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
          {previewId && (
            // What this spot looks like today: a taste of the forecast
            // setup leads to. Only shown once it has loaded.
            <div className="rounded-md border border-border bg-surface-raised p-4" aria-live="polite">
              {preview?.id === previewId && preview.forecast ? (
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-text-muted">
                    Today at {preview.forecast.location.label}
                  </span>
                  <LocationForecastSummary forecast={preview.forecast} units={units} nowMs={Date.now()} />
                </div>
              ) : preview?.id === previewId ? (
                <span className="text-sm text-text-muted">Today&apos;s forecast isn&apos;t available right now.</span>
              ) : (
                <span className="text-sm text-text-muted">Checking today&apos;s water there…</span>
              )}
            </div>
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
                  <FishingTypeIcon type={type.value} className="size-5 shrink-0" />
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
                    <MethodIcon method={method.value} className="size-5 shrink-0" />
                    {method.label}
                  </span>
                </Chip>
              ))}
            </div>
            <p className="text-xs text-text-muted">
              Picks the rigs and knots you&apos;re shown: someone trolling from a kayak needs different gear
              than someone soaking bait off a jetty.
            </p>
            <div role="group" aria-label="Do you sight fish?" className="mt-1 flex flex-wrap gap-2">
              <Chip selected={sight} onClick={() => setSight((current) => !current)}>
                I sight fish: flats, tailing or cruising fish
              </Chip>
            </div>
            <p className="text-xs text-text-muted">Your best window looks for the sun well up, a mostly clear sky and light wind, when some of your hours have them.</p>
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
            {targetGroupsFor(coastFor(home?.lat, home?.lng)).map((group) => (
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
                {groupPhotos[group.value]?.length ? (
                  // Three example fish, overlapping like a hand of cards.
                  <span className="flex shrink-0 -space-x-3" aria-hidden="true">
                    {groupPhotos[group.value].map((photo) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={photo.id}
                        src={photo.src}
                        alt=""
                        loading="lazy"
                        className="h-11 w-11 rounded-full border-2 border-surface bg-surface-raised object-cover"
                      />
                    ))}
                  </span>
                ) : (
                  <TargetIcon group={group.value} className="size-5 shrink-0" />
                )}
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
          {Object.keys(groupPhotos).length > 0 && (
            <details className="text-xs text-text-muted">
              <summary className="cursor-pointer font-semibold">Photo credits</summary>
              <ul className="mt-1.5 flex flex-col gap-0.5 leading-relaxed">
                {Array.from(new Map(Object.values(groupPhotos).flat().map((photo) => [photo.id, photo])).values()).map((photo) => (
                  <li key={photo.id}>
                    {photo.name}:{' '}
                    <a href={photo.source_url} target="_blank" rel="noopener noreferrer" className="underline">
                      {photo.credit}
                    </a>
                    , {photo.license}
                  </li>
                ))}
              </ul>
            </details>
          )}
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
                  <TimeIcon time={time.value} className="size-5 shrink-0" />
                  {time.label}
                </span>
              </Chip>
            ))}
          </div>
          <DayStrip times={times} onChange={setTimes} />
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-text">Preferred tide (optional)</span>
            <TidePicker value={tide} onChange={setTide} />
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-text-muted">
            &quot;Pack for today&quot; will only suggest what you actually use. Tap an answer again to clear it.
          </p>
          <GearRow label="Lures" icon={<GearIcon gear="lures" className="size-5 text-primary" />} value={lures} onChange={setLures} />
          <GearRow label="Live bait" icon={<GearIcon gear="live" className="size-5 text-primary" />} value={liveBait} onChange={setLiveBait} />
          <GearRow label="Cut bait" icon={<GearIcon gear="cut" className="size-5 text-primary" />} value={cutBait} onChange={setCutBait} />
          <div className="flex flex-col gap-2" role="group" aria-label="Do you keep fish to eat?">
            <span className="text-sm font-medium text-text">Do you keep fish to eat?</span>
            <div className="flex flex-wrap gap-2">
              {KEEP_FISH.map((option) => (
                <Chip
                  key={option.value}
                  selected={keepFish === option.value}
                  onClick={() => setKeepFish((current) => (current === option.value ? null : option.value))}
                >
                  {option.label}
                </Chip>
              ))}
            </div>
            <p className="text-xs text-text-muted">
              Keepers see fish that are commonly kept to eat higher up. What you can keep, and how many, still depends on the rules where you fish.
            </p>
          </div>
          <div className="flex flex-col gap-2" role="group" aria-label="Heaviest rod and line you usually bring">
            <span className="text-sm font-medium text-text">Heaviest rod and line you usually bring</span>
            <div className="flex flex-wrap gap-2">
              {TACKLE.map((option) => (
                <Chip
                  key={option.value}
                  selected={tackle === option.value}
                  onClick={() => setTackle((current) => (current === option.value ? null : option.value))}
                >
                  {option.label}
                </Chip>
              ))}
            </div>
            <p className="text-xs text-text-muted">
              {TACKLE.find((option) => option.value === tackle)?.detail ??
                'Fish usually caught on heavier gear move down your list, and Pack for today says when the sinker is more than your rod casts well.'}
            </p>
          </div>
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
                placeholder="No limit"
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
                placeholder="No limit"
              {...surfInput}
                className="rounded-md border border-border bg-surface px-3 py-2.5 text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              />
            </label>
          </div>
          <ComfortPreview
            windKt={windKt}
            surfFt={surfFt}
            units={units}
            onWindChange={(kt) => {
              setWindKt(kt)
              setComfort(null)
            }}
            onSurfChange={(ft) => {
              setSurfFt(ft)
              setComfort(null)
            }}
          />
          {craft.wind && craft.waves && windKt === null && surfFt === null && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-primary/40 bg-primary-tint px-4 py-3">
              <p className="text-sm text-text">
                <span className="font-semibold">{craft.wind.source}:</span> up to {speed(craft.wind.value, units)} of wind and{' '}
                {height(craft.waves.value, units)} of waves. A common rule of thumb, not a safety rating.
              </p>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setComfort(null)
                  setWindKt(craft.wind!.value)
                  setSurfFt(craft.waves!.value)
                }}
              >
                Use these
              </Button>
            </div>
          )}
          <WeatherLimits
            rainPct={rainPct}
            minHighF={minHighF}
            units={units}
            onRainChange={setRainPct}
            onMinHighChange={setMinHighF}
            fogNm={fogNm}
            onFogChange={setFogNm}
          />
        </div>
      )}

      {step === 6 && (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-text-muted">
            Changes which tips and pictures you see. You can change it any time, and tap your answer again to clear it.
          </p>
          <div className="flex flex-col gap-2" role="group" aria-label="Experience">
            {EXPERIENCE.map((option, index) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={experience === option.value}
                onClick={() => setExperience((current) => (current === option.value ? null : option.value))}
                className={cx(
                  CHIP,
                  'flex items-center gap-3 text-left',
                  experience === option.value
                    ? 'border-primary bg-primary-tint text-primary'
                    : 'border-border bg-surface text-text hover:border-primary',
                )}
              >
                <LevelIcon level={index + 1} className="size-5 shrink-0" />
                <span className="flex flex-col items-start">
                  <span>{option.label}</span>
                  <span className={cx('text-xs font-normal', experience === option.value ? 'opacity-80' : 'text-text-muted')}>
                    {option.detail}
                  </span>
                </span>
              </button>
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
          <Recap
            rows={[
              {
                step: 0,
                label: 'Home spot',
                value: home
                  ? `${home.name}${home.state ? `, ${home.state}` : ''}`
                  : (() => {
                      const current = spots.find((spot) => spot.id === savedHomeId)
                      return current ? `${current.name}${current.state ? `, ${current.state}` : ''}` : savedHomeId ? 'Your saved spot' : null
                    })(),
              },
              { step: 1, label: 'Fish from', value: labels(FISHING_TYPES, types) },
              {
                step: 1,
                label: 'Methods',
                value: [labels(FISHING_METHODS, methods), sight && 'Sight fishing'].filter(Boolean).join(', ') || null,
              },
              { step: 2, label: 'Fishing for', value: labels(TARGET_GROUPS, targets) },
              {
                step: 3,
                label: 'When',
                value: [labels(FISHING_TIMES, times), tide && labels(TIDE_PREFERENCES, [tide])].filter(Boolean).join(' · ') || null,
              },
              {
                step: 4,
                label: 'Gear',
                value:
                  (
                    [
                      ['Lures', lures],
                      ['Live bait', liveBait],
                      ['Cut bait', cutBait],
                    ] as const
                  )
                    .filter(([, value]) => value && value !== 'no')
                    .map(([name, value]) => (value === 'sometimes' ? `${name} (sometimes)` : name))
                    .join(', ') || null,
              },
              { step: 4, label: 'Keep fish', value: KEEP_FISH.find((option) => option.value === keepFish)?.label ?? null },
              { step: 4, label: 'Tackle', value: TACKLE.find((option) => option.value === tackle)?.label ?? null },
              {
                step: 5,
                label: 'Limits',
                value:
                  [
                    windKt !== null && `wind ${speed(windKt, units)}`,
                    surfFt !== null && `surf ${height(surfFt, units)}`,
                    rainPct !== null && `rain over ${rainPct}%`,
                    minHighF !== null && `high under ${temp(minHighF, units)}`,
                    fogNm !== null && `fog under ${visibility(fogNm, units)}`,
                  ]
                    .filter(Boolean)
                    .join(', ') || null,
              },
              { step: 6, label: 'Experience', value: EXPERIENCE.find((option) => option.value === experience)?.label ?? null },
            ]}
            onEdit={setStep}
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
          <Button
            type="button"
            variant={answered ? 'primary' : 'secondary'}
            onClick={() => setStep((current) => current + 1)}
          >
            {answered ? 'Next' : 'Skip'}
          </Button>
        )}
      </div>
    </Card>
  )
}

function labels(options: readonly { value: string; label: string }[], values: string[]): string | null {
  const names = values.map((value) => options.find((option) => option.value === value)?.label ?? value)
  return names.length ? names.join(', ') : null
}

/** The last step's summary of every answer, each with a way back to its step. */
function Recap({
  rows,
  onEdit,
}: {
  rows: { step: number; label: string; value: string | null }[]
  onEdit: (step: number) => void
}) {
  return (
    <section aria-labelledby="recap-heading" className="flex flex-col gap-2 rounded-md border border-border bg-surface-raised p-4">
      <h2 id="recap-heading" className="text-sm font-bold text-text">
        Your answers
      </h2>
      <dl className="flex flex-col divide-y divide-border text-sm">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-3 py-1.5">
            <dt className="w-24 shrink-0 text-text-muted">{row.label}</dt>
            <dd className={cx('min-w-0 flex-1', row.value ? 'text-text' : 'text-text-muted italic')}>
              {row.value ?? 'Skipped'}
            </dd>
            <button
              type="button"
              onClick={() => onEdit(row.step)}
              aria-label={`Change ${row.label.toLowerCase()}`}
              className="shrink-0 text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              Change
            </button>
          </div>
        ))}
      </dl>
    </section>
  )
}

type Draft = {
  step: number
  home: LocationSearchResult | null
  types: string[]
  methods: string[]
  targets: string[]
  times: string[]
  tide: string | null
  lures: Gear | null
  liveBait: Gear | null
  cutBait: Gear | null
  keepFish?: string | null
  tackle?: string | null
  sight?: boolean
  windKt: number | null
  surfFt: number | null
  rainPct?: number | null
  minHighF?: number | null
  fogNm?: number | null
  units: Units
  experience: string | null
}
