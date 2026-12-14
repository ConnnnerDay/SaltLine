import { type NextRequest, NextResponse } from 'next/server'
import { internalApiFetch, InternalApiError } from '@/lib/internal-api-client'
import { requireSessionUserId } from '@/lib/require-session-user-id'

// Live per-request proxy -- a user's preferences are exactly the kind
// of per-request, per-session data force-dynamic exists for (matching
// app/forecast/[locationId]/page.tsx's own reasoning for the same
// config).
export const dynamic = 'force-dynamic'

export type Preferences = {
  units: 'imperial' | 'metric'
  fishing_style: string | null
  wind_threshold_kt: number | null
  surf_threshold_ft: number | null
  default_location_id: string | null
  fishing_types: string[] | null
  /** How they fish there: bottom, float, casting, jigging, trolling, drifting. */
  fishing_methods?: string[] | null
  uses_lures: 'yes' | 'sometimes' | 'no' | null
  uses_live_bait: 'yes' | 'sometimes' | 'no' | null
  uses_cut_bait: 'yes' | 'sometimes' | 'no' | null
  keep_fish?: 'keep' | 'sometimes' | 'release' | null
  tackle?: 'light' | 'medium' | 'heavy' | null
  sight_fishing?: boolean | null
  experience: 'beginner' | 'intermediate' | 'experienced' | null
  profile_completed: boolean
  target_groups: string[] | null
  fishing_times: string[] | null
  tide_preference: 'incoming' | 'outgoing' | 'high' | 'low' | 'moving' | null
  /** Comfort limits beyond wind and surf: the rain chance that rules a
   * day out (%), and the coldest daytime high they'll fish in (°F). */
  rain_limit_pct?: number | null
  min_air_temp_f?: number | null
  min_visibility_nm?: number | null
  /** How the forecast's tabbed sections are arranged (ForecastTabs). */
  forecast_layout?: ForecastLayout | null
  /** "My fish": species ids starred in the Fish guide. */
  favorite_species?: string[] | null
  /** Color theme (lib/themes.ts ids); null is the default. */
  theme?: string | null
}

export type ForecastLayout = {
  /** Tab key -> the section ids placed there, in order. */
  tabs: Record<string, string[]>
  hidden: string[]
  /** The tab the forecast opens on (default: the first). */
  start?: string | null
  /** Headline stat tiles, in order (default: water, wind, waves, confidence). */
  stats?: string[]
  /** Sections shown as a one-line bar that opens on tap. */
  folded?: string[]
  /** Tabs the user added (keys), and names they gave any tab. */
  extra_tabs?: string[]
  labels?: Record<string, string>
  /** Tighter spacing. */
  compact?: boolean
  /** Display options (null/absent = defaults: all picks, photos and both lines on). */
  biting_count?: number | null
  biting_photos?: boolean
  show_summary?: boolean
  show_weather?: boolean
}

/**
 * Sprint 36's BFF proxy for `/v1/me/preferences` -- same reason
 * app/api/locations/search/route.ts exists: the browser never calls
 * apps/api directly (ADR-004), so this Route Handler is the one place
 * a Client Component's fetch can land. Unlike that route, every method
 * here requires a real Better Auth session -- see
 * lib/require-session-user-id.ts.
 */
export async function GET(): Promise<NextResponse> {
  const userId = await requireSessionUserId()
  if (typeof userId !== 'string') return userId

  try {
    const preferences = await internalApiFetch<Preferences>('/v1/me/preferences', {
      userId,
    })
    return NextResponse.json(preferences)
  } catch (err) {
    const status = err instanceof InternalApiError ? err.status : 502
    return NextResponse.json({ error: 'could not load preferences' }, { status })
  }
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  const userId = await requireSessionUserId()
  if (typeof userId !== 'string') return userId

  const body = await request.json()

  try {
    const preferences = await internalApiFetch<Preferences>('/v1/me/preferences', {
      method: 'PATCH',
      body,
      userId,
    })
    return NextResponse.json(preferences)
  } catch (err) {
    const status = err instanceof InternalApiError ? err.status : 502
    return NextResponse.json({ error: 'could not update preferences' }, { status })
  }
}
