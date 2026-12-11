'use client'

import { EmptyScene } from '@/app/components/empty-scene'

import { pickWarning } from '@/lib/fish-id'
import Link from 'next/link'
import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { cx } from '@/app/components/ui/cx'
import { ACCESS_LABEL, MONTH_NAMES, REGION_LABEL, REGIONS, ZONE_LABEL, absentIn, seasonOf, spawningIn, type FishSummary, type GuideFish } from '@/lib/fish'
import { BaitThisMonth } from './bait-this-month'
import { SeasonStrip } from '@/app/components/season-strip'
import { temp, type Units } from '@/lib/units'


const PAGE = 48
// Phones show one card per row, so a shorter first page: 48 ran seven
// screens before the "Show more" button.
const PHONE_PAGE = 12
const SEASONS = [
  { key: 'all', label: 'Any time' },
  { key: 'now', label: 'In season now' },
  { key: 'peak', label: 'Peak now' },
  { key: 'spawn', label: 'Spawning now' },
] as const
const ACCESS_ORDER: FishSummary['access'][] = ['shore', 'boat', 'tidal', 'incidental', 'protected']
const SEASON_RANK = { peak: 0, good: 1, off: 2 }

const CHIP =
  'rounded-full border px-3 py-1 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring'
const chip = (on: boolean) =>
  cx(CHIP, on ? 'border-primary bg-primary-tint text-primary' : 'border-border text-text-muted hover:border-primary hover:text-text')

/** Today's season for keeping each fish at the home spot (apps/api
 * `/v1/species/legal-now`). */
export type LegalNow = Record<string, { status: string | null; boat_status?: string | null; state: string }>

const CANT_KEEP: Record<string, string> = {
  closed: 'Closed season',
  release_only: 'Catch & release only',
  prohibited: 'No harvest',
  no_fishing: 'Closed to fishing',
  check: 'Check the rules',
}

/** The Fish guide's searchable, filterable list (see ./page.tsx). */
export function FishGuide({
  species,
  initialRegion,
  homeZone = null,
  month: today,
  units,
  favorites = [],
  legal = null,
}: {
  /** Whether each fish may be kept at the home spot today: a fish that
   * bites now but can't be kept isn't "in season" for the angler. */
  legal?: LegalNow | null
  favorites?: string[]
  species: GuideFish[]
  initialRegion: string | null
  /** The home spot's local fishing area: its seasons (and the fish it
   * doesn't have) apply while its region is picked. */
  homeZone?: string | null
  month: number
  units: Units
}) {
  // The month being browsed: this month until the angler picks another
  // on the month chart to plan ahead.
  const [month, setMonth] = useState(today)
  const isToday = month === today
  const [query, setQuery] = useState('')
  const [region, setRegion] = useState<string>(initialRegion ?? 'all')
  const [season, setSeason] = useState<(typeof SEASONS)[number]['key']>('all')
  const [kinds, setKinds] = useState<FishSummary['access'][]>(['shore', 'boat', 'tidal'])
  const [shown, setShown] = useState(PAGE)
  const [phoneShown, setPhoneShown] = useState(PHONE_PAGE)
  // A new search or filter starts the list over.
  const resetShown = () => {
    setShown(PAGE)
    setPhoneShown(PHONE_PAGE)
  }
  const [mineOnly, setMineOnly] = useState(false)
  // Phones fold the region / season / kind chips behind one row that says
  // what's picked; wider screens show them all.
  const [filtersOpen, setFiltersOpen] = useState(false)
  const mine = useMemo(() => new Set(favorites), [favorites])

  const order = useMemo(() => new Map(species.map((fish, index) => [fish.id, index])), [species])
  // Seasons differ by coast; with a region picked, use that region's months.
  const regionKey = region === 'all' ? null : region
  const zoneKey = homeZone && region === initialRegion ? homeZone : null
  // The home spot's rules apply while its region is picked (or My fish).
  // Today's rules only say anything about today's month.
  const rulesApply = Boolean(legal) && isToday && (mineOnly || region === initialRegion)
  const cantKeep = (fish: GuideFish): string | null => {
    if (!rulesApply || !legal) return null
    const rule = legal[fish.id]
    if (!rule) return null
    if (rule.status === 'open') {
      return fish.access === 'boat' && rule.boat_status === 'closed' ? 'Closed from a boat now' : null
    }
    return rule.status ? (CANT_KEEP[rule.status] ?? 'Check the rules') : 'No confirmed season'
  }
  const seasonNow = (fish: GuideFish) => (cantKeep(fish) ? 'off' : seasonOf(fish, month, regionKey, zoneKey))
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    return species
      .filter((fish) => !mineOnly || mine.has(fish.id))
      .filter((fish) => mineOnly || region === 'all' || (fish.regions.includes(region) && !absentIn(fish, zoneKey)))
      .filter((fish) => kinds.includes(fish.access))
      .filter((fish) => !q || fish.name.toLowerCase().includes(q))
      .filter((fish) => {
        // A fish you can't keep here today is never "in season" or "peak".
        const now = seasonNow(fish)
        if (season === 'spawn') return spawningIn(fish, month)
        return season === 'all' || (season === 'peak' ? now === 'peak' : now !== 'off')
      })
      // In season (and keepable) first; within that, catalogue order (the
      // commonly targeted shore fish lead), not the alphabet.
      .sort((a, b) => SEASON_RANK[seasonNow(a)] - SEASON_RANK[seasonNow(b)] || order.get(a.id)! - order.get(b.id)!)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [species, order, query, region, season, kinds, month, mineOnly, mine, zoneKey, legal, rulesApply])
  // How many of the fish the other filters leave are running each month:
  // the month chart's bars.
  const perMonth = useMemo(() => {
    const q = query.trim().toLowerCase()
    const pool = species
      .filter((fish) => !mineOnly || mine.has(fish.id))
      .filter((fish) => mineOnly || region === 'all' || (fish.regions.includes(region) && !absentIn(fish, zoneKey)))
      .filter((fish) => kinds.includes(fish.access))
      .filter((fish) => !q || fish.name.toLowerCase().includes(q))
    return MONTH_NAMES.map((_, index) => {
      let peak = 0
      let good = 0
      for (const fish of pool) {
        const level = seasonOf(fish, index + 1, regionKey, zoneKey)
        if (level === 'peak') peak++
        else if (level === 'good') good++
      }
      return { peak, good }
    })
  }, [species, query, mineOnly, mine, region, zoneKey, regionKey, kinds])
  // The browsing view opens on the fish running hardest right now, big,
  // with their photos; they leave the grid below so nothing repeats.
  // Searching or filtering by season goes straight to the plain list.
  const featured =
    !query.trim() && season === 'all' && !mineOnly
      ? results.filter((fish) => fish.photo && seasonNow(fish) === 'peak').slice(0, 4)
      : []
  const featuredIds = new Set(featured.map((fish) => fish.id))
  const listed = featured.length > 0 ? results.filter((fish) => !featuredIds.has(fish.id)) : results

  function toggleKind(kind: FishSummary['access']) {
    setKinds((current) => (current.includes(kind) ? current.filter((k) => k !== kind) : [...current, kind]))
    resetShown()
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-card sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="relative flex flex-col gap-1.5 sm:flex-1">
            <span className="sr-only">Search fish</span>
            <input
              type="search"
              aria-keyshortcuts="/"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                resetShown()
              }}
              placeholder={`Search ${species.length} fish, e.g. "flounder"`}
              className="rounded-md border border-border bg-bg px-3 py-2.5 text-text placeholder:text-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            />
            {/* Keyboards only: "/" jumps here (search-shortcut.tsx). */}
            {!query && (
              <kbd
                aria-hidden="true"
                className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-border px-1.5 font-sans text-xs text-text-muted lg:block"
              >
                /
              </kbd>
            )}
          </label>
          <div className="flex flex-wrap items-center gap-1.5 sm:flex-none">
            <button
              type="button"
              aria-pressed={mineOnly}
              onClick={() => {
                setMineOnly((value) => !value)
                resetShown()
              }}
              className={cx(chip(mineOnly), 'mr-2 inline-flex items-center gap-1 sm:mr-0')}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z" />
              </svg>
              My fish ({favorites.length})
            </button>
            <button
              type="button"
              aria-expanded={filtersOpen}
              aria-controls="fish-filters"
              onClick={() => setFiltersOpen((value) => !value)}
              className="inline-flex min-w-0 flex-1 items-center justify-between gap-2 rounded-full border border-border px-3 py-1 text-left text-xs text-text-muted hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring sm:hidden"
            >
              <span className="truncate">
                <span className="font-semibold text-text">Filters</span>
                {' · '}
                {[
                  mineOnly ? null : region === 'all' ? 'All regions' : REGIONS.find((option) => option.key === region)?.label,
                  season === 'all' ? null : SEASONS.find((option) => option.key === season)?.label,
                  // The usual three kinds go unsaid.
                  ['shore', 'boat', 'tidal'].every((kind) => kinds.includes(kind as FishSummary['access'])) && kinds.length === 3
                    ? null
                    : kinds.map((kind) => ACCESS_LABEL[kind]).join(', ') || 'No kinds',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cx('shrink-0 transition-transform', filtersOpen && 'rotate-180')}>
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
          </div>
        </div>
        <div id="fish-filters" className={cx('flex-col gap-3 sm:flex', filtersOpen ? 'flex' : 'hidden')}>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Region">
            <span className="mr-1 text-xs font-semibold text-text-muted">Region</span>
            {[{ key: 'all', label: 'All' }, ...REGIONS].map((option) => (
              <button
                key={option.key}
                type="button"
                aria-pressed={region === option.key}
                onClick={() => {
                  setRegion(option.key)
                  resetShown()
                }}
                className={chip(region === option.key)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Season">
              <span className="mr-1 text-xs font-semibold text-text-muted">{MONTH_NAMES[month - 1]}</span>
              {SEASONS.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  aria-pressed={season === option.key}
                  onClick={() => {
                    setSeason(option.key)
                    resetShown()
                  }}
                  className={chip(season === option.key)}
                >
                  {isToday ? option.label : option.label.replace(/ now$/, '')}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Kind of fishing">
              <span className="mr-1 text-xs font-semibold text-text-muted">Show</span>
              {ACCESS_ORDER.map((kind) => (
                <button key={kind} type="button" aria-pressed={kinds.includes(kind)} onClick={() => toggleKind(kind)} className={chip(kinds.includes(kind))}>
                  {ACCESS_LABEL[kind]}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <MonthChart
        counts={perMonth}
        month={month}
        today={today}
        onPick={(value) => {
          setMonth(value)
          resetShown()
        }}
      />

      <BaitThisMonth
        title={isToday ? undefined : `Bait in ${MONTH_NAMES[month - 1]}`}
        region={mineOnly ? 'all' : region}
        area={mineOnly ? null : zoneKey}
        month={month}
        units={units}
        fish={species.map((fish) => ({ name: fish.name, regions: fish.regions }))}
      />

      <p className="text-sm text-text-muted" aria-live="polite">
        {results.length} fish{mineOnly ? ' in My fish' : region !== 'all' && ` in the ${REGION_LABEL[region]}`}
        {!mineOnly && zoneKey && ZONE_LABEL[zoneKey] && <> · seasons for {ZONE_LABEL[zoneKey]}</>}
        {season === 'spawn'
          ? `, spawning ${isToday ? 'now' : `in ${MONTH_NAMES[month - 1]}`}`
          : season !== 'all' && `${season === 'peak' ? ', at their peak' : ', in season'} ${isToday ? 'now' : `in ${MONTH_NAMES[month - 1]}`}`}
      </p>

      {featured.length > 0 && (
        <section aria-labelledby="running-now" className="flex flex-col gap-3">
          <h2 id="running-now" className="font-serif text-2xl font-normal leading-tight tracking-normal text-text sm:text-3xl">
            {isToday ? 'Running right now' : `Running in ${MONTH_NAMES[month - 1]}`}
          </h2>
          <ol className="no-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4">
            {featured.map((fish) => (
              <li key={fish.id} className="w-[78%] shrink-0 snap-start sm:w-auto">
                <Link
                  href={`/fish/${encodeURIComponent(fish.id)}`}
                  className="group relative block aspect-[4/3] overflow-hidden rounded-xl bg-bg text-white no-underline shadow-card ring-1 ring-inset ring-border"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={fish.photo!}
                    alt=""
                    loading="lazy"
                    className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                  />
                  <span className="absolute inset-x-0 bottom-0 flex flex-col gap-1 bg-linear-to-t from-black/80 via-black/45 to-transparent p-4 pt-12">
                    <span className="w-fit rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-white">{isToday ? 'Peak now' : 'Peak'}</span>
                    <span className="font-serif text-2xl leading-tight drop-shadow">{fish.name}</span>
                    <span className="text-xs text-white/85">
                      Best in {temp(fish.temp_ideal_low, units)}–{temp(fish.temp_ideal_high, units)} water
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
          <h2 className="font-serif text-2xl font-normal leading-tight tracking-normal text-text sm:text-3xl">Everything else</h2>
        </section>
      )}

      {listed.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted" aria-hidden="true">
          <span>Bars run Jan to Dec:</span>
          <span className="flex items-center gap-1"><span className="h-3 w-2.5 rounded-[1px] bg-tier-prime" /> peak</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2.5 rounded-[1px] bg-tier-high" /> in season</span>
          <span className="flex items-center gap-1"><span className="h-1 w-2.5 rounded-[1px] bg-tier-low" /> off</span>
          <span className="flex items-center gap-1"><span className="h-[2px] w-2.5 rounded-full bg-text" /> {isToday ? 'this month' : MONTH_NAMES[month - 1]}</span>
        </p>
      )}
      {results.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-text-muted">
          <EmptyScene />
          <p>
          {mineOnly
            ? 'No fish in My fish yet. Open any fish and tap “Add to My fish”.'
            : 'No fish match. Try another region, or clear the search.'}
          </p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {listed.slice(0, Math.max(shown, phoneShown)).map((fish, index) => {
            const now = seasonOf(fish, month, regionKey, zoneKey)
            const blocked = cantKeep(fish)
            return (
              <li
                key={fish.id}
                // Rendered for the larger of the two pages; each screen size
                // hides what's past its own.
                className={cx(index >= phoneShown && 'max-sm:hidden', index >= shown && 'sm:hidden')}
              >
                <Link
                  href={`/fish/${encodeURIComponent(fish.id)}`}
                  className="group flex h-full gap-3 rounded-lg border border-border bg-surface p-3 text-text no-underline shadow-card transition-[border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-primary"
                >
                  <span className="relative h-20 w-28 shrink-0 overflow-hidden rounded-md bg-bg">
                    {fish.photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={fish.photo} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
                    ) : (
                      <svg viewBox="0 0 64 40" aria-hidden="true" className="h-full w-full p-4 text-text-muted/40">
                        <path d="M6 20c8-10 26-12 40-4l10-7v22l-10-7C32 32 14 30 6 20z" fill="currentColor" />
                      </svg>
                    )}
                  </span>
                  <span className="flex min-w-0 flex-col gap-1">
                    <span data-fish-name className="font-bold leading-snug">
                      {fish.name}
                      {mine.has(fish.id) && (
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" className="ml-1.5 inline text-accent" role="img" aria-label="In My fish">
                          <path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z" />
                        </svg>
                      )}
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5 text-xs">
                      {blocked ? (
                        <span className="rounded-full border border-nogo-border bg-nogo-bg px-2 py-0.5 font-bold text-nogo-text">
                          {blocked} in {legal?.[fish.id]?.state}
                        </span>
                      ) : (
                        <span
                          className={cx(
                            'rounded-full px-2 py-0.5 font-bold',
                            now === 'peak' && 'bg-accent-tint text-accent',
                            now === 'good' && 'bg-primary-tint text-primary',
                            now === 'off' && 'bg-border text-text-muted',
                          )}
                        >
                          {now === 'peak' ? (isToday ? 'Peak now' : 'Peak') : now === 'good' ? 'In season' : 'Off season'}
                        </span>
                      )}
                      {spawningIn(fish, month) && (
                        <span className="rounded-full bg-marginal-bg px-2 py-0.5 font-bold text-marginal-text">Spawning</span>
                      )}
                      {fish.access !== 'shore' && <span className="text-text-muted">{ACCESS_LABEL[fish.access]}</span>}
                      {pickWarning(fish.id) && <span className="font-semibold text-nogo-text">⚠ {pickWarning(fish.id)}</span>}
                    </span>
                    <SeasonStrip fish={fish} month={month} region={regionKey} zone={zoneKey} />
                    <span className="text-xs text-text-muted">
                      {temp(fish.temp_ideal_low, units)}–{temp(fish.temp_ideal_high, units)} water ·{' '}
                      {fish.regions.map((key) => REGION_LABEL[key] ?? key).join(', ')}
                    </span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      {listed.length > phoneShown && (
        <button
          type="button"
          onClick={() => setPhoneShown((count) => count + PHONE_PAGE)}
          className="min-h-11 self-stretch rounded-md border border-border bg-surface px-4 py-2 text-sm font-semibold text-text hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring sm:hidden"
        >
          Show {Math.min(PHONE_PAGE, listed.length - phoneShown)} more ({listed.length - phoneShown} left)
        </button>
      )}
      {listed.length > shown && (
        <button
          type="button"
          onClick={() => setShown((count) => count + PAGE)}
          className="self-center rounded-md border border-border bg-surface px-4 py-2 text-sm font-semibold text-text hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring max-sm:hidden"
        >
          Show more ({listed.length - shown} left)
        </button>
      )}
    </div>
  )
}

/**
 * Twelve bars, one per month, as tall as the number of fish running then
 * (peak on top of in season), for whatever the other filters leave. Tap
 * a month, or slide along the bars, to browse that month; the list, the
 * season badges and "Bait this month" follow. A radio group for keys.
 */
function MonthChart({
  counts,
  month,
  today,
  onPick,
}: {
  counts: { peak: number; good: number }[]
  month: number
  today: number
  onPick: (month: number) => void
}) {
  const rowRef = useRef<HTMLDivElement>(null)
  const sliding = useRef(false)
  const most = Math.max(1, ...counts.map((count) => count.peak + count.good))
  const at = (event: PointerEvent) => {
    const box = rowRef.current?.getBoundingClientRect()
    if (!box) return
    const index = Math.min(11, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * 12)))
    if (index + 1 !== month) onPick(index + 1)
  }
  const picked = counts[month - 1]
  return (
    <section aria-labelledby="month-chart" className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="month-chart" className="text-sm font-bold text-text">
          {month === today ? 'This month' : MONTH_NAMES[month - 1]}: {picked.peak + picked.good} fish running, {picked.peak} at their peak
        </h2>
        {month !== today ? (
          <button type="button" onClick={() => onPick(today)} className="text-xs font-semibold text-primary underline">
            Back to {MONTH_NAMES[today - 1]}
          </button>
        ) : (
          <span className="text-xs text-text-muted">Tap or slide to plan another month</span>
        )}
      </div>
      <div
        ref={rowRef}
        role="radiogroup"
        aria-label="Month"
        className="grid h-24 cursor-pointer select-none grid-cols-12 items-end gap-1"
        style={{ touchAction: 'pan-y' }}
        onPointerDown={(event) => {
          sliding.current = true
          ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
          at(event)
        }}
        onPointerMove={(event) => sliding.current && at(event)}
        onPointerUp={() => (sliding.current = false)}
        onPointerCancel={() => (sliding.current = false)}
      >
        {counts.map((count, index) => {
          const on = index + 1 === month
          return (
            <button
              key={index}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={`${MONTH_NAMES[index]}: ${count.peak + count.good} fish running`}
              tabIndex={on ? 0 : -1}
              onKeyDown={(event) => {
                const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
                if (!step) return
                event.preventDefault()
                const next = ((index + step + 12) % 12) + 1
                onPick(next)
                ;(event.currentTarget.parentElement?.children[next - 1] as HTMLElement | undefined)?.focus()
              }}
              className={cx(
                'flex h-full flex-col justify-end rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
                on ? 'bg-primary-tint' : '',
              )}
            >
              <span className={cx('w-full rounded-t-[2px] bg-tier-prime', !on && 'opacity-60')} style={{ height: `${(count.peak / most) * 82}%` }} />
              <span className={cx('w-full bg-tier-high', !on && 'opacity-60')} style={{ height: `${(count.good / most) * 82}%` }} />
            </button>
          )
        })}
      </div>
      <div className="grid grid-cols-12 gap-1 text-center text-[11px] tabular-nums text-text-muted" aria-hidden="true">
        {MONTH_NAMES.map((name, index) => (
          <span key={name} className={cx(index + 1 === month && 'font-bold text-text', index + 1 === today && 'underline')}>
            {name.slice(0, 1)}
          </span>
        ))}
      </div>
    </section>
  )
}
