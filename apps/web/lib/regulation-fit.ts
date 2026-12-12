/**
 * Matching a state's gear rules and size rules to how the signed-in angler
 * fishes (their profile's fishing types and bait/lure answers), so the
 * rules that apply to them come first and the ones that don't (a boat's
 * descending device for a pier angler, a bait-only circle-hook rule for
 * someone who only throws lures) say why. Nothing is hidden: a rule we
 * can't place stays with the ones that apply.
 */
import type { Preferences } from '@/app/api/preferences/route'

export type Access = 'shore' | 'boat'

const SHORE_TYPES = new Set(['surf', 'pier', 'jetty', 'bridge', 'dock', 'wade'])
const BOAT_TYPES = new Set(['kayak', 'inshore', 'offshore'])

/** Where the angler fishes from: shore, boat, or both (`null` when the
 * profile doesn't say). */
export function accessesFor(profile: Preferences | null | undefined): Access[] {
  const types = profile?.fishing_types ?? []
  const out: Access[] = []
  if (types.some((type) => SHORE_TYPES.has(type))) out.push('shore')
  if (types.some((type) => BOAT_TYPES.has(type))) out.push('boat')
  return out
}

export type GearFit = { applies: true } | { applies: false; reason: string }

const BOAT_ONLY =
  /\b(?:any (?:boat|vessel)|on (?:a |any )?boats?|from a (?:boat|vessel)|aboard|on board|onboard|boats? fishing|vessels? (?:fishing|must|with)|per vessel|for-hire|charter captain|captain and crew|landing net|federal waters|beyond 3 (?:nautical )?miles|more than 3 miles from shore|3-200 nautical miles|at sea)\b/i
const SHORE_ONLY = /\b(?:from shore|from the beach|shore[- ]based|shore anglers?|from (?:a |the )?(?:pier|jetty|bridge)|on public piers?|beach)\b/i
const BAIT_ONLY = /\b(?:natural bait|with bait|bait \(live or chunk\)|live or (?:dead|chunk)|whole or cut natural|baited)\b/i
const SPEAR_ONLY = /\b(?:spear(?:ing|fish(?:ing)?)?|gig(?:ging)?|bow ?fishing|bow and arrow)\b/i

/** Whether a gear rule applies to how *profile* fishes. */
export function gearFit(rule: string, profile: Preferences | null | undefined): GearFit {
  if (!profile) return { applies: true }
  const accesses = accessesFor(profile)
  const shore = accesses.includes('shore')
  const boat = accesses.includes('boat')
  // "No ... spearfishing" or "spearfishing follows the limits" only bite a
  // spearfisher; the app doesn't ask, and most anglers don't spear.
  if (SPEAR_ONLY.test(rule) && !/\b(?:hook|line|rod|angl)/i.test(rule)) {
    return { applies: false, reason: 'Spearfishing and gigging' }
  }
  if (accesses.length === 1 && shore && BOAT_ONLY.test(rule) && !SHORE_ONLY.test(rule)) {
    return { applies: false, reason: 'From a boat' }
  }
  // "From shore ... or within 1,000 yards of shore" binds boats near shore too.
  if (accesses.length === 1 && boat && SHORE_ONLY.test(rule) && !BOAT_ONLY.test(rule) && !/within [\d,]+ yards/i.test(rule)) {
    return { applies: false, reason: 'From shore' }
  }
  const bait = profile.uses_live_bait !== 'no' || profile.uses_cut_bait !== 'no'
  const lures = profile.uses_lures !== 'no'
  if (BAIT_ONLY.test(rule) && !bait && lures) {
    return { applies: false, reason: 'When fishing with bait' }
  }
  return { applies: true }
}

/** The gear rules split into the ones for this angler and the rest, each
 * of the rest with why it doesn't apply. */
export function splitGear(
  rules: string[],
  profile: Preferences | null | undefined,
): { yours: string[]; others: { rule: string; reason: string }[] } {
  const yours: string[] = []
  const others: { rule: string; reason: string }[] = []
  for (const rule of rules) {
    const fit = gearFit(rule, profile)
    if (fit.applies) yours.push(rule)
    else others.push({ rule, reason: fit.reason })
  }
  return { yours, others }
}
