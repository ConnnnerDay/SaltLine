/** Shared types and labels for the Fish guide (app/fish), from apps/api's
 * `/v1/species` (the same catalogue "What's biting" ranks). */

import type { SeasonStatus } from './regulations'

export type FishSummary = {
  id: string
  name: string
  regions: string[]
  access: 'shore' | 'boat' | 'tidal' | 'incidental' | 'protected'
  temp_min: number
  temp_max: number
  temp_ideal_low: number
  temp_ideal_high: number
  peak_months: number[]
  good_months: number[]
  /** Peak/good months for regions, or local fishing areas (ZONE_LABEL),
   * where the timing differs from the above (apps/api's
   * regional_seasons.json). `absent`: an area the fish isn't found in. */
  season_by_region?: Record<string, AreaSeason>
  targets: string[]
  /** When and at what water temperature it spawns (not every fish has it). */
  spawn?: { months: number[]; temp_low: number; temp_high: number; note: string } | null
}

export type AreaSeason = { peak_months?: number[]; good_months?: number[]; absent?: boolean }

export type FishRegulation = {
  state: string
  min_size: string | null
  bag_limit: string | null
  season: string | null
  notes: string | null
  source_url: string | null
  as_of: string
  possibly_outdated: boolean
  season_status?: SeasonStatus | null
  season_note?: string | null
  boat_season_status?: string | null
  verified?: boolean
  checked?: string | null
  gear?: string[]
  area?: string | null
  variants?: { label: string; min_size: string | null; bag_limit: string | null; season: string | null }[]
  measure?: string | null
  measure_how?: string | null
  residency?: string | null
  permits?: import('@/app/components/regulation-extras').PermitCheck[]
}

export type FishDetail = FishSummary & {
  bait: string
  rig: string
  hook_size: string
  sinker: string
  lures: string
  explanation_cold: string
  explanation_warm: string
  conditions: string[]
  /** How often anglers keep it to eat (apps/api `table_fare`). */
  table_fare?: TableFare | null
  /** A risk worth checking before eating it, worded for where it applies. */
  eating_note?: string | null
  /** The rod and line it's usually fished with (apps/api `tackle`). */
  tackle?: 'light' | 'medium' | 'heavy' | null
  regulations: FishRegulation[]
}

export type TableFare = 'good' | 'fair' | 'rarely' | 'no' | 'bait'

/** Plain words for `table_fare`. How many can be kept, and when, is the
 * regulation's to say: these are only about eating. */
export const TABLE_FARE: Record<TableFare, string> = {
  good: 'Commonly kept to eat',
  fair: 'Some anglers keep it to eat',
  rarely: 'Rarely kept to eat',
  no: 'Not eaten',
  bait: 'Mostly used as bait',
}

/** apps/api's `conditions_region` keys, in coast order. */
export const REGIONS: { key: string; label: string }[] = [
  { key: 'atlantic_north', label: 'Northeast' },
  { key: 'atlantic_mid', label: 'Mid-Atlantic' },
  { key: 'atlantic_south', label: 'Southeast' },
  { key: 'gulf', label: 'Gulf' },
  { key: 'pacific', label: 'Pacific (central CA–WA)' },
  { key: 'pacific_south', label: 'Southern California' },
  { key: 'hawaii_conditions', label: 'Hawaii' },
  { key: 'alaska', label: 'Alaska' },
]

export const REGION_LABEL: Record<string, string> = Object.fromEntries(
  REGIONS.map((region) => [region.key, region.label]),
)

/** apps/api's local fishing areas (app/data/season_zones.json, a spot's
 * `season_zone`): finer than the regions, so Cape Cod and Atlantic City get
 * their own seasons. apps/api's tests check the two lists match. */
export const ZONE_LABEL: Record<string, string> = {
  gulf_of_maine: 'Gulf of Maine',
  southern_new_england: 'Cape Cod to Montauk',
  new_jersey: 'New York Bight and Jersey Shore',
  delmarva: 'Delaware and Maryland beaches',
  virginia_capes: 'Virginia Beach and the Bay mouth',
  outer_banks: 'Outer Banks',
  southern_nc: 'Southern North Carolina',
  south_carolina: 'South Carolina',
  georgia_coast: 'Hilton Head and Georgia',
  northeast_florida: 'Northeast Florida',
  space_treasure_coast: 'Space and Treasure Coasts',
  southeast_florida: 'Palm Beach to Miami',
  florida_keys: 'Florida Keys',
  southwest_florida: 'Southwest Florida',
  tampa_bay: 'Tampa Bay',
  big_bend: 'Big Bend and Forgotten Coast',
  panhandle_alabama: 'Panhandle and Alabama',
  louisiana_mississippi: 'Mississippi Sound and Louisiana',
  upper_texas: 'Upper Texas coast',
  south_texas: 'Coastal Bend and South Texas',
  san_diego: 'San Diego',
  southern_california: 'Orange County to Santa Barbara',
  central_coast: 'Central Coast',
  bay_area: 'San Francisco Bay Area',
  north_coast: 'Redwood Coast',
  oregon: 'Oregon coast',
  washington_coast: 'Washington coast',
  puget_sound: 'Puget Sound',
  southcentral_alaska: 'Southcentral Alaska',
  southeast_alaska: 'Southeast Alaska',
  hawaii: 'Hawaii',
}

export const ACCESS_LABEL: Record<FishSummary['access'], string> = {
  shore: 'Shore & pier',
  boat: 'Boat',
  tidal: 'Freshwater & brackish',
  incidental: 'Bait / non-target',
  protected: 'Protected — release',
}

export const TARGET_LABEL: Record<string, string> = {
  bottom: 'Bottom fish',
  inshore_slam: 'Inshore slam',
  pelagic: 'Fast mover',
  structure: 'Structure fish',
  gamefish: 'Big gamefish',
  flatfish: 'Flatfish',
  salmon: 'Salmon & steelhead',
  rockfish: 'Rockfish & lingcod',
}

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

/** A fish's peak/good months, for one region when it has its own. */
type Seasons = Pick<FishSummary, 'peak_months' | 'good_months' | 'season_by_region'>

/** Which of a local area's or a region's own months apply (the area's
 * first, as apps/api's `for_region`), or null for the catalogue's. */
export function seasonKey(fish: Seasons, region?: string | null, zone?: string | null): string | null {
  for (const key of [zone, region]) {
    const entry = key ? fish.season_by_region?.[key] : undefined
    if (entry && !entry.absent) return key ?? null
  }
  return null
}

/** A fish's peak/good months: the local area's, else the region's, else
 * the catalogue's. */
export function monthsFor(
  fish: Seasons,
  region?: string | null,
  zone?: string | null,
): { peak_months: number[]; good_months: number[] } {
  const key = seasonKey(fish, region, zone)
  const entry = key ? fish.season_by_region?.[key] : undefined
  return entry ? { peak_months: entry.peak_months ?? [], good_months: entry.good_months ?? [] } : fish
}

export function seasonOf(fish: Seasons, month: number, region?: string | null, zone?: string | null): 'peak' | 'good' | 'off' {
  const { peak_months, good_months } = monthsFor(fish, region, zone)
  return peak_months.includes(month) ? 'peak' : good_months.includes(month) ? 'good' : 'off'
}

/** Whether a local area says the fish isn't found there. */
export function absentIn(fish: Seasons, zone?: string | null): boolean {
  return Boolean(zone && fish.season_by_region?.[zone]?.absent)
}

export function spawningIn(fish: { spawn?: { months: number[] } | null }, month: number): boolean {
  return Boolean(fish.spawn?.months.includes(month))
}

/** Months as ranges: "Aug–Nov", across the new year "Dec–Feb", and split
 * seasons as "Mar–May, Sep–Nov". */
export function monthSpan(months: number[]): string {
  const sorted = [...new Set(months)].sort((a, b) => a - b)
  if (sorted.length === 0) return ''
  if (sorted.length === 12) return 'All year'
  const short = (m: number) => MONTH_NAMES[m - 1].slice(0, 3)
  // Runs of consecutive months; a run ending in December joins one
  // starting in January.
  const runs: number[][] = []
  for (const m of sorted) {
    const last = runs[runs.length - 1]
    if (last && m === last[last.length - 1] + 1) last.push(m)
    else runs.push([m])
  }
  if (runs.length > 1 && runs[0][0] === 1 && runs[runs.length - 1].at(-1) === 12) {
    runs[0] = [...runs.pop()!, ...runs[0]]
  }
  return runs
    .map((run) => (run.length === 1 ? short(run[0]) : `${short(run[0])}–${short(run[run.length - 1])}`))
    .join(', ')
}

/** What the Fish guide's list needs per fish: everything else (spawning
 * notes, targets, survivable temperatures) is on each fish's own page.
 * The full summaries for ~580 fish made the guide's page ~250 KB. */
export type GuideFish = Pick<
  FishSummary,
  'id' | 'name' | 'regions' | 'access' | 'temp_ideal_low' | 'temp_ideal_high' | 'peak_months' | 'good_months' | 'season_by_region'
> & { spawn: { months: number[] } | null; photo: string | null }

export function toGuideFish(fish: FishSummary, photo: string | null, zone?: string | null): GuideFish {
  // The regions' seasons (the guide switches between them) and the home
  // area's; the other ~30 areas' would only weigh down the page.
  const seasons = Object.fromEntries(
    Object.entries(fish.season_by_region ?? {}).filter(([key]) => key in REGION_LABEL || key === zone),
  )
  return {
    id: fish.id,
    name: fish.name,
    regions: fish.regions,
    access: fish.access,
    temp_ideal_low: fish.temp_ideal_low,
    temp_ideal_high: fish.temp_ideal_high,
    peak_months: fish.peak_months,
    good_months: fish.good_months,
    ...(Object.keys(seasons).length ? { season_by_region: seasons } : {}),
    spawn: fish.spawn ? { months: fish.spawn.months } : null,
    photo,
  }
}
