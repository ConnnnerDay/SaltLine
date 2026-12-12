/**
 * Which rigs and knots fit how someone fishes, from every part of their
 * fishing profile:
 *
 * - Where (`fishing_types`, main one first): a kayak angler and a jetty
 *   angler don't tie the same rigs. Each place has its rigs, best first.
 * - How (`fishing_methods`): trolling, drifting, jigging, casting, bait
 *   on the bottom, under a float. A rig has to suit one of them.
 * - Bait (`uses_lures`, `uses_live_bait`): no lures drops the jig and
 *   the trolling rig; no live bait drops the float rig and the sabiki
 *   (it's for catching live bait) -- unless how they fish says otherwise.
 * - Experience: a beginner's knots start with the easy ones; the hard
 *   ones are marked either way.
 *
 * Pure functions over the profile, so server components and client
 * components share them. An empty profile picks nothing out: the guide
 * stays whole for someone who hasn't said.
 */
import type { Preferences } from '@/app/api/preferences/route'
import { RIG_KNOTS, type KnotId } from '@/lib/knots'
import { RIG_ORDER, type RigId } from '@/lib/rigs'

export type Place = 'surf' | 'pier' | 'bridge' | 'jetty' | 'dock' | 'wade' | 'kayak' | 'inshore' | 'offshore'
export type Method = 'bottom' | 'float' | 'casting' | 'fly' | 'jigging' | 'trolling' | 'drifting' | 'bait'

/** "Kayak", "Inshore boat": as the profile names them. */
export const PLACE_LABEL: Record<Place, string> = {
  surf: 'Surf',
  pier: 'Pier',
  bridge: 'Bridge',
  jetty: 'Jetty',
  dock: 'Dock or bank',
  wade: 'Wading',
  kayak: 'Kayak',
  inshore: 'Inshore boat',
  offshore: 'Offshore boat',
}

/** "From a kayak": introduces a tip for that place. */
export const PLACE_PHRASE: Record<Place, string> = {
  surf: 'In the surf',
  pier: 'From a pier',
  bridge: 'From a bridge',
  jetty: 'On a jetty',
  dock: 'From a dock or bank',
  wade: 'Wading',
  kayak: 'From a kayak',
  inshore: 'From an inshore boat',
  offshore: 'Offshore',
}

export const METHOD_LABEL: Record<Method, string> = {
  bottom: 'Bait on the bottom',
  float: 'Under a float',
  casting: 'Casting lures',
  fly: 'Fly fishing',
  jigging: 'Jigging',
  trolling: 'Trolling',
  drifting: 'Drifting',
  bait: 'Catching bait',
}

/** The rigs each place calls for, best first. */
export const PLACE_RIGS: Record<Place, RigId[]> = {
  surf: ['fish_finder', 'hi_lo', 'pompano', 'shark', 'fly'],
  pier: ['hi_lo', 'knocker', 'float', 'fish_finder', 'sabiki', 'jig'],
  bridge: ['knocker', 'hi_lo', 'jig', 'float', 'sabiki'],
  jetty: ['knocker', 'jig', 'fish_finder', 'float', 'sabiki', 'shark', 'fly'],
  dock: ['float', 'popping_cork', 'knocker', 'jig', 'fish_finder', 'sabiki', 'fly'],
  wade: ['popping_cork', 'jig', 'float', 'fly'],
  kayak: ['popping_cork', 'jig', 'drift', 'trolling', 'float', 'knocker', 'sabiki', 'fly'],
  inshore: ['drift', 'popping_cork', 'jig', 'float', 'trolling', 'knocker', 'sabiki', 'shark', 'fly'],
  offshore: ['jig', 'trolling', 'hi_lo', 'drift', 'sabiki', 'deep_drop', 'shark'],
}

/** The rigs each way of fishing uses. */
export const METHOD_RIGS: Record<Method, RigId[]> = {
  bottom: ['fish_finder', 'hi_lo', 'pompano', 'knocker', 'drift', 'deep_drop', 'shark'],
  float: ['float', 'popping_cork'],
  casting: ['jig', 'popping_cork'],
  fly: ['fly'],
  jigging: ['jig', 'sabiki'],
  trolling: ['trolling'],
  drifting: ['drift', 'float'],
  bait: ['sabiki'],
}

const LURE_RIGS: RigId[] = ['jig', 'trolling', 'fly']
const LIVE_BAIT_RIGS: RigId[] = ['float', 'sabiki']

const isPlace = (value: string): value is Place => Object.hasOwn(PLACE_RIGS, value)
const isMethod = (value: string): value is Method => Object.hasOwn(METHOD_RIGS, value)

export type RigFit = {
  /** The rigs for how they fish, best first. Empty when the profile says
   * nothing about where or how they fish. */
  yours: RigId[]
  /** Every other rig, in guide order. */
  others: RigId[]
  /** Why a rig is theirs: "Kayak · Trolling". */
  why: Partial<Record<RigId, string>>
  /** Why a rig was left out of theirs, when it's their bait choices
   * ("You don't fish lures"), not where or how they fish. */
  leftOut: Partial<Record<RigId, string>>
  places: Place[]
  methods: Method[]
  /** They catch their own bait (said so, or fish live bait most of the
   * time): show them how, for today's baits. */
  catchesBait: boolean
}

type Profile = Pick<Preferences, 'fishing_types' | 'fishing_methods' | 'uses_lures' | 'uses_live_bait'> | null

export function rigFit(profile: Profile): RigFit {
  const places = (profile?.fishing_types ?? []).filter(isPlace)
  const methods = (profile?.fishing_methods ?? []).filter(isMethod)
  // Someone who fishes live bait most of the time often catches it
  // themselves: the sabiki counts as theirs wherever it's used, whatever
  // way they fish.
  const catchesBait = methods.includes('bait') || (profile?.uses_live_bait === 'yes' && methods.length > 0)
  const byMethod = new Set([...methods.flatMap((method) => METHOD_RIGS[method]), ...(catchesBait ? METHOD_RIGS.bait : [])])

  // Rank: the main place's order first, then the others' (a rig the main
  // place doesn't use comes after every rig it does).
  const rank = new Map<RigId, number>()
  places.forEach((place, placeIndex) =>
    PLACE_RIGS[place].forEach((rig, index) => {
      const score = placeIndex * 100 + index
      if (!rank.has(rig) || score < rank.get(rig)!) rank.set(rig, score)
    }),
  )

  let yours: RigId[]
  if (places.length && methods.length) {
    yours = [...rank.keys()].filter((rig) => byMethod.has(rig))
    // Where and how don't meet (trolling from a pier): go by where.
    if (!yours.length) yours = [...rank.keys()]
  } else if (places.length) {
    yours = [...rank.keys()]
  } else if (methods.length) {
    yours = RIG_ORDER.filter((rig) => byMethod.has(rig))
  } else {
    yours = []
  }
  yours.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0))

  // Bait choices, unless how they fish asks for the rig by name.
  const leftOut: RigFit['leftOut'] = {}
  for (const rig of RIG_ORDER) {
    if (byMethod.has(rig) && methods.some((method) => METHOD_RIGS[method][0] === rig)) continue
    if (profile?.uses_lures === 'no' && LURE_RIGS.includes(rig)) leftOut[rig] = 'You don’t fish lures'
    else if (profile?.uses_live_bait === 'no' && LIVE_BAIT_RIGS.includes(rig)) leftOut[rig] = 'You don’t fish live bait'
  }
  yours = yours.filter((rig) => !leftOut[rig])

  const why: RigFit['why'] = {}
  for (const rig of yours) {
    const place = places.find((candidate) => PLACE_RIGS[candidate].includes(rig))
    const method = methods.find((candidate) => METHOD_RIGS[candidate].includes(rig)) ?? (rig === 'sabiki' && catchesBait ? 'bait' : undefined)
    why[rig] = [place && PLACE_LABEL[place], method && METHOD_LABEL[method]].filter(Boolean).join(' · ')
  }

  return { yours, others: RIG_ORDER.filter((rig) => !yours.includes(rig)), why, leftOut, places, methods, catchesBait }
}

/** A species' rigs ("Hi-lo rig or Carolina rig"), the best fit for this
 * angler first; the species' own order breaks ties. */
export function orderForAngler(rigs: RigId[], fit: RigFit): RigId[] {
  if (!fit.yours.length) return rigs
  const at = (rig: RigId) => {
    const index = fit.yours.indexOf(rig)
    return index === -1 ? Infinity : index
  }
  return [...rigs].sort((a, b) => at(a) - at(b) || rigs.indexOf(a) - rigs.indexOf(b))
}

export type KnotLevel = 'easy' | 'moderate' | 'advanced'

export const KNOT_LEVEL: Record<KnotId, KnotLevel> = {
  improved_clinch: 'easy',
  palomar: 'easy',
  uni_knot: 'easy',
  snell_knot: 'moderate',
  uni_to_uni: 'moderate',
  dropper_loop: 'moderate',
  surgeons_loop: 'easy',
  non_slip_loop: 'moderate',
  haywire_twist: 'advanced',
  fg_knot: 'advanced',
  albright_knot: 'advanced',
}

const LEVEL_ORDER: Record<KnotLevel, number> = { easy: 0, moderate: 1, advanced: 2 }

/** The knots their rigs need, in the order to learn them: the knots of
 * their best rigs first, and for a beginner, easiest first. */
export function knotsFor(
  rigs: RigId[],
  experience: Preferences['experience'] | null | undefined,
): KnotId[] {
  const knots: KnotId[] = []
  for (const rig of rigs) for (const knot of RIG_KNOTS[rig]) if (!knots.includes(knot)) knots.push(knot)
  if (experience === 'beginner') {
    return knots
      .map((knot, index) => ({ knot, index }))
      .sort((a, b) => LEVEL_ORDER[KNOT_LEVEL[a.knot]] - LEVEL_ORDER[KNOT_LEVEL[b.knot]] || a.index - b.index)
      .map(({ knot }) => knot)
  }
  return knots
}

/** A tip for a rig in a particular place. */
export const RIG_PLACE_TIPS: Partial<Record<RigId, Partial<Record<Place, string>>>> = {
  fly: {
    surf: 'Fish the trough at first light with a stripping basket at your waist, so the waves don’t tangle the loose line.',
    jetty: 'Watch your back cast on the rocks; a roll cast or a sidearm cast keeps it off them.',
    dock: 'Cast along the shadow line under docks at night, where lights draw baitfish.',
    wade: 'Wade slowly along the flat and look for wakes and tails before you cast.',
    kayak: 'Stand or kneel to see the fish, and keep the stripped line on a deck or in a basket away from cleats.',
    inshore: 'Clear the deck of anything the loose line can catch on, and pole or drift quietly onto the flat.',
  },
  fish_finder: {
    surf: 'Cast to the first trough or a cut in the bar; a sand spike keeps the line tight in the waves.',
    pier: 'Cast toward the surf line from the first third of the pier for drum and flounder.',
    jetty: 'Cast off the rocks onto the sand where they meet it; that seam holds flounder and drum.',
    dock: 'Soak cut bait in the deepest water you can reach, like a channel edge or creek mouth.',
  },
  hi_lo: {
    surf: 'Small baits in the first trough: whiting, spot and croaker feed right at your feet.',
    pier: 'Drop it straight down between the pilings, or cast a short way off the side.',
    bridge: 'Drop it straight down beside the fenders and pilings on the up-current side.',
    offshore: 'Over reefs and wrecks, drop it to the bottom and reel up a turn to stay out of snags.',
  },
  pompano: {
    surf: 'Fish the wash and the near trough where waves churn up sand fleas; moving, sandy water is best.',
  },
  knocker: {
    pier: 'Drop it tight to the pilings and keep the sinker touching the barnacles.',
    bridge: 'Lower it beside the bridge pilings and hold it there; sheepshead live on them.',
    dock: 'Drop it beside the dock pilings or seawall and hold it there; sheepshead and black drum pick at the barnacles.',
    jetty: 'Lower it into gaps between the rocks; lift and drop to keep it from wedging.',
    kayak: 'Anchor up-current of a dock or piling and drop it straight down beside it.',
    inshore: 'Anchor up-current of a dock, piling or oyster bar and drop it straight down.',
  },
  drift: {
    kayak: 'Let the wind push you along a channel edge; a drift sock keeps the speed down.',
    inshore: 'Drift the channel edges and inlet sloughs with the tide; reset at the top of the drift.',
    offshore: 'Drift over hard bottom and wrecks with enough weight to keep the line near vertical.',
  },
  popping_cork: {
    wade: 'Wade the grass edges and oyster bars, popping as you go.',
    dock: 'Cast along the grass or marsh edge off the bank and pop it back on moving water.',
    kayak: 'Drift or stake out along grass edges and oyster bars, and cast ahead of the drift.',
    inshore: 'Ease along the grass edges on the trolling motor and pop the cork every few seconds.',
  },
  float: {
    pier: 'Fish it off the end of the pier, where Spanish mackerel and bluefish cruise.',
    bridge: 'Let it drift down the current along the shadow line under the bridge.',
    jetty: 'Drift a live bait along the rocks at the tip, where the current sweeps past.',
    wade: 'Drift a live shrimp under a float along the channel edge.',
    dock: 'Let a live shrimp drift along the dock’s shadow line or down the seawall on moving water.',
    kayak: 'Drift a live shrimp under a float along the channel edge as you drift.',
    inshore: 'Anchor up-tide of a point or dock and let a live bait drift back to it.',
  },
  jig: {
    pier: 'Cast a jig past the pilings and hop it back; work the shadow line at night.',
    bridge: 'Cast up-current and bounce it along the bottom as it swings past the pilings.',
    jetty: 'Bounce it down the rocks into the current at the tip.',
    wade: 'Hop a paddle tail across the drop-off as the tide falls.',
    dock: 'Cast a paddle tail under the dock and along the seawall, keeping it near the bottom.',
    kayak: 'Cast ahead of the drift and hop it back along the bottom.',
    inshore: 'Work a paddle tail along drop-offs, creek mouths and dock lines.',
    offshore: 'Drop it to the structure and jig just off the bottom.',
  },
  trolling: {
    kayak: 'Keep the rod in a holder behind you with the drag light, and turn toward the fish when one hits.',
    inshore: 'Pull spoons along tide lines and inlet edges at 4–6 knots for Spanish and blues.',
    offshore: 'Pull a spread of spoons and plugs, or slow-troll live bait, along weed lines and temperature breaks.',
  },
  deep_drop: {
    offshore: 'Drop on the up-current side of ledges and wrecks in 300–1,500 ft; mark them on the fish finder first and keep the drift slow.',
  },
  shark: {
    surf: 'Fish at night past the first bar, well away from swimmers, and check whether the beach allows shark fishing and chumming.',
    jetty: 'Cast a big chunk off the tip into the channel edge; plan how you’ll land and release a shark from the rocks before you hook one.',
    inshore: 'Anchor up-current of a channel edge or inlet with a chum bag over the side, and fish one bait on the bottom.',
    offshore: 'Drift or anchor near wrecks and reefs; release big sharks at the boat without lifting them aboard.',
  },
  sabiki: {
    kayak: 'Jig it around channel markers and bridge pilings and keep the catch in a bait tube or bucket beside you.',
    jetty: 'Jig it along the rocks at first light, where small baitfish hide in the gaps.',
    pier: 'Jig it beside the pilings at first light, when bait schools stack up.',
    bridge: 'Drop it around the bridge lights at night, where bait gathers.',
    inshore: 'Mark bait on the fish finder or under birds, then drop and jig gently.',
    offshore: 'Load up on cigar minnows and sardines over the reef before you start fishing.',
  },
}

/** Tips for this rig, the angler's own places first. */
export function tipsFor(rig: RigId, places: Place[]): { place: Place; tip: string; yours: boolean }[] {
  const all = Object.entries(RIG_PLACE_TIPS[rig] ?? {}) as [Place, string][]
  return all
    .map(([place, tip]) => ({ place, tip, yours: places.includes(place) }))
    .sort((a, b) => Number(b.yours) - Number(a.yours) || (a.yours ? places.indexOf(a.place) - places.indexOf(b.place) : 0))
}

/** The places a rig suits. */
export function placesFor(rig: RigId): Place[] {
  return (Object.keys(PLACE_RIGS) as Place[]).filter((place) => PLACE_RIGS[place].includes(rig))
}
