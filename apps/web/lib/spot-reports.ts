/** Angler reports at a spot (apps/api's `app.domain.spot_reports`). */

export type ReportKind = 'dredging' | 'closure' | 'event' | 'crowded' | 'debris' | 'water' | 'wildlife' | 'other'

export type SpotReport = {
  id: number
  kind: ReportKind
  label: string
  note: string | null
  created_at: string
  expires_at: string
  still_there: number
  cleared: number
  mine: boolean
  my_vote: boolean | null
}

/** The kinds in the order the form offers them (labels match apps/api). */
export const REPORT_KINDS: { kind: ReportKind; label: string }[] = [
  { kind: 'dredging', label: 'Dredging or beach renourishment' },
  { kind: 'closure', label: 'Pier, beach or ramp closed' },
  { kind: 'event', label: 'Tournament or event' },
  { kind: 'crowded', label: 'Crowded or heavy boat traffic' },
  { kind: 'debris', label: 'Weed, debris or sargassum' },
  { kind: 'water', label: 'Dirty or discolored water' },
  { kind: 'wildlife', label: 'Sharks, jellyfish or other hazard' },
  { kind: 'other', label: 'Something else' },
]

export const NOTE_MAX = 200

/** A friendly message for apps/api's refusals. */
export function reportError(status: number, detail?: string): string {
  if (status === 409) return detail?.includes('own') ? 'You can’t vote on your own report.' : 'You already reported that here.'
  if (status === 429) return 'That’s the limit of 5 reports a day. Try again tomorrow.'
  if (status === 403) return 'You have 20 active reports. Take one down first.'
  if (status === 422) return detail?.includes('link') ? 'Links aren’t allowed in reports.' : 'Check the report and try again.'
  if (status === 404) return 'That report is gone.'
  if (status === 401) return 'Sign in to report.'
  return 'Couldn’t send that. Try again.'
}
