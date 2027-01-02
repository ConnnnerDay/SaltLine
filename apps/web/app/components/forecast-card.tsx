import Link from 'next/link'
import { SectionIcon } from '@/app/components/section-icon'
import { BaitText } from './bait-term'
import { ScoreSteps } from './score-steps'
import { Suspense } from 'react'
import { SeasonBadge, StaleLimitsWarning } from './season-badge'
import { formatAsOf, type SeasonStatus } from '@/lib/regulations'
import { Badge, type BadgeVariant, Button, Card } from './ui'
import { SinkerIcon } from './how-art'
import { HookIt } from './hook-it'
import { hooksFor } from '@/lib/hook-bait'
import { runsFor } from '@/lib/runs'
import { nearShoreWaves, sinkerAdvice } from '@/lib/sinker'
import { bagPhrase, sizePhrase } from '@/lib/size-rule'
import { SizeRuler } from './size-ruler'
import { KeepCheck } from './keep-check'
import { pickWarning } from '@/lib/fish-id'
import { cx } from './ui/cx'
import { SpeciesCalendar } from './species-calendar'
import { HourlyChart } from './hourly-chart'
import { ChartScrub, type ScrubPoint } from './chart-scrub'
import { RigDiagram } from './rig-diagram'
import { RigJump } from './rig-jump'
import { RIGS, cutDownNote, lineLimitAt, rigAllowed, rigAnchor, rigHref, rigsFor, rigsForFish, sinkerText, type RigId } from '@/lib/rigs'
import { RIG_WATER_TIPS, WATER_LABEL, WATER_PHRASE, watersFor } from '@/lib/fishing-style'
import { PLACE_PHRASE, orderForAngler, rigFit, tipsFor, type RigFit } from '@/lib/rig-fit'
import { baitAnchor, baitOutOfSeason, baitToCatch, coastFor, seasonFor, seasonZone } from '@/lib/bait-catching'
import { baitFit, baitTipsFor } from '@/lib/bait-fit'
import { bestTime } from '@/lib/bait-timing'
import type { Preferences } from '@/app/api/preferences/route'
import { TideNow, WhereToFish, YourLimits } from './your-day'
import { TidalCurrents } from './tidal-currents'
import { FishCounts } from './fish-counts'
import { RegulationExtras, type RegulationDetail } from './regulation-extras'
import { FisheryNotices, fisheryNoticesOf } from './fishery-notices'
import { SunAndMoon, WeatherAlerts, type SkyConditions } from './sky'
import { NextDays } from './next-days'
import { WindAndWaves } from './wind-waves'
import { PressureAndWater } from './pressure-water'
import { SurfZone } from './surf-zone'
import { WeatherIcon } from './weather-icon'
import { airTempNow, type AirTempWeather } from '@/lib/air-temp'
import { currentTime } from '@/lib/clock'
import { requestUnits } from '@/lib/request-units'
import { distance, height, heightRange, localizeText, speedRange, temp } from '@/lib/units'
import { ForecastTabs } from './forecast-tabs'
import { ForecastLayoutProvider, HeadlineStats, ShowIf, WithinBitingCount, type StatTileData } from './forecast-layout'
import type { NearbyCam } from '@/lib/get-cams'
import { SpeciesPhotoFigure } from './species-photo'

export type MarinePeriod = {
  name: string
  wind_direction: string | null
  wind_start_kt: [number, number] | null
  wind_end_kt: [number, number] | null
  seas_start_ft: [number, number] | null
  seas_end_ft: [number, number] | null
  // A named part of the zone whose wind differs ("Malibu to Santa Monica
  // and the San Pedro Channel"); the numbers above are for the rest of it.
  local_wind?: { area: string; direction: string | null; wind_kt: [number, number] } | null
}

const SHORE_STYLES = new Set(['surf', 'wade', 'pier', 'bridge', 'jetty', 'dock'])

/** "tonight, building to 5–7 ft · Mon 8–13 ft": how a marine forecast's
 * wind or seas change, period by period, rather than one 24-hour range
 * from the calmest hour to the roughest. */
function periodStory(
  periods: MarinePeriod[],
  start: (period: MarinePeriod) => [number, number] | null,
  end: (period: MarinePeriod) => [number, number] | null,
  format: (range: [number, number]) => string,
): { now: [number, number]; note: string } | null {
  const first = periods[0]
  const firstStart = first ? start(first) : null
  if (!first || !firstStart) return null
  const parts: string[] = []
  const firstEnd = end(first)
  const when = first.name.toLowerCase()
  if (firstEnd && firstEnd[1] !== firstStart[1]) {
    parts.push(`${when}, ${firstEnd[1] > firstStart[1] ? 'building' : 'easing'} to ${format(firstEnd)}`)
  } else {
    parts.push(when)
  }
  // The next period, at its roughest, when it's a change.
  const next = periods[1]
  const nextRanges = next ? [start(next), end(next)].filter((range): range is [number, number] => range !== null) : []
  const nextBig = nextRanges.length > 0 ? nextRanges.reduce((a, b) => (b[1] > a[1] ? b : a)) : null
  if (next && nextBig && nextBig[1] !== (firstEnd ?? firstStart)[1]) parts.push(`${next.name} ${format(nextBig)}`)
  return { now: firstStart, note: parts.join(' · ') }
}

export type ForecastVerdict = 'Excellent' | 'Good' | 'Fair' | 'Challenging' | 'Poor' | 'Unknown'

export type TidePrediction = {
  time: string
  kind: 'high' | 'low'
  height_ft: number
}

export type ForecastTides = {
  station_id: string
  predictions: TidePrediction[]
}

export type SourceStatus = {
  provider: string
  state: 'ok' | 'degraded' | 'unavailable'
  as_of: string
  detail?: string | null
}

export type ActivityTag = 'low' | 'med' | 'high' | 'prime'

export type HourlyActivity = {
  hour: number
  time: string
  level: number
  tag: ActivityTag
  is_now: boolean
  peak: boolean
  reasons: string[]
  sun_event: 'sunrise' | 'sunset' | null
  tide_event: 'high' | 'low' | null
  tide_time: string | null
  feeding: 'major' | 'minor' | null
  /** The hour's forecast wind (kt), when there's an hour-by-hour forecast. */
  wind_kt?: number | null
  /** The hour's forecast visibility (nm), from the NWS grid forecast. */
  visibility_nm?: number | null
  /** Forecast sky cover and chance of thunder this hour (percent). */
  sky_cover_pct?: number | null
  thunder_pct?: number | null
  /** Forecast gusts (kt) and wave height (ft) this hour. */
  gust_kt?: number | null
  wave_ft?: number | null
}

/** apps/api's personalized "your window": the best stretch inside the
 * signed-in user's usual fishing times (and preferred tide). */
export type YourWindow = {
  start: string
  end: string
  tag: HourlyActivity['tag']
  reasons: string[]
}

export type HourlyOutlook = {
  hours: HourlyActivity[]
  your_window?: YourWindow | null
  /** Set when the hours are scored for the signed-in angler's main way of
   * fishing ("kayak", "bridge"...): tide, dark and wind weigh differently. */
  style?: string | null
}

export type Observation = {
  value: number
  unit: string
  is_fallback: boolean
}

export type GuidanceTier = 'prime' | 'good' | 'fair'

export type Regulation = {
  state: string
  min_size: string | null
  bag_limit: string | null
  season: string | null
  notes: string | null
  source_url: string | null
  as_of: string
  possibly_outdated: boolean
  /** This month, read from `season` by apps/api. */
  season_status?: SeasonStatus | null
  season_note?: string | null
  boat_season_status?: string | null
} & Omit<RegulationDetail, 'state' | 'source_url' | 'as_of'>

export type SpeciesPick = {
  id: string
  name: string
  score: number
  tier: GuidanceTier
  reasons: string[]
  explanation: string
  bait: string
  rig: string
  hook_size: string
  sinker: string
  lures: string
  regulation?: Regulation | null
  targets?: string[]
  /** How the rig advice was changed to follow this spot's gear rules. */
  tackle_notes?: string[]
  /** The most hooks allowed on a line for this fish here (apps/api). */
  max_hooks?: number | null
  /** That limit is only with natural bait (Florida's). */
  max_hooks_bait_only?: boolean
  matches_profile?: boolean
  /** A lure or fly angler's pick that's caught on bait, not lures (apps/api). */
  bait_mostly?: boolean
  /** A keeper's pick that's commonly kept to eat (apps/api). */
  good_eating?: boolean
  /** A caution on eating it that depends on where and what size, such as
   * ciguatera in some tropical waters or mercury advice. */
  eating_note?: string | null
  /** Usually fished with heavier rod and line than the angler brings. */
  heavy_for_tackle?: boolean
  /** iNaturalist reports of it near the spot lately (apps/api). */
  seen_nearby?: number
}

/** Sprint 35's `app.domain.guidance.FishingGuidance`. */
export type FishingGuidance = {
  basis: {
    water_temp_f: number
    water_temp_is_fallback: boolean
    month: number
    region: string
  }
  species: SpeciesPick[]
  /** Biting here but closed to harvest in this state right now (a closed
   * season, or catch-and-release only): never mixed into `species`. */
  release_species?: SpeciesPick[]
  tackle_note: string | null
  /** The original "Pack for today" card; absent on older envelopes. */
  pack?: { headline: string; rows: { kind: string; label: string; value: string }[] } | null
  /** 12 levels per species, January first; absent on older envelopes. */
  calendar?: { id: string; name: string; months: ('peak' | 'good' | '')[]; legal?: (string | null)[] }[]
  /** Today's season for keeping each fish that lives here, by id (apps/api `legal_now`). */
  legal_now?: Record<string, string | null>
  disclaimer: string
}

export type ForecastEnvelope = {
  location: { id: string; label: string; timezone: string; lat?: number; lng?: number }
  generated_at: string
  state: 'fresh' | 'stale' | 'partial' | 'unavailable'
  sources: SourceStatus[]
  confidence: { level: string; reasons: string[] }
  warnings: { code: string; message: string; severity: string }[]
  conditions: {
    score?: {
      score: number | null
      verdict: ForecastVerdict
      summary: string
      /** Everything that moved the score, biggest first (apps/api scoring). */
      factors?: { impact: number; description: string }[]
      /** Set when the signed-in user's comfort limits downgraded the verdict. */
      personalized_from?: ForecastVerdict
      /** Signed in: the fishing style this score is for ("pier", "kayak"). */
      style?: string
    } | null
    /** Set when the day exceeds the signed-in user's comfort limits. */
    comfort?: { over_limit: boolean; reasons: string[] } | null
    /** Signed in: another style the user fishes has a better day. */
    style_hint?: { style: string; verdict: ForecastVerdict; score: number | null } | null
    water_temperature: Observation
    wind_range_kt: [number, number] | null
    wave_range_ft: [number, number] | null
    /** The rest of today of near-shore waves (NWS grid): what shore styles
     * fish in and are scored on. */
    shore_wave_range_ft?: [number, number] | null
    /** The marine forecast's first periods as they read. */
    marine_periods?: MarinePeriod[]
    /** Near-shore waves now and at their biggest in the next 24 hours. */
    shore_waves?: { now_ft: number; peak_ft: number; peak_at: string } | null
    wind_direction: string | null
  } | null
  tides: ForecastTides | null
  hourly_outlook: HourlyOutlook | null
  recommendations?: FishingGuidance | null
}

export const VERDICT_TO_BADGE: Record<ForecastVerdict, BadgeVariant> = {
  Excellent: 'go',
  Good: 'go',
  Fair: 'marginal',
  Challenging: 'marginal',
  Poor: 'nogo',
  Unknown: 'neutral',
}

const FORECAST_STATE_TO_BADGE: Record<ForecastEnvelope['state'], BadgeVariant> = {
  fresh: 'go',
  stale: 'marginal',
  partial: 'marginal',
  unavailable: 'nogo',
}

const SOURCE_STATE_TO_BADGE: Record<SourceStatus['state'], BadgeVariant> = {
  ok: 'go',
  degraded: 'marginal',
  unavailable: 'nogo',
}

const PROVIDER_LABELS: Record<string, string> = {
  'nws:marine_zone': 'NWS marine zone',
  'noaa_coops:water_temperature': 'Water temperature',
  'ndbc:buoy': 'NDBC buoy',
  'noaa_coops:tides': 'Tide predictions',
  'noaa_habsos:red_tide': 'Red tide samples (FWC via NOAA HABSOS)',
  'dart:fish_counts': 'Fish counts (Columbia River DART)',
  'cdfw:mpas': 'Marine Protected Areas (CDFW)',
  'nhc:tropical': 'Tropical systems (National Hurricane Center)',
  'usgs:river_flow': 'River flow (USGS)',
  'federal_register:fishery_notices': 'Federal fishing rules (NOAA via Federal Register)',
  'noaa_coops:wind': 'CO-OPS wind (fallback)',
  'nws:gridpoint_wind': 'NWS gridpoint wind (fallback)',
}

function providerLabel(provider: string): string {
  return (
    PROVIDER_LABELS[provider] ??
    provider
      .replace(/[_:]/g, ' ')
      .replace(/\b\w/g, (char) => char.toUpperCase())
  )
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

/**
 * Sprint 33's "full/partial/stale/unavailable source-attributed
 * snapshots" -- each source apps/api fanned out to (marine zone, water
 * temperature, buoy, tides, and the wind-fallback chain when it fires)
 * shown individually, not just folded into the aggregate `state`/
 * `warnings` already rendered above. `detail` (a raw provider error
 * string) is shown only for non-ok sources, since it's the honest
 * "why" behind a degraded/unavailable badge.
 */
function SourceStatusList({ sources }: { sources: SourceStatus[] }) {
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-2">
        {sources.map((source) => (
          <li key={source.provider} className="flex flex-col gap-1 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-text">{providerLabel(source.provider)}</span>
              <Badge variant={SOURCE_STATE_TO_BADGE[source.state]}>
                {capitalize(source.state)}
              </Badge>
            </div>
            {source.state !== 'ok' && source.detail && (
              <p className="break-words text-text-muted">{source.detail}</p>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Tide predictions start at local midnight (apps/api asks NOAA by
 * date), so late in the day most of them are already past. The chart
 * shows the last turn for context and the 24 hours ahead. */
function tideWindow(predictions: ForecastTides['predictions'], now: number) {
  // From the last turn before now (up to ~6 h back), so "now" always
  // sits on the curve between two turns.
  const lastTurn = predictions.reduce(
    (latest, prediction) => {
      const time = new Date(prediction.time).getTime()
      return time <= now && time > latest ? time : latest
    },
    -Infinity,
  )
  const from = Number.isFinite(lastTurn) ? Math.min(lastTurn, now - 2 * 3600 * 1000) : now - 2 * 3600 * 1000
  const inWindow = predictions.filter((prediction) => {
    const time = new Date(prediction.time).getTime()
    return time >= from && time <= now + 24 * 3600 * 1000
  })
  // Old cached data with nothing ahead: show what there is.
  return inWindow.length >= 2 ? inWindow : predictions.slice(0, 8)
}

function TideChart({ tides, timezone }: { tides: ForecastTides; timezone: string }) {
  // The next ~24 hours, from just before now (the table lists the rest):
  // three days of zigzag is too dense to read.
  const points = tideWindow(tides.predictions, currentTime().getTime())
  if (points.length < 2) return null

  const times = points.map((p) => new Date(p.time).getTime())
  const heights = points.map((p) => p.height_ft)
  const minTime = Math.min(...times)
  const maxTime = Math.max(...times)
  const minHeight = Math.min(...heights)
  const maxHeight = Math.max(...heights)
  const timeSpan = maxTime - minTime || 1
  const heightSpan = maxHeight - minHeight || 1

  const timeFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })

  // Positions in percent of the plot box: x inset 6% each side so edge
  // labels fit; y keeps 22% headroom above highs and 26% below lows for
  // their labels.
  const coords = points.map((prediction, index) => ({
    prediction,
    x: 6 + ((times[index] - minTime) / timeSpan) * 88,
    y: 22 + (1 - (prediction.height_ft - minHeight) / heightSpan) * 52,
  }))
  // Water rises and falls in a smooth curve between a high and a low, not
  // a straight line: cosine-ease between each pair of turns.
  const ease = (from: number, to: number, f: number) => from + (to - from) * ((1 - Math.cos(Math.PI * f)) / 2)
  const curve: { x: number; y: number }[] = [coords[0]]
  // The same curve with a time and a height at each step, for hover.
  const scrub: ScrubPoint[] = [
    { x: coords[0].x, y: coords[0].y, label: timeFormatter.format(new Date(times[0])), value: height(points[0].height_ft, requestUnits()) },
  ]
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1]
    const b = coords[i]
    for (let step = 1; step <= 16; step++) {
      const f = step / 16
      curve.push({ x: a.x + (b.x - a.x) * f, y: ease(a.y, b.y, f) })
      scrub.push({
        x: a.x + (b.x - a.x) * f,
        y: ease(a.y, b.y, f),
        label: timeFormatter.format(new Date(times[i - 1] + (times[i] - times[i - 1]) * f)),
        value: height(ease(a.prediction.height_ft, b.prediction.height_ft, f), requestUnits()),
      })
    }
  }
  const line = curve.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(2)} ${c.y.toFixed(2)}`).join(' ')
  const area = `${line} L ${coords[coords.length - 1].x} 100 L ${coords[0].x} 100 Z`
  // Where the water is right now, on the curve.
  const nowMs = currentTime().getTime()
  const nowX = 6 + ((nowMs - minTime) / timeSpan) * 88
  const segment = coords.findIndex((c, i) => i > 0 && times[i - 1] <= nowMs && nowMs <= times[i])
  const nowY =
    segment > 0
      ? ease(
          coords[segment - 1].y,
          coords[segment].y,
          (nowMs - times[segment - 1]) / (times[segment] - times[segment - 1] || 1),
        )
      : null
  // "Now" sits above the dot, unless a high tide's label is already
  // there (right after a high), then below it.
  const nowBelow = coords.some((c) => c.prediction.kind === 'high' && Math.abs(c.x - nowX) < 9)

  return (
    <ChartScrub points={scrub} dotClassName="bg-rain" className="h-40 sm:h-44">
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        role="presentation"
        className="chart-reveal absolute inset-0 h-full w-full"
      >
        <defs>
          <linearGradient id="tide-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-rain)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--color-rain)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#tide-fill)" />
        <path
          d={line}
          fill="none"
          strokeWidth={2.5}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          className="stroke-rain"
        />
        {nowY !== null && (
          <line
            x1={nowX}
            x2={nowX}
            y1={8}
            y2={100}
            strokeWidth={1}
            strokeDasharray="3 3"
            vectorEffect="non-scaling-stroke"
            className="stroke-accent"
          />
        )}
      </svg>
      {nowY !== null && (
        <div className="absolute -translate-x-1/2" style={{ left: `${nowX}%`, top: `${nowY}%` }}>
          <span className="now-ripple absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent" />
          <span className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-2 ring-surface" />
          <span
            className={cx(
              'absolute -translate-x-1/2 whitespace-nowrap text-xs font-bold text-accent',
              nowBelow ? 'translate-y-2' : '-translate-y-[1.6rem]',
            )}
          >
            Now
          </span>
        </div>
      )}
      {coords.map(({ prediction, x, y }) => {
        const high = prediction.kind === 'high'
        return (
          <div
            key={prediction.time}
            className="absolute flex -translate-x-1/2 flex-col items-center"
            style={{ left: `${x}%`, top: `${y}%` }}
          >
            <span className="absolute h-2.5 w-2.5 -translate-y-1/2 rounded-full bg-rain ring-2 ring-surface" />
            <span
              className={cx(
                'absolute whitespace-nowrap text-center text-xs leading-tight tabular-nums',
                high ? 'bottom-2' : 'top-2',
              )}
            >
              <span className="block font-bold text-text">
                {high ? 'High' : 'Low'} {height(prediction.height_ft, requestUnits())}
              </span>
              <span className="block text-text-muted">
                {timeFormatter.format(new Date(prediction.time))}
              </span>
            </span>
          </div>
        )
      })}
    </ChartScrub>
  )
}

/**
 * Sprint 34's tide table -- the text-alternative half of that sprint's
 * "accessible charts, text alternatives" acceptance bar, rendered
 * alongside `TideChart` above (the real accessible representation --
 * the chart is `aria-hidden`). A plain, properly-labeled `<table>` is
 * itself an accessible representation, not a fallback for one. Times
 * are formatted in the *location's* timezone
 * (`forecast.location.timezone`), not the viewer's browser timezone --
 * a tide time is only meaningful relative to the place it's for.
 */
function TideTable({
  tides,
  timezone,
}: {
  tides: ForecastTides
  timezone: string
}) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })

  return (
    <div className="flex flex-col gap-2">
      <div className="relative overflow-x-auto">
        <table className="w-full text-left text-sm sm:w-auto">
          <caption className="sr-only">
            Upcoming high and low tides
          </caption>
          <thead>
            <tr className="text-text-muted">
              <th scope="col" className="py-1 pr-4 font-medium sm:pr-12">
                Time
              </th>
              <th scope="col" className="py-1 pr-4 font-medium sm:pr-12">
                Tide
              </th>
              <th scope="col" className="py-1 font-medium">
                Height
              </th>
            </tr>
          </thead>
          <tbody>
            {(() => {
              const now = currentTime().getTime()
              const upcoming = tides.predictions.filter((prediction) => new Date(prediction.time).getTime() >= now)
              return upcoming.length ? upcoming : tides.predictions
            })().map((prediction) => (
              <tr key={prediction.time} className="border-t border-border">
                <td className="py-1.5 pr-4 text-text sm:pr-12">
                  {formatter.format(new Date(prediction.time))}
                </td>
                <td className="py-1.5 pr-4 text-text sm:pr-12">
                  {prediction.kind === 'high' ? 'High' : 'Low'}
                </td>
                <td className="py-1.5 text-text">{height(prediction.height_ft, requestUnits())}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** A lure line that says the fish isn't a lure fish ("Not a strong lure
 * target", "Primarily caught on bait"); same rule as apps/api's pack. */
const NOT_A_LURE = /^(not|no)\b|\bnot (a|typically|usually|commonly|targeted)\b|^primarily|^rarely/i

const ACTIVITY_BAR: Record<ActivityTag, string> = {
  prime: 'bg-tier-prime',
  high: 'bg-tier-high',
  med: 'bg-tier-med',
  low: 'bg-tier-low',
}

const ACTIVITY_LABEL: Record<ActivityTag, string> = {
  prime: 'Prime',
  high: 'Active',
  med: 'Moderate',
  low: 'Slow',
}

/**
 * Sprint 34's hourly outlook table -- the "text alternatives" half of
 * the acceptance bar (apps/api's `app.domain.timing.
 * build_hourly_outlook`, backend), rendered alongside
 * `HourlyChart` (hourly-chart.tsx) as the real accessible representation
 * (the chart is `aria-hidden`). A plain, properly-labeled `<table>` is
 * itself an accessible representation, not a fallback for one.
 * `hour.reasons`/`tide_event` are apps/api's own plain-language "why"
 * for that hour's estimate, shown verbatim rather than re-derived here.
 */
function HourlyOutlookTable({
  outlook,
  timezone,
}: {
  outlook: HourlyOutlook
  timezone: string
}) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour: 'numeric',
    minute: '2-digit',
  })

  return (
    <div className="flex flex-col gap-2">
      <div className="relative overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">
            Estimated hourly fish-activity level, today, in {timezone}
          </caption>
          <thead>
            <tr className="text-text-muted">
              <th scope="col" className="py-1 pr-4 font-medium">
                Time
              </th>
              <th scope="col" className="py-1 pr-4 font-medium">
                Activity
              </th>
              <th scope="col" className="py-1 font-medium">
                Why
              </th>
            </tr>
          </thead>
          <tbody>
            {outlook.hours.map((hour) => {
              // reasons can already name the tide event; list each once.
              const why = Array.from(
                new Set(
                  [
                    ...hour.reasons,
                    hour.tide_event ? `${capitalize(hour.tide_event)} tide` : null,
                  ].filter((part): part is string => Boolean(part)),
                ),
              ).join(' · ')
              return (
                <tr
                  key={hour.hour}
                  className={cx('border-t border-border', hour.is_now && 'bg-primary/10')}
                >
                  <td className="py-1.5 pr-4 whitespace-nowrap text-text">
                    {formatter.format(new Date(hour.time))}
                    {hour.is_now && <span className="text-text-muted"> (now)</span>}
                  </td>
                  <td className="py-2 pr-4">
                    <span className="flex items-center gap-2.5 whitespace-nowrap">
                      <span aria-hidden="true" className="h-1.5 w-16 overflow-hidden rounded-full bg-border sm:w-24">
                        <span
                          className={cx('block h-full rounded-full', ACTIVITY_BAR[hour.tag])}
                          style={{ width: `${Math.max(4, hour.level)}%` }}
                        />
                      </span>
                      <span className="font-semibold text-text">
                        {ACTIVITY_LABEL[hour.tag]}
                      </span>
                      <span className="text-text-muted tabular-nums">{hour.level}</span>
                      {hour.peak && (
                        <span className="rounded-full bg-amber/15 px-1.5 text-xs font-bold text-amber">
                          Peak
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="py-1.5 break-words text-text-muted">{why || '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

const TAG_RANK: Record<ActivityTag, number> = { low: 0, med: 1, high: 2, prime: 3 }

export type BestWindow = { hours: HourlyActivity[]; tag: ActivityTag }

/**
 * Sprint 32's "best window" -- derived entirely from `hourly_outlook`
 * already on hand, no extra fetch, per `app.domain.timing`'s own
 * docstring flagging this as the natural follow-up. The longest
 * contiguous run of hours at the day's best activity tag (ties broken
 * by whichever run comes first), among the hours that haven't ended
 * yet; `null` when the rest of the day never reaches `high` (a
 * `low`/`med`-only stretch has no window worth calling out).
 */
export function deriveBestWindow(outlook: HourlyOutlook, now: number = Date.now()): BestWindow | null {
  // Only hours that haven't ended yet: at 3 PM, a 1 AM window is no use.
  const hours = outlook.hours.filter((hour) => new Date(hour.time).getTime() + 3_600_000 > now)
  if (hours.length === 0) return null
  const bestRank = Math.max(...hours.map((hour) => TAG_RANK[hour.tag]))
  if (bestRank < TAG_RANK.high) return null
  const bestTag = (Object.keys(TAG_RANK) as ActivityTag[]).find(
    (tag) => TAG_RANK[tag] === bestRank,
  )!

  let bestRun: HourlyActivity[] = []
  let currentRun: HourlyActivity[] = []
  for (const hour of hours) {
    if (hour.tag === bestTag) {
      currentRun = [...currentRun, hour]
      if (currentRun.length > bestRun.length) bestRun = currentRun
    } else {
      currentRun = []
    }
  }
  return bestRun.length > 0 ? { hours: bestRun, tag: bestTag } : null
}

/**
 * Shared by `BestWindowCallout` (the full forecast card) and
 * `app/saved/saved-locations-list.tsx`'s compact per-location row
 * (sprint 32's multi-location dashboard) -- one place formats a
 * `BestWindow` as a time range in the location's own timezone, rather
 * than each caller reimplementing the same `Intl.DateTimeFormat` call.
 */
export function formatBestWindowRange(window: BestWindow, timezone: string): string {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour: 'numeric',
    minute: '2-digit',
  })
  // Each hour's time is when it starts, so the window ends an hour
  // after its last hour starts: hours 4 and 5 PM are "4:00 – 6:00 PM".
  const start = new Date(window.hours[0].time)
  const end = new Date(new Date(window.hours[window.hours.length - 1].time).getTime() + 3_600_000)
  return `${formatter.format(start)} – ${formatter.format(end)}`
}

/**
 * Today's best window as a plain start/end/reasons range, from the same
 * hourly outlook the "Best window today" callout uses, so the Week tab's
 * Today card and "Best bet this week" name the same hours. `undefined`
 * when there is no hourly outlook (callers then fall back to the day
 * outlook's own window); `null` when the rest of today has none.
 */
export function todaysBestRange(
  forecast: ForecastEnvelope,
  now: number = Date.now(),
): { start: string; end: string; reasons: string[] } | null | undefined {
  if (!forecast.hourly_outlook) return undefined
  const window = deriveBestWindow(forecast.hourly_outlook, now)
  if (!window) return null
  const last = window.hours[window.hours.length - 1]
  return {
    start: window.hours[0].time,
    end: new Date(new Date(last.time).getTime() + 3_600_000).toISOString(),
    reasons: Array.from(new Set(window.hours.flatMap((hour) => hour.reasons))),
  }
}

function BestWindowCallout({ window, timezone }: { window: BestWindow; timezone: string }) {
  const rangeLabel = formatBestWindowRange(window, timezone)
  const reasons = Array.from(new Set(window.hours.flatMap((hour) => hour.reasons)))

  return (
    <div
      className={cx(
        'flex flex-col gap-1 rounded-md border border-border border-l-4 bg-surface-raised px-4 py-3.5',
        window.tag === 'prime' ? 'border-l-tier-prime' : 'border-l-tier-high',
      )}
    >
      <span
        className={cx(
          'section-label',
          window.tag === 'prime' ? 'text-accent!' : 'text-primary!',
        )}
      >
        {window.tag === 'prime' ? 'Best window today · prime time' : 'Best window today'}
      </span>
      <span className="text-xl font-bold tabular-nums text-text">{rangeLabel}</span>
      {reasons.length > 0 && (
        <span className="text-sm text-text-muted">{reasons.join(' · ')}</span>
      )}
    </div>
  )
}

function YourWindowCallout({ window, timezone }: { window: YourWindow; timezone: string }) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour: 'numeric',
    minute: '2-digit',
  })
  const start = formatter.format(new Date(window.start))
  const end = formatter.format(new Date(window.end))
  return (
    <div className="flex flex-col gap-1 rounded-md border border-border border-l-4 border-l-primary bg-surface-raised px-4 py-3.5">
      <span className="section-label text-primary!">Your window{window.tag === 'prime' ? ' · prime time' : window.tag === 'high' ? ' · good hours' : ''}</span>
      <span className="text-xl font-bold tabular-nums text-text">
        {start === end ? start : `${start} – ${end}`}
      </span>
      {window.reasons.length > 0 && (
        <span className="text-sm text-text-muted">{window.reasons.join(' · ')}</span>
      )}
    </div>
  )
}

/** The one heading style every forecast section uses: a section label,
 * optional right-hand note. */
function SectionHeader({ title, aside }: { title: string; aside?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 className="section-label flex items-center gap-2">
        <SectionIcon title={title} />
        {title}
      </h2>
      {aside && <span className="text-xs text-text-muted">{aside}</span>}
    </div>
  )
}

/** The day's 0-100 score as a ring meter: the arc fills in the
 * verdict's color over a track of the same surface, the number sits in
 * the middle. Decorative (`aria-hidden`); the headline carries the score
 * as text for screen readers. The arc animates in on load. */
function ScoreRing({ score, colorClass }: { score: number; colorClass: string }) {
  const radius = 42
  const circumference = 2 * Math.PI * radius
  const clamped = Math.max(0, Math.min(100, score))
  return (
    <div aria-hidden="true" className="relative h-20 w-20 shrink-0 sm:h-24 sm:w-24">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={radius} fill="none" strokeWidth="8" className="stroke-border" />
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped / 100)}
          className={cx('score-ring-arc stroke-current', colorClass)}
          style={{ '--ring-length': `${circumference}` } as React.CSSProperties}
        />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="text-2xl font-extrabold tabular-nums text-text sm:text-3xl">{clamped}</span>
        <span className="mt-0.5 text-[0.6875rem] font-semibold text-text-muted">/ 100</span>
      </span>
    </div>
  )
}

/** One stat tile in the "Today's forecast" strip (legacy `.stat-card`):
 * colored top rule, small label, big value, small muted note. */
/** A legacy-style collapsible section row ("TODAY'S TIDES ⌄"). */
function CollapsibleSection({
  title,
  aside,
  open = false,
  children,
}: {
  title: string
  aside?: React.ReactNode
  /** Start open: the main thing on its tab (Rigs & tips, Rules). */
  open?: boolean
  children: React.ReactNode
}) {
  return (
    <details open={open} className="collapsible group min-w-0 border-t border-border first:border-t-0">
      <summary className="flex min-h-14 items-center justify-between gap-3 px-5 py-3.5 in-data-[density=compact]:min-h-11 in-data-[density=compact]:py-2 hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring sm:px-6">
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="section-label flex items-center gap-2 text-text!"><SectionIcon title="" />
            <SectionIcon title={title} />
            {title}
          </span>
          {aside}
        </span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="chevron shrink-0 text-text-muted group-hover:text-text">
          <path d="M6 9 L12 15 L18 9" />
        </svg>
      </summary>
      <div className="flex min-w-0 flex-col gap-4 px-5 pb-6 pt-1 sm:px-6">{children}</div>
    </details>
  )
}

export const VERDICT_GLOW: Record<ForecastVerdict, string> = {
  Excellent: 'var(--color-go-text)',
  Good: 'var(--color-go-text)',
  Fair: 'var(--color-marginal-text)',
  Challenging: 'var(--color-accent)',
  Poor: 'var(--color-danger-text)',
  Unknown: 'transparent',
}

/** The day's call in a few plain words, under the verdict. */
const VERDICT_LINE: Record<ForecastVerdict, string> = {
  Excellent: 'Drop everything and go.',
  Good: 'Worth the drive.',
  Fair: 'Fishable if you work for it.',
  Challenging: 'Tough going. Pick your hours.',
  Poor: 'Better day to fix tackle.',
  Unknown: 'Not enough data to call it.',
}

export const VERDICT_TEXT: Record<ForecastVerdict, string> = {
  Excellent: 'text-go-text',
  Good: 'text-go-text',
  Fair: 'text-marginal-text',
  Challenging: 'text-accent',
  Poor: 'text-danger-text',
  Unknown: 'text-text-muted',
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']

/** A wind direction as a compass point. Older cached forecasts can
 * carry raw degrees ("32.0") from the CO-OPS wind feed. */
export function compassLabel(direction: string): string {
  const degrees = Number(direction)
  if (/^variable$/i.test(direction)) return 'Variable'
  return Number.isFinite(degrees) && direction.trim() !== ''
    ? COMPASS[Math.round(degrees / 22.5) % 16]
    : direction
}

/**
 * "8–13" from a [low, high] range, rounded to *step* (1 for knots, 0.5
 * for feet) so a buoy's 13.4 kt never shows as a false-precision decimal.
 * Shared with the saved-spots cards and the catch log.
 */
export function formatRange(range: [number, number], step = 1): string {
  const round = (value: number) => {
    const rounded = Math.round(value / step) * step
    return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1)
  }
  const [low, high] = range.map(round)
  return low === high ? low : `${low}–${high}`
}

const GUIDANCE_TIER_PILL: Record<GuidanceTier, string> = {
  prime: 'border-accent/50 bg-accent-tint text-accent',
  good: 'border-primary/50 bg-primary-tint text-primary',
  fair: 'border-border bg-surface text-text-muted',
}

/**
 * Sprint 35's "What's biting" -- the original dashboard's ranked species
 * cards. Each card shows apps/api's own `reasons` (the exact numbers the
 * pick was scored on) so no recommendation appears without its "why".
 */
/** A pick's rigs, the best fit for how this angler fishes first, minus
 * the ones their bait choices rule out (rig-fit.ts). */
function pickRigs(pick: SpeciesPick, fit: RigFit): RigId[] {
  // Not a rig with more hooks than the spot allows for this fish
  // (Florida: one hook with bait for redfish, trout and pompano).
  const limit = { max: pick.max_hooks ?? null, baitOnly: Boolean(pick.max_hooks_bait_only) }
  return orderForAngler(rigsForFish(pick.rig, pick.lures, fit.methods.includes('fly')), fit).filter(
    (id) => !fit.leftOut[id] && rigAllowed(id, limit),
  )
}

function WhatsBiting({
  guidance,
  linkFish = false,
  dayVerdict = null,
  profile = null,
}: {
  guidance: FishingGuidance
  linkFish?: boolean
  profile?: Preferences | null
  /** The day's own rating: apps/api holds every pick to Fair on a Poor
   * day and drops each a step on a Challenging one, and says so here. */
  dayVerdict?: ForecastVerdict | null
}) {
  // Reasons every pick shares (today's wind, surf, season) are said once,
  // above the cards; each card keeps only what's particular to that fish.
  // apps/api's per-pick day note ("Held to Fair: today is rated Poor
  // here") is said once, in the banner above.
  guidance = {
    ...guidance,
    species: guidance.species.map((pick) => ({
      ...pick,
      reasons: pick.reasons.filter((reason) => !/^(Held to Fair|Down a step): today is rated/.test(reason)),
    })),
  }
  const shared =
    guidance.species.length > 1
      ? guidance.species[0].reasons.filter((reason) =>
          guidance.species.every((pick) => pick.reasons.includes(reason)),
        )
      : []
  const fit = rigFit(profile)
  return (
    <Card className="flex flex-col gap-4">
      <SectionHeader
        title="What's biting"
        aside={
          guidance.basis.water_temp_is_fallback
            ? 'Based on the monthly average water temperature'
            : `Best bets in ${temp(guidance.basis.water_temp_f, requestUnits())} water`
        }
      />

      {(dayVerdict === 'Poor' || dayVerdict === 'Challenging') && guidance.species.length > 0 && (
        <p className="-mt-1 rounded-md border border-marginal-border bg-marginal-bg px-3 py-2 text-sm text-marginal-text">
          {dayVerdict === 'Poor'
            ? 'Today is rated Poor here, so every fish is held to Fair. They’re who’s around if you do go.'
            : 'Today is rated Challenging here, so each fish is rated a step lower.'}
        </p>
      )}

      {shared.length > 0 && (
        <div className="-mt-1 flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-text">True for all of them today</span>
          <ul className="flex flex-wrap gap-1.5">
            {shared.map((reason) => (
              <li key={reason} className="rounded-full border border-border bg-surface-raised px-2.5 py-1 text-xs text-text">
                {reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {guidance.species.length > 1 && (
        <p className="-mt-2 text-xs text-text-muted sm:hidden">
          Swipe for more →
        </p>
      )}
      {guidance.species.length === 0 ? (
        <p className="text-sm text-text-muted">
          None of the fish we track for this area are in range at{' '}
          {temp(guidance.basis.water_temp_f, requestUnits())} right now.
        </p>
      ) : (
        // Phones: a swipeable row (snap per card, next card peeking in);
        // wider screens: a 2/3/4-column grid.
        <ol className="no-scrollbar -mx-5 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3 2xl:grid-cols-4">
          {guidance.species.map((pick, index) => (
            <WithinBitingCount key={pick.id} index={index}>
            <li
              className="group flex w-[84%] shrink-0 snap-start flex-col gap-2.5 overflow-hidden rounded-md border sm:w-auto border-border bg-surface-raised p-3 transition-[border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-primary/60"
            >
              <ShowIf option="biting_photos">
                <SpeciesPhotoFigure id={pick.id} name={pick.name} compact />
              </ShowIf>
              <div className="flex flex-col gap-2 px-1">
                <div className="flex items-start justify-between gap-2">
                  {linkFish ? (
                    <a href={`/fish/${encodeURIComponent(pick.id)}`} className="text-base font-bold leading-snug text-text no-underline hover:underline">{pick.name}</a>
                  ) : (
                    <span className="text-base font-bold leading-snug text-text">{pick.name}</span>
                  )}
                  <span
                    aria-label={`Rank ${index + 1}`}
                    className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-border px-1.5 text-xs font-bold tabular-nums text-text"
                  >
                    {index + 1}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={cx(
                      'rounded-full border px-2 py-0.5 text-xs font-semibold',
                      GUIDANCE_TIER_PILL[pick.tier],
                    )}
                  >
                    {capitalize(pick.tier)}
                  </span>
                  {pick.matches_profile && (
                    <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-contrast">
                      Your target
                    </span>
                  )}
                  {pick.good_eating && (
                    <span className="rounded-full border border-go-border bg-go-bg px-2 py-0.5 text-xs font-semibold text-go-text">
                      Good to eat
                    </span>
                  )}
                  {pick.heavy_for_tackle && (
                    <span className="rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-text-muted">
                      Heavier gear
                    </span>
                  )}
                  {pick.bait_mostly && (
                    <span className="rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-text-muted">
                      Mostly on bait
                    </span>
                  )}
                  {pickWarning(pick.id) && (
                    <span className="rounded-full border border-marginal-border bg-marginal-bg px-2 py-0.5 text-xs font-bold text-marginal-text">
                      ⚠ {pickWarning(pick.id)}
                    </span>
                  )}
                </div>
                <p className="text-sm text-text">
                  <span className="text-text-muted">Bait: </span>
                  <BaitText text={pick.bait} />
                </p>
                {pickRigs(pick, fit)[0] && (
                  // The rig's name opens its full entry in "Rigs & tips"
                  // below; the one that suits how they fish when the fish
                  // takes more than one.
                  <p className="text-sm text-text">
                    <span className="text-text-muted">Rig: </span>
                    <RigJump id={pickRigs(pick, fit)[0]} name={RIGS[pickRigs(pick, fit)[0]].name} href={rigHref(pickRigs(pick, fit)[0])} />
                    {pick.hook_size && (
                      <>
                        <span className="text-text-muted"> · Hook </span>
                        {pick.hook_size}
                      </>
                    )}
                  </p>
                )}
                {pick.eating_note && profile?.keep_fish && profile.keep_fish !== 'release' && (
                  <p className="text-sm text-text">
                    <span className="text-text-muted">If you keep it: </span>
                    {pick.eating_note}
                  </p>
                )}
                {pick.regulation && (
                  <p className="text-sm text-text">
                    <span className="text-text-muted">{pick.regulation.state} limits: </span>
                    {[sizePhrase(pick.regulation), bagPhrase(pick.regulation.bag_limit)]
                      .filter(Boolean)
                      .join(' · ') || 'see state rules'}
                  </p>
                )}
                {pick.regulation && (
                  <SeasonBadge status={pick.regulation.season_status} note={pick.regulation.season_note} boatStatus={pick.regulation.boat_season_status} quiet />
                )}
                {pick.reasons.some((reason) => !shared.includes(reason)) && (
                <ul className="mt-0.5 flex flex-col gap-1 border-t border-border pt-2.5 text-xs leading-relaxed text-text-muted">
                  {pick.reasons.filter((reason) => !shared.includes(reason)).map((reason) => (
                    <li key={reason} className="flex gap-2">
                      <span aria-hidden="true" className="mt-[0.45rem] h-1 w-1 shrink-0 rounded-full bg-text-muted" />
                      {reason}
                    </li>
                  ))}
                </ul>
                )}
              </div>
            </li>
            </WithinBitingCount>
          ))}
        </ol>
      )}

      {guidance.tackle_note && (
        <p className="rounded-md border border-marginal-border bg-marginal-bg px-3 py-2 text-sm text-marginal-text">
          {guidance.tackle_note}
        </p>
      )}

      {/* Closed or release-only fish (guidance.release_species) aren't
          picks: only the ones people are reporting here lately are named,
          as fish to release or check the rules on, never to keep. */}
      {(() => {
        const reported = (guidance.release_species ?? []).filter((pick) => (pick.seen_nearby ?? 0) > 0).slice(0, 4)
        if (reported.length === 0) return null
        return (
          <section aria-labelledby="release-reported" className="flex flex-col gap-2 border-t border-border pt-3">
            <h3 id="release-reported" className="text-sm font-bold text-text">Also reported near here: release or check first</h3>
            <p className="text-xs text-text-muted">
              People have reported these nearby lately, but today they’re closed, catch-and-release only, or we can’t confirm the season.
            </p>
            <ul className="flex flex-col gap-1.5">
              {reported.map((pick) => (
                <li key={pick.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-text">
                  {linkFish ? (
                    <a href={`/fish/${encodeURIComponent(pick.id)}`} className="font-semibold text-text no-underline hover:underline">{pick.name}</a>
                  ) : (
                    <span className="font-semibold">{pick.name}</span>
                  )}
                  <span className="text-xs text-text-muted">
                    {pick.seen_nearby} {pick.seen_nearby === 1 ? 'report' : 'reports'}
                  </span>
                  {pick.regulation?.season_note && pick.regulation.season_status && pick.regulation.season_status !== 'open' ? (
                    <SeasonBadge status={pick.regulation.season_status} note={pick.regulation.season_note} boatStatus={pick.regulation.boat_season_status} />
                  ) : (
                    <span className="text-xs text-text-muted">
                      We don’t have {pick.regulation?.state ? `${pick.regulation.state}’s` : 'the state’s'} rules for it: check before keeping one
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )
      })()}
    </Card>
  )
}

const _MONTH_INITIALS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D']
const _MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

/**
 * "Rigs & tips": the rigs today's picks call for, taught once each --
 * a diagram (rig-diagram.tsx), how to tie it and how to fish it
 * (lib/rigs.ts) -- then the exact hook, sinker and setup for each of
 * today's fish that use it. Rigs are ordered by the best-ranked pick
 * that uses them as its main rig; a fish that lists an alternative rig
 * is named under that rig too ("also works for").
 */
function RigsAndTips({
  guidance,
  profile = null,
  conditions = null,
  shoreWaves,
  spot = null,
}: {
  guidance: FishingGuidance
  profile?: Preferences | null
  conditions?: { wind_range_kt: [number, number] | null; wave_range_ft: [number, number] | null } | null
  /** The waves at the beach for sinker sizing (`nearShoreWaves`). */
  shoreWaves?: { range: [number, number] | null; label: string }
  /** Where and when: picks the bait that can be caught here this month. */
  spot?: {
    lat?: number
    lng?: number
    timezone: string
    at: string
    tides?: TidePrediction[]
    sun?: { sunrise: string; sunset: string } | null
  } | null
}) {
  const waters = watersFor(profile)
  const sinkers = sinkerAdvice(
    waters.slice(0, 3),
    shoreWaves ? shoreWaves.range : conditions?.wave_range_ft,
    conditions?.wind_range_kt,
    shoreWaves?.label,
  )
  // Where, how and with what they fish (rig-fit.ts): a pick's main rig
  // is the one that suits them, and rigs their bait choices rule out
  // (lures, live bait) are left off with a note.
  const fit = rigFit(profile)
  // An experienced angler sees each fish's hook and sinker on the folded
  // rig row, without opening it.
  const specsUpFront = profile?.experience === 'experienced'
  // For someone who catches their own bait: how to catch today's baits,
  // on this coast, this month (bait-catching.ts).
  const month = spot
    ? Number(new Intl.DateTimeFormat('en-US', { month: 'numeric', timeZone: spot.timezone }).format(new Date(spot.at)))
    : new Date().getMonth() + 1
  const coast = spot ? coastFor(spot.lat, spot.lng) : null
  const zone = spot ? seasonZone(spot.lat, spot.lng) : null
  // Their bait (bait-fit.ts: where, how, live bait) first; a bait today's
  // fish want that isn't "theirs" still shows if they can catch it here.
  const bait = baitFit(profile, coast, zone)
  const baitRank = (id: (typeof bait.yours)[number]) => (bait.yours.includes(id) ? bait.yours.indexOf(id) : Infinity)
  const catchBait = fit.catchesBait && !bait.luresOnly
    ? baitToCatch(guidance.species, { coast, month, places: fit.places, zone })
        .filter(({ method }) => !bait.leftOut[method.id])
        .sort((a, b) => baitRank(a.method.id) - baitRank(b.method.id))
        .slice(0, 4)
    : []
  const offSeason = fit.catchesBait && !bait.luresOnly
    ? baitOutOfSeason(guidance.species, { coast, month, zone }).filter((method) => !bait.leftOut[method.id])
    : []
  // A hook limit on every line here (Alaska's two, SF Bay's three): a
  // sabiki has to be cut down to fit.
  // Washington exempts forage fish jigs (a sabiki is one) from its limits.
  const sabikiFree = zone === 'washington'
  const lineLimit = sabikiFree ? null : lineLimitAt(guidance.species)
  const groups = new Map<RigId, { main: SpeciesPick[]; also: SpeciesPick[] }>()
  const skipped = new Set<RigId>()
  for (const pick of guidance.species) {
    for (const id of rigsFor(pick.rig)) if (fit.leftOut[id]) skipped.add(id)
    pickRigs(pick, fit).forEach((id, index) => {
      const group = groups.get(id) ?? { main: [], also: [] }
      ;(index === 0 ? group.main : group.also).push(pick)
      groups.set(id, group)
    })
  }
  // Some pick's main rig before alternatives, then the rigs that suit
  // how they fish, best first; otherwise pick order.
  const rank = (id: RigId) => (fit.yours.includes(id) ? fit.yours.indexOf(id) : Infinity)
  const entries = [...groups.entries()]
  const ordered = entries
    .map((entry, index) => ({ entry, index }))
    .sort(
      (a, b) =>
        Number(a.entry[1].main.length === 0) - Number(b.entry[1].main.length === 0) ||
        rank(a.entry[0]) - rank(b.entry[0]) ||
        a.index - b.index,
    )
    .map(({ entry }) => entry)

  // Tips for where they fish: by place (kayak, bridge), else by the
  // kind of water it falls into.
  const rigTips = (id: RigId): { key: string; label: string; tip: string }[] => {
    const byPlace = tipsFor(id, fit.places)
      .filter((entry) => entry.yours)
      .slice(0, 2)
      .map(({ place, tip }) => ({ key: place, label: PLACE_PHRASE[place], tip }))
    if (byPlace.length) return byPlace
    return waters
      .map((water) => ({ key: water, label: WATER_PHRASE[water], tip: RIG_WATER_TIPS[id]?.[water] ?? '' }))
      .filter((entry) => entry.tip)
  }

  return (
    <>
      {[...skipped].filter((id) => !groups.has(id)).length > 0 && (
        <p className="text-xs text-text-muted">
          Left out because of your profile:{' '}
          {[...skipped]
            .filter((id) => !groups.has(id))
            .map((id) => `${RIGS[id].name} (${fit.leftOut[id]?.toLowerCase()})`)
            .join(', ')}
          .
        </p>
      )}
      {sinkers.length > 0 && (
        <section className="flex flex-col gap-2.5 rounded-md border border-border bg-surface-raised p-4 sm:p-5">
          <h4 className="section-label">Sinker for today&apos;s water</h4>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {sinkers.map((advice) => (
              <li key={advice.water} className="flex gap-3 text-sm">
                <SinkerIcon kind={advice.kind} className="h-11 w-11 shrink-0" />
                <span className="flex min-w-0 flex-col gap-1">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-xs font-semibold text-text-muted">{WATER_LABEL[advice.water]}</span>
                  <span className="text-lg font-bold tabular-nums text-text">{localizeText(advice.weight, requestUnits())}</span>
                  <span className="font-semibold text-text">{advice.kind}</span>
                </span>
                <span className="text-text-muted">{localizeText(advice.why, requestUnits())}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ol className="flex flex-col gap-2.5">
        {ordered.map(([id, group]) => {
          const rig = RIGS[id]
          // A fish's hook and sinker go under its main rig only; under an
          // alternative rig it's just named in "For today".
          const fish = group.main.length > 0 ? group.main : group.also
          return (
            <li key={id}>
              {/* Folded to its name and today's fish; a rig name on a
                  "What's biting" card opens it (rig-jump.tsx). */}
              <details id={rigAnchor(id)} className="group/rig scroll-mt-36 rounded-md border border-border bg-surface-raised">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-md px-4 py-3 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring sm:px-5 [&::-webkit-details-marker]:hidden">
                  <span className="flex min-w-0 items-center gap-3.5">
                  {/* The rig at a glance while folded; open, the full
                      drawing below takes over. */}
                  <span aria-hidden="true" className="hidden w-28 shrink-0 overflow-hidden rounded-md border border-border bg-bg/60 sm:block group-open/rig:sm:hidden">
                    <RigDiagram id={id} className="h-auto w-full" />
                  </span>
                  <span className="flex min-w-0 flex-col gap-1.5">
                    <span className="flex flex-wrap items-center gap-2 text-base font-bold text-text">
                      {rig.name}
                      {fit.why[id] && (
                        <span className="rounded-full bg-go-bg px-2 py-0.5 text-xs font-bold text-go-text">
                          Suits you: {fit.why[id]}
                        </span>
                      )}
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-text-muted">{group.main.length > 0 ? 'For today:' : 'Also works for:'}</span>
                      {group.main.map((pick) => (
                        <span key={pick.id} className="rounded-full bg-primary-tint px-2 py-0.5 font-semibold text-primary">
                          {pick.name}
                        </span>
                      ))}
                      {group.also.length > 0 && (
                        <span className="text-text-muted">
                          {group.main.length > 0 ? 'also ' : ''}
                          {group.also.map((pick) => pick.name).join(', ')}
                        </span>
                      )}
                    </span>
                    {specsUpFront && group.main.length > 0 && (
                      <span className="flex flex-col gap-0.5 text-xs text-text group-open/rig:hidden">
                        {group.main.map((pick) => (
                          <span key={pick.id}>
                            <span className="font-semibold">{pick.name}:</span> {pick.hook_size} · {sinkerText(pick.sinker)}
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-text-muted group-hover/rig:text-text">
                    <span className="group-open/rig:hidden">Details</span>
                    <span className="hidden group-open/rig:inline">Hide</span>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="transition-transform group-open/rig:rotate-180">
                      <path d="M6 9 L12 15 L18 9" />
                    </svg>
                  </span>
                </summary>
              <div className="grid grid-cols-1 gap-5 border-t border-border p-4 sm:p-5 md:grid-cols-[minmax(0,22rem)_1fr]">
              <div className="rounded-md border border-border bg-bg/60 p-2 self-start">
                <RigDiagram id={id} className="h-auto w-full" />
              </div>

              <div className="flex min-w-0 flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <p className="text-sm leading-relaxed text-text-muted">{localizeText(rig.summary, requestUnits())}</p>
                  {(() => {
                    // A deep-drop rig or sabiki allowed only cut down to
                    // the spot's hook limit for one of these fish.
                    const note = (id === 'sabiki' && sabikiFree ? [] : [...group.main, ...group.also])
                      .map((pick) => cutDownNote(id, { max: pick.max_hooks ?? null, baitOnly: Boolean(pick.max_hooks_bait_only) }))
                      .find(Boolean)
                    return note && <p className="text-xs font-semibold text-marginal-text">{note}</p>
                  })()}
                  <p className="text-xs text-text-muted">
                    <span className="font-semibold text-text">Line: </span>
                    {localizeText(rig.line.main, requestUnits())}
                    <span className="font-semibold text-text"> · Leader: </span>
                    {localizeText(rig.line.leader, requestUnits())}
                  </p>
                  {rigTips(id).map(({ key, label, tip }) => (
                    <p
                      key={key}
                      className="rounded-md border-l-4 border-l-primary bg-primary-tint px-3 py-2 text-sm text-text"
                    >
                      <span className="font-semibold">{label}: </span>
                      {localizeText(tip, requestUnits())}
                    </p>
                  ))}
                </div>

                <Link
                  href={rigHref(id)}
                  className="flex w-fit items-center gap-1.5 text-sm font-semibold text-primary"
                >
                  How to tie it, fish it and its knots
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M9 6 L15 12 L9 18" />
                  </svg>
                </Link>

                <section className="flex flex-col gap-2 border-t border-border pt-3">
                  <h4 className="section-label">Hook &amp; sinker for today&apos;s fish</h4>
                  <ul className="flex flex-col gap-2.5">
                    {fish.map((pick) => (
                      <li key={pick.id} className="flex flex-col gap-0.5 text-sm">
                        <span className="font-semibold text-text">{pick.name}</span>
                        <span className="text-text">
                          <span className="text-text-muted">Hook </span>
                          {pick.hook_size}
                          <span className="text-text-muted"> · Sinker </span>
                          {sinkerText(pick.sinker)}
                        </span>
                        <span className="text-xs text-text-muted">
                          Setup: {pick.rig}
                          {pick.lures && !NOT_A_LURE.test(pick.lures) && ` · Lures: ${pick.lures}`}
                        </span>
                        {(pick.tackle_notes?.length ?? 0) > 0 && (
                          <ul className="flex flex-col gap-0.5 text-xs font-semibold text-marginal-text">
                            {pick.tackle_notes!.map((note) => (
                              <li key={note}>Local rule: {note}</li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
              </div>
              </details>
            </li>
          )
        })}
      </ol>
      {/* Their own rigs (a kayak troller's trolling rig) when today's fish
          don't call for them: linked, not claimed for a fish. */}
      {fit.yours.some((id) => !groups.has(id)) && (
        <p className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="text-text-muted">Also for how you fish:</span>
          {fit.yours
            .filter((id) => !groups.has(id))
            .slice(0, 4)
            .map((id) => (
              <Link
                key={id}
                href={rigHref(id)}
                className="rounded-full border border-border px-2.5 py-0.5 font-semibold text-text no-underline hover:border-primary"
              >
                {RIGS[id].name}
              </Link>
            ))}
        </p>
      )}
      {(catchBait.length > 0 || offSeason.length > 0) && (
        <section className="flex flex-col gap-2.5 rounded-md border border-border bg-surface-raised p-4 sm:p-5">
          <h4 className="section-label">Catch today&apos;s bait</h4>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {catchBait.map(({ method, fish }) => (
              <li key={method.id} className="flex flex-col gap-1 text-sm">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-bold text-text">{method.name}</span>
                  <span className="text-xs font-semibold text-text-muted">{method.tool}</span>
                </span>
                <span className="text-xs text-text-muted">
                  For {fish.slice(0, 4).join(', ')}
                  {fish.length > 4 ? ` and ${fish.length - 4} more` : ''}
                </span>
                {(() => {
                  const time = spot
                    ? bestTime(method.id, { tides: spot.tides ?? [], sun: spot.sun, now: currentTime(), timeZone: spot.timezone })
                    : null
                  return (
                    time && (
                      <span className={time.now ? 'text-xs font-bold text-go-text' : 'text-xs font-semibold text-text'}>
                        {time.when}: <span className="font-normal text-text-muted">{time.why}</span>
                      </span>
                    )
                  )
                })()}
                <span className="text-text">
                  {localizeText(baitTipsFor(method.id, fit.places)[0]?.tip ?? method.how[0], requestUnits())}
                </span>
                {method.id === 'sabiki' && cutDownNote('sabiki', lineLimit) && (
                  <span className="text-xs font-semibold text-marginal-text">{cutDownNote('sabiki', lineLimit)}</span>
                )}
                <Link href={`/fish/bait#${baitAnchor(method.id)}`} className="w-fit text-xs font-semibold text-primary">
                  How to catch and keep them
                </Link>
              </li>
            ))}
          </ul>
          {offSeason.length > 0 && (
            <p className="text-xs text-text-muted">
              Not around this time of year:{' '}
              {offSeason
                .map((method) => `${method.name.replace(/ \(.*\)$/, '').toLowerCase()} (${seasonFor(method, zone).replace(/ \(.*\)$/, '')})`)
                .join(', ')}
              .
            </p>
          )}
        </section>
      )}
      {hooksFor(guidance.species.map((pick) => pick.bait).join('; ')).length > 0 && (
        <section className="flex flex-col gap-2 rounded-md border border-border bg-surface-raised p-4 sm:p-5">
          <h4 className="section-label">Today&apos;s baits</h4>
          <HookIt
            hows={hooksFor(guidance.species.map((pick) => pick.bait).join('; '))}
            units={requestUnits()}
            label="How to hook today's baits"
          />
        </section>
      )}
      <p className="text-xs text-text-muted">{guidance.disclaimer}</p>
    </>
  )
}

/** "Runs & migrations": the seasonal runs on now in this region and the
 * ones starting in the next two months (lib/runs.ts), each with what's
 * happening and how to fish it. */
function RunsAndMigrations({ guidance, linkFish }: { guidance: FishingGuidance; linkFish: boolean }) {
  const runs = runsFor(guidance.basis.region, guidance.basis.month)
  if (runs.length === 0) return null
  const names = new Map<string, string>([
    ...(guidance.calendar ?? []).map((row) => [row.id, row.name] as [string, string]),
    ...guidance.species.map((pick) => [pick.id, pick.name] as [string, string]),
  ])
  const units = requestUnits()
  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {runs.map(({ run, status, startsIn }) => {
        const fish = run.fish.filter((id) => names.has(id))
        // A run of fish you can't keep here right now isn't a reason to go:
        // say so rather than "On now".
        const legal = guidance.legal_now
        const closedHere = (id: string) => Boolean(legal && id in legal && legal[id] !== 'open')
        const allClosed = status === 'now' && fish.length > 0 && fish.every(closedHere)
        return (
          <li key={run.id} className="flex flex-col gap-2 rounded-md border border-border bg-surface-raised p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-text">{run.title}</span>
              <span
                className={cx(
                  'rounded-full px-2.5 py-0.5 text-xs font-bold',
                  allClosed
                    ? 'border border-nogo-border bg-nogo-bg text-nogo-text'
                    : status === 'now'
                      ? 'bg-accent-tint text-accent'
                      : 'bg-border text-text-muted',
                )}
              >
                {allClosed
                  ? 'On now · can’t keep them here'
                  : status === 'now'
                  ? 'On now'
                  : `Starts in ${_MONTH_NAMES[(guidance.basis.month - 1 + (startsIn ?? 1)) % 12]}`}
              </span>
            </div>
            <p className="text-sm leading-relaxed text-text">{localizeText(run.what, units)}</p>
            <p className="text-sm leading-relaxed text-text-muted">
              <span className="font-semibold text-text">How: </span>
              {localizeText(run.how, units)}
            </p>
            {fish.length > 0 && (
              <p className="flex flex-wrap gap-1.5 text-xs">
                {fish.map((id) => {
                  const closed = closedHere(id)
                  const label = closed
                    ? `${names.get(id)}: ${legal?.[id] === 'release_only' ? 'release only' : legal?.[id] === 'closed' ? 'closed now' : legal?.[id] === 'prohibited' ? 'no harvest' : legal?.[id] === 'no_fishing' ? 'closed to fishing' : 'check rules'}`
                    : names.get(id)
                  const tone = closed
                    ? 'border border-nogo-border bg-nogo-bg text-nogo-text'
                    : 'bg-primary-tint text-primary'
                  return linkFish ? (
                    <a key={id} href={`/fish/${id}`} className={cx('rounded-full px-2 py-0.5 font-semibold no-underline hover:underline', tone)}>
                      {label}
                    </a>
                  ) : (
                    <span key={id} className={cx('rounded-full px-2 py-0.5 font-semibold', tone)}>
                      {label}
                    </span>
                  )
                })}
              </p>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** "Size & bag limits": the state rules for today's picks, each with its
 * snapshot date and a link to the official source. */
function SizeAndBagLimits({ guidance, profile = null }: { guidance: FishingGuidance; profile?: Preferences | null }) {
  const picks = guidance.species.filter((pick) => pick.regulation)
  return (
    <div className="flex flex-col gap-4">
    {picks.some((pick) => pick.regulation!.possibly_outdated) && (
      <StaleLimitsWarning asOf={picks[0].regulation!.as_of} />
    )}
    <KeepCheck
      units={requestUnits()}
      asOf={formatAsOf(picks[0].regulation!.as_of)}
      options={picks.map((pick) => ({ key: pick.id, label: pick.name, ...pick.regulation! }))}
      profile={profile}
    />
    <ul className="flex flex-col divide-y divide-border">
      {picks.map((pick) => {
        const regulation = pick.regulation!
        return (
          <li key={pick.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 text-sm">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-semibold text-text">{pick.name}</span>
              <span className="text-xs text-text-muted">{regulation.state}</span>
            </span>
            <span className="text-text">
              {[
                sizePhrase(regulation),
                bagPhrase(regulation.bag_limit),
                regulation.season,
              ]
                .filter(Boolean)
                .join(' · ') || 'See state rules'}
            </span>
            <SizeRuler rule={regulation} units={requestUnits()} />
            <SeasonBadge status={regulation.season_status} note={regulation.season_note} boatStatus={regulation.boat_season_status} />
            {regulation.notes && <span className="text-text-muted">{regulation.notes}</span>}
            <RegulationExtras regulation={regulation} units={requestUnits()} profile={profile} />
          </li>
        )
      })}
    </ul>
    </div>
  )
}

/**
 * Presentational rendering of a `ForecastEnvelope`, laid out like the
 * original Saltline dashboard and shared by both forecast pages:
 *
 * 1. "Today's forecast" -- the verdict as a big colored headline beside
 *    a 0-100 score ring (`ScoreRing`), apps/api's plain-language summary,
 *    then stat tiles for water temp, wind, waves (rounded by
 *    `formatRange`) and confidence/freshness.
 * 2. "Fishing activity today" -- `HourlyChart` (hourly-chart.tsx).
 * 3. "When to fish" -- the best window, plus the signed-in user's own
 *    window when their profile has usual times.
 * 4. "What's biting" -- sprint 35's ranked picks, each with its reasons.
 * 5. Collapsible rows for pack for today, rigs & tips (sprint 35's tackle detail), the
 *    species calendar, tides, the hour-by-hour table (the chart's
 *    accessible text alternative), sprint 33's per-source status, and
 *    warnings.
 *
 * The verdict is always visible text, never color alone.
 * `VERDICT_TO_BADGE`/`deriveBestWindow`/`formatBestWindowRange` stay
 * exported for `app/saved/saved-locations-list.tsx`'s compact rows.
 */
export function ForecastCard({
  forecast,
  cams = [],
  profile = null,
  nearby = null,
  seen = null,
  reports = null,
}: {
  forecast: ForecastEnvelope
  /** "Nearby spots today" (streams in; shown on the Week tab). */
  nearby?: React.ReactNode
  /** "Fish seen nearby lately" (streams in; shown on the Biting tab). */
  seen?: React.ReactNode
  /** "Angler reports" (streams in under the alerts; signed-in pages only). */
  reports?: React.ReactNode
  /** Nearby public live-cam links (lib/get-cams.ts). */
  cams?: NearbyCam[]
  /** The signed-in user's fishing profile; null on the public share page. */
  profile?: Preferences | null
}) {
  const score = forecast.conditions?.score
  const bestWindow = forecast.hourly_outlook ? deriveBestWindow(forecast.hourly_outlook) : null
  // Every other timestamp in this card (tides, hourly outlook, the best-
  // window callout) is formatted in the location's own timezone via
  // Intl.DateTimeFormat -- `generated_at` was the one left as apps/api's
  // raw ISO datetime string, unreadable at a glance and the one
  // inconsistent date in the card.
  const generatedAtLabel = new Intl.DateTimeFormat('en-US', {
    timeZone: forecast.location.timezone,
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(forecast.generated_at))

  const verdict = score?.verdict ?? 'Unknown'
  const conditions = forecast.conditions
  // The waves a shore angler's sinker fights: the beach's surf, not the
  // marine forecast's seas further out. The near-shore range is the rest of
  // today's, the same one the score uses (never under a nearby buoy).
  const shoreWaves = nearShoreWaves(
    (conditions as { weather?: { surf_zone?: { periods?: { surf_height: string | null }[] } | null } | null } | null)
      ?.weather?.surf_zone?.periods?.[0]?.surf_height,
    conditions?.shore_wave_range_ft
      ? conditions.shore_wave_range_ft
      : (forecast.hourly_outlook?.hours ?? [])
          .filter((hour) => new Date(hour.time).getTime() >= Date.parse(forecast.generated_at) - 3_600_000)
          .map((hour) => hour.wave_ft),
    conditions?.wave_range_ft,
  )
  const waterTemp = conditions?.water_temperature
  const sourcesDown = forecast.sources.filter((source) => source.state !== 'ok').length
  const weatherNow = (
    forecast.conditions as {
      weather?: {
        now: {
          name: string
          temperature_f: number | null
          short_forecast: string
          sky: string
          precip_pct: number | null
          is_daytime?: boolean
        } | null
      } | null
    } | null
  )?.weather?.now
  const airNow = airTempNow((forecast.conditions as { weather?: AirTempWeather | null } | null)?.weather, currentTime().getTime())
  // The period's own temperature: today's high, or tonight's low.
  const periodTemp =
    weatherNow?.temperature_f != null
      ? `${weatherNow.is_daytime === false ? 'low' : 'high'} ${temp(weatherNow.temperature_f, requestUnits())}`
      : null

  // Every headline number this spot has, in default order; the user picks
  // which (up to four) show, in Customize (./forecast-layout).
  const tz = forecast.location.timezone
  const units = requestUnits()
  const clock = (iso: string) =>
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
  const now = currentTime().getTime()
  const upcomingTides = (forecast.tides?.predictions ?? []).filter((tide) => new Date(tide.time).getTime() > now)
  const sunTimes = (forecast.conditions as SkyConditions | null)?.sun_times
  const barometer = (
    forecast.conditions as { weather?: { barometer?: { latest_mb: number; trend: string } | null } | null } | null
  )?.weather?.barometer
  // Wind and seas as the marine forecast tells it, period by period; the
  // waves at the beach for anglers who fish from shore.
  const periods = conditions?.marine_periods ?? []
  const windStory = periodStory(periods, (p) => p.wind_start_kt, (p) => p.wind_end_kt, (range) => speedRange(range, units))
  const seasStory = periodStory(periods, (p) => p.seas_start_ft, (p) => p.seas_end_ft, (range) => heightRange(range, units))
  const windDir = periods[0]?.wind_direction ?? conditions?.wind_direction ?? null
  const localWind = periods.slice(0, 2).find((p) => p.local_wind)?.local_wind ?? null
  const fishesFromShore = SHORE_STYLES.has(profile?.fishing_types?.[0] ?? 'surf')
  const beachWaves = fishesFromShore ? (conditions?.shore_waves ?? null) : null
  const peakLabel = beachWaves
    ? new Intl.DateTimeFormat('en-US', { timeZone: forecast.location.timezone, weekday: 'short', hour: 'numeric' }).format(
        new Date(beachWaves.peak_at),
      )
    : ''
  const shoreNote = beachWaves
    ? beachWaves.peak_ft - beachWaves.now_ft >= 1
      ? `near shore now, building to ${heightRange([beachWaves.peak_ft, beachWaves.peak_ft], units)} by ${peakLabel}`
      : 'near shore, about the same next 24 h'
    : ''
  const statCandidates: (StatTileData | false | null | undefined)[] = [
    waterTemp && {
      key: 'water',
      label: 'Water temp',
      value: temp(waterTemp.value, units, 1),
      note: waterTemp.is_fallback ? 'monthly avg' : 'live reading',
      rule: 'border-t-tier-high',
    },
    {
      key: 'wind',
      label: 'Wind',
      value: windStory
        ? `${windDir ? `${compassLabel(windDir)} ` : ''}${speedRange(windStory.now, units)}`
        : conditions?.wind_range_kt
          ? `${windDir ? `${compassLabel(windDir)} ` : ''}${speedRange(conditions.wind_range_kt, units)}`
          : '—',
      note: [
        windStory ? windStory.note : conditions?.wind_range_kt ? 'rest of today' : 'no wind forecast right now',
        localWind &&
          `${localWind.area}: ${localWind.direction ? `${compassLabel(localWind.direction)} ` : ''}${speedRange(localWind.wind_kt, units)}`,
      ]
        .filter(Boolean)
        .join(' · '),
      windFrom: conditions?.wind_range_kt ? windDir : null,
      rule: 'border-t-border',
    },
    {
      key: 'waves',
      label: 'Waves',
      value: beachWaves
        ? heightRange([beachWaves.now_ft, beachWaves.now_ft], units)
        : seasStory
          ? heightRange(seasStory.now, units)
          : conditions?.wave_range_ft
            ? heightRange(conditions.wave_range_ft, units)
            : '—',
      note: beachWaves
        ? `${shoreNote}${seasStory ? ` · seas ${heightRange(seasStory.now, units)} ${periods[0].name.toLowerCase()}` : ''}`
        : seasStory
          ? `seas ${seasStory.note}`
          : conditions?.wave_range_ft
            ? 'rest of today'
            : 'no wave forecast right now',
      rule: 'border-t-border',
    },
    {
      key: 'confidence',
      label: 'Confidence',
      value: capitalize(forecast.confidence.level),
      note: `Updated ${generatedAtLabel}`,
      rule:
        forecast.state === 'fresh'
          ? 'border-t-go-border'
          : forecast.state === 'unavailable'
            ? 'border-t-nogo-border'
            : 'border-t-marginal-border',
    },
    airNow && {
      key: 'air',
      label: 'Air temp',
      value: temp(airNow.value_f, units),
      note: [airNow.station ? `measured at ${airNow.station}` : 'forecast for this hour', periodTemp].filter(Boolean).join(' · '),
      rule: 'border-t-border',
    },
    weatherNow?.precip_pct != null && {
      key: 'rain',
      label: 'Rain',
      value: `${weatherNow.precip_pct}%`,
      note: `chance, ${weatherNow.name.toLowerCase()}`,
      rule: 'border-t-border',
    },
    upcomingTides.length > 0 && {
      key: 'tide',
      label: `Next ${upcomingTides[0].kind} tide`,
      value: clock(upcomingTides[0].time),
      note: `${height(upcomingTides[0].height_ft, units)}${
        upcomingTides[1] ? ` · then ${upcomingTides[1].kind} ${clock(upcomingTides[1].time)}` : ''
      }`,
      rule: 'border-t-tier-high',
    },
    barometer && {
      key: 'pressure',
      label: 'Barometer',
      value: `${barometer.latest_mb.toFixed(0)} mb`,
      note: barometer.trend,
      rule: 'border-t-border',
    },
    sunTimes && {
      key: 'sun',
      ...(sunTimes.polar
        ? sunTimes.polar === 'night'
          ? { label: 'Sun', value: 'Polar night', note: 'no sunrise today' }
          : { label: 'Sun', value: 'Midnight sun', note: 'no sunset today' }
        : now < new Date(sunTimes.sunrise).getTime()
        ? { label: 'Sunrise', value: clock(sunTimes.sunrise), note: `sunset ${clock(sunTimes.sunset)}` }
        : { label: 'Sunset', value: clock(sunTimes.sunset), note: `sunrise was ${clock(sunTimes.sunrise)}` }),
      rule: 'border-t-border',
    },
  ]
  const weatherPanel = weatherNow ? (
    <ShowIf option="show_weather">
    <div className="mt-1 flex w-fit items-center gap-3 rounded-lg border border-border bg-surface-raised/60 py-2 pl-2 pr-4 text-text">
      <WeatherIcon sky={weatherNow.sky} night={weatherNow.is_daytime === false} className="h-16 w-16 shrink-0 sm:h-20 sm:w-20" />
      {airNow && (
        <span className="flex flex-col leading-none">
          <span className="text-2xl font-bold tabular-nums sm:text-3xl">{temp(airNow.value_f, units)}</span>
          <span className="mt-1 text-xs text-text-muted">right now</span>
        </span>
      )}
      {/* Forecast on its own line, details under it: a wrapped
          flex row left a "·" dangling at the start of a line. */}
      <p className="flex min-w-0 flex-col border-l border-border pl-3">
        <span className="font-semibold">{weatherNow.short_forecast}</span>
        <span className="text-xs text-text-muted tabular-nums">
          {[
            periodTemp,
            weatherNow.precip_pct !== null ? `${weatherNow.precip_pct}% chance of rain` : null,
            weatherNow.name.toLowerCase(),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </p>
    </div>
    </ShowIf>
  ) : null
  const headlineStats = statCandidates.filter((stat): stat is StatTileData => Boolean(stat))
  const STAT_NAMES: Record<string, string> = {
    water: 'Water temp', wind: 'Wind', waves: 'Waves', confidence: 'Confidence', air: 'Air temp',
    rain: 'Rain chance', tide: 'Next tide', pressure: 'Barometer', sun: 'Sunrise / sunset',
  }

  return (
    <ForecastLayoutProvider
      initial={profile?.forecast_layout ?? null}
      canCustomize={profile !== null}
      statOptions={headlineStats.map((stat) => ({ key: stat.key, label: STAT_NAMES[stat.key] ?? stat.label }))}
    >
    <div className="rise-in flex min-w-0 flex-col gap-4 sm:gap-5 in-data-[density=compact]:gap-2.5 sm:in-data-[density=compact]:gap-3">
      <WeatherAlerts
        alerts={(forecast.conditions as SkyConditions | null)?.alerts ?? []}
        timezone={forecast.location.timezone}
      />
      {reports && <Suspense fallback={null}>{reports}</Suspense>}
      <Card
        className="overflow-hidden p-0!"
        // A soft glow in the verdict's color from the top right corner,
        // behind the score ring: the day's mood at a glance.
        style={{
          backgroundImage: `radial-gradient(ellipse 55% 90% at 100% 0%, color-mix(in srgb, ${VERDICT_GLOW[verdict]} 16%, transparent), transparent 70%)`,
        }}
      >
        {/* A grid, not stacked rows: on wide screens the summary sits
            beside the ring and the sky instead of under an empty gap. */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2 px-5 pb-5 pt-5 sm:px-6 sm:pt-6 lg:gap-x-10">
            <div className="flex min-w-0 flex-col gap-2">
              <h2 className="text-xs font-semibold text-text-muted">
                Today&apos;s call ·{' '}
                {new Intl.DateTimeFormat('en-US', {
                  weekday: 'long',
                  month: 'short',
                  day: 'numeric',
                  timeZone: forecast.location.timezone,
                }).format(new Date())}
              </h2>
              <p
                className={cx(
                  'text-[1.75rem] font-extrabold uppercase leading-none tracking-tight min-[400px]:text-4xl sm:text-5xl',
                  VERDICT_TEXT[verdict],
                )}
              >
                {verdict}
                {score && score.score !== null && (
                  <span className="sr-only">, score {score.score} out of 100</span>
                )}
              </p>
              <p className="font-serif text-xl italic leading-tight text-text sm:text-2xl">{VERDICT_LINE[verdict]}</p>
              {score?.style && (
                <p className="text-xs font-semibold text-text-muted">
                  Rated for {score.style} fishing ·{' '}
                  <a href="/preferences#mainly" className="font-semibold">
                    change
                  </a>
                </p>
              )}
              {forecast.conditions?.style_hint && (
                <p className="w-fit rounded-md border border-go-border bg-go-bg px-2.5 py-1 text-xs font-semibold text-go-text">
                  {forecast.conditions.style_hint.verdict} for {forecast.conditions.style_hint.style} fishing today
                  {forecast.conditions.style_hint.score !== null && ` (${forecast.conditions.style_hint.score}/100)`}
                </p>
              )}
              {forecast.conditions?.comfort?.over_limit && (
                <p className="w-fit rounded-md border border-marginal-border bg-marginal-bg px-2.5 py-1 text-xs font-semibold text-marginal-text">
                  Over your comfort limits
                  {score?.personalized_from && score.personalized_from !== verdict && ` · ${score.personalized_from} before your limits`}
                </p>
              )}
            </div>
            {/* Wide screens: the ring with the sky under it, filling the
                hero's right side. */}
            <div className="flex shrink-0 flex-col items-end gap-4 lg:row-span-2">
              {score && score.score !== null && (
                <ScoreRing score={score.score} colorClass={VERDICT_TEXT[verdict]} />
              )}
              {weatherPanel && <div className="max-lg:hidden">{weatherPanel}</div>}
            </div>
          <div className="col-span-2 flex min-w-0 flex-col gap-2 lg:col-span-1">
          {score?.summary && (
            <ShowIf option="show_summary">
              <p className="max-w-3xl text-sm leading-relaxed text-text-muted sm:text-base">{score.summary}</p>
            </ShowIf>
          )}
          {score?.factors && score.factors.length > 0 && (
            <details className="group w-fit max-w-3xl">
              <summary className="flex w-fit cursor-pointer items-center gap-1.5 text-sm font-semibold text-primary">
                Why this score
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="transition-transform group-open:rotate-180">
                  <path d="M6 9 L12 15 L18 9" />
                </svg>
              </summary>
              <ScoreSteps factors={score.factors} final={score.score} units={units} />
              <p className="mt-2 text-xs text-text-muted">
                Every day starts at 50; each line moved it up or down, drawn as a step along the 0–100 bar. Tap a line to see the score without it.
              </p>
            </details>
          )}
          {weatherPanel && <div className="lg:hidden">{weatherPanel}</div>}
          </div>
        </div>

        <HeadlineStats stats={headlineStats} />
      </Card>

      <ForecastTabs
        tabs={[
          { key: 'today', label: 'Today', hint: 'When to go' },
          { key: 'conditions', label: 'Conditions', hint: 'Water, wind, tides, cams' },
          { key: 'fish', label: 'Biting', hint: 'What’s biting, and how to rig for it' },
          { key: 'rules', label: 'Rules', hint: 'Size, bag, seasons' },
          { key: 'week', label: 'Week', hint: 'Days ahead, nearby spots' },
        ]}
        sections={[
          {
            id: 'when',
            label: 'When to fish',
            tab: 'today',
            content: (
              <>
                {(bestWindow || forecast.hourly_outlook) && (
                  <Card className="flex flex-col gap-4">
                    <SectionHeader title="When to fish" aside={
                        forecast.hourly_outlook
                          ? forecast.hourly_outlook.style
                            ? `How active the fish should be, hour by hour, scored for ${forecast.hourly_outlook.style}`
                            : 'How active the fish should be, hour by hour'
                          : undefined
                      } />
                    {(bestWindow || forecast.hourly_outlook?.your_window) && (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {bestWindow && (
                          <BestWindowCallout window={bestWindow} timezone={forecast.location.timezone} />
                        )}
                        {forecast.hourly_outlook?.your_window && (
                          <YourWindowCallout
                            window={forecast.hourly_outlook.your_window}
                            timezone={forecast.location.timezone}
                          />
                        )}
                      </div>
                    )}
                    {forecast.hourly_outlook && (
                      <>
                        <HourlyChart
                          outlook={forecast.hourly_outlook}
                          best={bestWindow?.hours.map((hour) => hour.hour)}
                          units={requestUnits()}
                          fogLimitNm={profile?.min_visibility_nm ?? 1}
                        />
                        <details className="collapsible group border-t border-border pt-3">
                          <summary className="flex w-fit cursor-pointer items-center gap-1.5 text-sm font-semibold text-primary">
                            Hour by hour
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="chevron">
                              <path d="M6 9 L12 15 L18 9" />
                            </svg>
                          </summary>
                          <div className="pt-3">
                            <HourlyOutlookTable outlook={forecast.hourly_outlook} timezone={forecast.location.timezone} />
                          </div>
                        </details>
                      </>
                    )}
                  </Card>
                )}
              </>
            ),
          },
          {
            id: 'wind',
            label: 'Wind & waves',
            tab: 'conditions',
            content: (
              <div className="flex flex-col gap-4 in-data-[density=compact]:gap-3">
                <WindAndWaves forecast={forecast} />
                <YourLimits forecast={forecast} profile={profile} />
              </div>
            ),
          },
          {
            id: 'surf',
            label: 'Surf zone',
            tab: 'conditions',
            content: (
              <>
                <SurfZone forecast={forecast} />
              </>
            ),
          },
          {
            id: 'tides',
            label: 'Tides',
            tab: 'conditions',
            content: (
              <>
                {forecast.tides && (
                  <Card className="tint-water flex flex-col gap-4">
                    <SectionHeader title="Tides" aside="Next 24 hours" />
                    <TideNow forecast={forecast} profile={profile} />
                    <TidalCurrents forecast={forecast} />
                    <TideChart tides={forecast.tides} timezone={forecast.location.timezone} />
                    <details className="collapsible group">
                      <summary className="flex w-fit cursor-pointer items-center gap-1.5 text-sm font-semibold text-primary">
                        Every high and low
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="chevron">
                          <path d="M6 9 L12 15 L18 9" />
                        </svg>
                      </summary>
                      <div className="pt-3">
                        <TideTable tides={forecast.tides} timezone={forecast.location.timezone} />
                      </div>
                    </details>
                  </Card>
                )}
              </>
            ),
          },
          {
            id: 'pressure',
            label: 'Pressure & water temperature',
            tab: 'conditions',
            content: (
              <>
                <PressureAndWater
                  forecast={forecast}
                  month={Number(
                    new Intl.DateTimeFormat('en-US', { timeZone: forecast.location.timezone, month: 'numeric' }).format(
                      new Date(forecast.generated_at),
                    ),
                  )}
                />
              </>
            ),
          },
          {
            id: 'sky',
            label: 'Sun & moon',
            tab: 'conditions',
            content: (
              <>
                <SunAndMoon forecast={forecast} now={currentTime()} />
              </>
            ),
          },
          {
            id: 'biting',
            label: "What's biting",
            tab: 'fish',
            content: (
              <>
                {forecast.recommendations && <WhatsBiting
                    guidance={forecast.recommendations}
                    linkFish={profile !== null}
                    profile={profile}
                    dayVerdict={forecast.conditions?.score?.verdict ?? null}
                  />}
              </>
            ),
          },
          {
            id: 'rigs',
            label: 'Rigs & tips',
            tab: 'fish',
            content: (
              <>
                {((forecast.recommendations && forecast.recommendations.species.length > 0) ||
                  watersFor(profile).length > 0) && (
                  <Card className="flex min-w-0 flex-col overflow-hidden p-0!">
                    <CollapsibleSection
                      open
                      title="Rigs & tips"
                      aside={
                        watersFor(profile).length > 0 ? (
                          <span className="text-xs text-text-muted">
                            Where to fish, then the rigs for today
                          </span>
                        ) : undefined
                      }
                    >
                      <WhereToFish forecast={forecast} profile={profile} />
                      {forecast.recommendations && forecast.recommendations.species.length > 0 && (
                        <>
                          {watersFor(profile).length > 0 && (
                            <h3 className="section-label mt-2 flex items-center gap-2"><SectionIcon title="Rigs for today" />Rigs for today</h3>
                          )}
                          <RigsAndTips
                            guidance={forecast.recommendations}
                            profile={profile}
                            conditions={conditions}
                            shoreWaves={shoreWaves}
                            spot={{
                              ...forecast.location,
                              at: forecast.generated_at,
                              tides: forecast.tides?.predictions,
                              // No real sunrise or sunset to time bait by.
                              sun: (forecast.conditions as SkyConditions | null)?.sun_times?.polar
                                ? null
                                : (forecast.conditions as SkyConditions | null)?.sun_times,
                            }}
                          />
                        </>
                      )}
                    </CollapsibleSection>
                  </Card>
                )}
              </>
            ),
          },
          {
            id: 'pack',
            label: 'Pack for today',
            tab: 'fish',
            content: (
              <>
                {forecast.recommendations?.pack && (
                  <Card className="flex min-w-0 flex-col overflow-hidden p-0!">
                    <CollapsibleSection
                      title="Pack for today"
                      aside={
                        <span className="text-sm text-text-muted">
                          {forecast.recommendations.pack.headline}
                        </span>
                      }
                    >
                      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
                        {forecast.recommendations.pack.rows
                          // "Sinker for today's water" (Rigs & tips) sizes the lead
                          // for today's surf; the species' usual weight here
                          // would contradict it.
                          .filter(
                            (row) =>
                              row.kind !== 'weight' ||
                              sinkerAdvice(watersFor(profile).slice(0, 3), shoreWaves.range, conditions?.wind_range_kt).length === 0,
                          )
                          .map((row) => (
                          <div key={row.kind} className="contents">
                            <dt className="section-label pt-0.5">{row.label}</dt>
                            <dd className="text-text">{row.value}</dd>
                          </div>
                        ))}
                      </dl>
                    </CollapsibleSection>
                  </Card>
                )}
              </>
            ),
          },
          {
            id: 'limits',
            label: 'Size & bag limits',
            tab: 'rules',
            content: (
              <>
                {forecast.recommendations?.species.some((pick) => pick.regulation) && (
                  <Card className="flex min-w-0 flex-col overflow-hidden p-0!">
                    <CollapsibleSection open title="Size & bag limits">
                      <SizeAndBagLimits guidance={forecast.recommendations} profile={profile} />
                    </CollapsibleSection>
                  </Card>
                )}
                {fisheryNoticesOf(forecast).length > 0 && (
                  // Folded: most notices are for offshore federal fisheries
                  // (tuna quotas, reef fish), not the shore angler.
                  <Card className="flex min-w-0 flex-col overflow-hidden p-0!">
                    <CollapsibleSection
                      title="Federal rule changes"
                      aside={
                        <span className="text-xs text-text-muted">
                          {fisheryNoticesOf(forecast).length} from NOAA Fisheries · last 60 days
                        </span>
                      }
                    >
                      <FisheryNotices forecast={forecast} heading={false} />
                    </CollapsibleSection>
                  </Card>
                )}
              </>
            ),
          },
          {
            id: 'calendar',
            label: 'Species calendar',
            tab: 'fish',
            content: (
              <>
                {forecast.recommendations?.calendar && forecast.recommendations.calendar.length > 0 && (
                  <Card className="flex min-w-0 flex-col overflow-hidden p-0!">
                    <CollapsibleSection title="Species calendar">
                      <SpeciesCalendar
                        rows={forecast.recommendations.calendar}
                        currentMonth={forecast.recommendations.basis.month}
                        linkFish={profile !== null}
                      />
                    </CollapsibleSection>
                  </Card>
                )}
              </>
            ),
          },
          {
            id: 'runs',
            label: 'Runs & migrations',
            tab: 'fish',
            content: (
              <>
                {(forecast.conditions as { fish_counts?: unknown } | null)?.fish_counts ? (
                  <Card className="flex min-w-0 flex-col overflow-hidden px-5 py-4 sm:px-6">
                    <FishCounts forecast={forecast} linkFish={profile !== null} />
                  </Card>
                ) : null}
                {forecast.recommendations && runsFor(forecast.recommendations.basis.region, forecast.recommendations.basis.month).length > 0 && (
                  <Card className="flex min-w-0 flex-col overflow-hidden p-0!">
                    <CollapsibleSection
                      title="Runs & migrations"
                      aside={<span className="text-xs text-text-muted">Seasonal runs here, now and next</span>}
                    >
                      <RunsAndMigrations guidance={forecast.recommendations} linkFish={profile !== null} />
                    </CollapsibleSection>
                  </Card>
                )}
              </>
            ),
          },
          {
            id: 'seen',
            label: 'Fish seen nearby',
            tab: 'fish',
            content: (
              <>
                {seen}
              </>
            ),
          },
          {
            id: 'days',
            label: 'Next few days',
            tab: 'week',
            content: (
              <>
                <NextDays forecast={forecast} profile={profile} />
              </>
            ),
          },
          {
            id: 'nearby',
            label: 'Nearby spots',
            tab: 'week',
            content: (
              <>
                {nearby}
              </>
            ),
          },
          {
            id: 'cams',
            label: 'Live cams',
            tab: 'conditions',
            content: (
              <>
                {cams.length > 0 && (
                  <Card className="flex min-w-0 flex-col overflow-hidden p-0!">
                    <CollapsibleSection
                      title="Live cams"
                      aside={<span className="text-xs text-text-muted">{cams.length} nearby</span>}
                    >
                      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {cams.map((cam) => (
                          <li
                            key={cam.id}
                            className="flex flex-col gap-1 rounded-md border border-border bg-surface-raised px-4 py-3"
                          >
                            <span className="section-label text-primary!">{capitalize(cam.cam_type)} cam</span>
                            <span className="font-bold text-text">{cam.name}</span>
                            <span className="text-xs text-text-muted">{distance(cam.distance_miles, units)} away</span>
                            <a
                              href={cam.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-1 text-sm font-semibold text-primary underline-offset-2 hover:underline"
                            >
                              Open live cam<span className="sr-only"> (opens the cam&apos;s own site in a new tab)</span>
                            </a>
                          </li>
                        ))}
                      </ul>
                    </CollapsibleSection>
                  </Card>
                )}
              </>
            ),
          },
        ]}
      />

      {(forecast.sources.length > 0 || forecast.warnings.length > 0) && (
        <Card className="flex min-w-0 flex-col overflow-hidden p-0!">
        {forecast.sources.length > 0 && (
          <CollapsibleSection
            title="Data sources"
            aside={
              <Badge variant={FORECAST_STATE_TO_BADGE[forecast.state]}>
                {capitalize(forecast.state)}
                {sourcesDown > 0 && ` · ${sourcesDown} down`}
              </Badge>
            }
          >
            <SourceStatusList sources={forecast.sources} />
          </CollapsibleSection>
        )}
        {forecast.warnings.length > 0 && (
          <CollapsibleSection
            title="Warnings"
            aside={<Badge variant="marginal">{forecast.warnings.length}</Badge>}
          >
            <ul className="flex flex-col gap-1 text-sm text-text-muted">
              {forecast.warnings.map((warning) => (
                <li key={warning.code} className="break-words">
                  {warning.message}
                </li>
              ))}
            </ul>
          </CollapsibleSection>
        )}
        </Card>
      )}
    </div>
    </ForecastLayoutProvider>
  )
}

/** The "couldn't load" state, shared the same way. */
/**
 * Sprint 47 ("Degraded-mode UX"): this used to dump `err.message`
 * (a raw fetch/`InternalApiError` message -- e.g. `fetch failed` for a
 * plain network error, or apps/api's own Starlette default 500 body
 * text) straight into the page, plus an unconditional dev-only
 * troubleshooting paragraph naming internal service/env-var details
 * ("Is apps/api running (`uvicorn app.main:app`)...") -- fine advice
 * for a developer running `next dev`, actively confusing (and a real
 * internal-implementation disclosure) for an actual visitor hitting a
 * genuine production outage. Production now gets one honest, generic
 * message and a real retry action; the raw message and dev
 * troubleshooting text are gated on `NODE_ENV` -- a Server Component
 * reading its own process's env, not something a visitor can spoof.
 */
/** The error for a point apps/api won't forecast because it isn't on the
 * coast (its 422): not a temporary outage, so no "try again". */
export const NOT_COASTAL = 'not-coastal'

export function ForecastErrorCard({
  message,
  reason,
  retryHref,
}: {
  message: string
  /** Plain-language cause, safe for any visitor (lib/diagnose-api.ts). */
  reason?: string | null
  /** Omit to hide the retry button (no sensible URL to retry from). */
  retryHref?: string
}) {
  const isDev = process.env.NODE_ENV !== 'production'

  if (message === NOT_COASTAL) {
    return (
      <Card>
        <h2 className="font-semibold text-text">That point isn&apos;t on the coast</h2>
        <p className="mt-1 text-sm text-text-muted">
          Saltline forecasts beaches, piers and inlets, and this point is too far from the shore
          and from any tide station or buoy. Pick a spot on the shoreline instead.
        </p>
        <div className="mt-4">
          <Button variant="primary" href="/locations">
            Find a spot
          </Button>
        </div>
      </Card>
    )
  }

  return (
    <Card>
      <h2 className="font-semibold text-text">Couldn&apos;t load the forecast</h2>
      <p className="mt-1 text-sm text-text-muted">
        Live tide, wind and wave data couldn&apos;t be reached just now. This is usually
        temporary, so try again in a moment.
      </p>
      {reason && <p className="mt-3 break-words text-sm text-text">{reason}</p>}
      {isDev && (
        <>
          <p className="mt-3 break-words text-sm text-danger-text">{message}</p>
          <p className="mt-3 break-words text-sm text-text-muted">
            Dev only: is apps/api running (<code>uvicorn app.main:app</code>) with a matching{' '}
            <code>INTERNAL_SIGNING_KEY_ID</code>/<code>INTERNAL_SIGNING_KEY_SECRET</code>? See
            apps/web/README.md.
          </p>
        </>
      )}
      {retryHref && (
        <div className="mt-4">
          <Button variant="primary" href={retryHref}>
            Try again
          </Button>
        </div>
      )}
    </Card>
  )
}
