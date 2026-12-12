/**
 * Which ways of catching bait fit an angler, from their fishing profile,
 * the way rig-fit.ts does for rigs:
 *
 * - Where (`fishing_types`): a surf angler rakes sand fleas on the beach
 *   in front of them; a jetty angler finds fiddlers at the jetty's base
 *   and rock crabs in its rocks; a kayak angler sets a minnow trap at the
 *   launch; a boat fills the well with a cast net or a sabiki.
 * - How (`fishing_methods`): bottom fishermen want crabs, sand fleas,
 *   worms and clams; float and drift fishermen want lively shrimp,
 *   minnows and pinfish; trollers want baitfish to slow-troll. Someone
 *   who only casts lures needs no bait.
 * - Live bait: no live bait drops what's only good alive (pinfish, mud
 *   minnows, grass shrimp).
 * - Experience: a beginner gets the how-to-throw steps for a cast net.
 * - Coast: what isn't on their coast is left out.
 *
 * Plus where-you-fish tips for each (cast nets are banned on many piers;
 * a kayak wants a small net) and what to carry and keep it alive in.
 */
import type { Preferences } from '@/app/api/preferences/route'
import { BAIT_METHODS, BAIT_ORDER, type BaitMethodId, type Coast, type Zone } from '@/lib/bait-catching'
import { METHOD_LABEL, PLACE_LABEL, type Method, type Place } from '@/lib/rig-fit'

/** The baits each way of fishing uses. Catching bait itself ("bait")
 * isn't a way of using it, so it doesn't narrow anything. */
export const METHOD_BAITS: Record<Exclude<Method, 'bait'>, BaitMethodId[]> = {
  bottom: [
    'sand_fleas',
    'fiddler_crabs',
    'blue_crabs',
    'rock_crabs',
    'worms',
    'shellfish',
    'bait_pump',
    'cast_net_shrimp',
    'cast_net_baitfish',
    'mud_minnows',
    'sand_eels',
    'squid',
    'opae',
    'grunion',
    'eels',
    'ohiki',
  ],
  float: [
    'cast_net_shrimp',
    'pinfish_trap',
    'sabiki',
    'mud_minnows',
    'grass_shrimp',
    'cast_net_baitfish',
    'grunion',
    'oama',
    'opae',
    'shiner_perch',
  ],
  casting: [],
  fly: [],
  jigging: ['squid', 'sabiki', 'silversides', 'cast_net_shrimp'],
  trolling: ['sabiki', 'cast_net_baitfish', 'squid'],
  drifting: ['mud_minnows', 'cast_net_shrimp', 'cast_net_baitfish', 'squid', 'silversides', 'sand_eels', 'grunion', 'eels', 'shiner_perch'],
}

const PLACES = Object.keys(PLACE_LABEL) as Place[]
const METHODS = Object.keys(METHOD_LABEL) as Method[]

export type BaitFit = {
  /** Theirs, best first. Empty when the profile says nothing about where
   * or how they fish, or they only fish lures. */
  yours: BaitMethodId[]
  others: BaitMethodId[]
  why: Partial<Record<BaitMethodId, string>>
  leftOut: Partial<Record<BaitMethodId, string>>
  places: Place[]
  /** They only cast lures: no bait to catch. */
  luresOnly: boolean
  /** Show how to throw a cast net. */
  beginner: boolean
}

type Profile = Pick<Preferences, 'fishing_types' | 'fishing_methods' | 'uses_live_bait' | 'experience'> | null

export function baitFit(profile: Profile, coast: Coast | null = null, zone: Zone | null = null): BaitFit {
  const places = (profile?.fishing_types ?? []).filter((value): value is Place => PLACES.includes(value as Place))
  const methods = (profile?.fishing_methods ?? []).filter(
    (value): value is Exclude<Method, 'bait'> => METHODS.includes(value as Method) && value !== 'bait',
  )
  const luresOnly = methods.length > 0 && methods.every((method) => METHOD_BAITS[method].length === 0)
  const used = new Set(methods.flatMap((method) => METHOD_BAITS[method]))
  const said = places.length > 0 || (profile?.fishing_methods ?? []).length > 0

  const leftOut: BaitFit['leftOut'] = {}
  for (const id of BAIT_ORDER) {
    const bait = BAIT_METHODS[id]
    const local = zone ? bait.zones?.[zone] : undefined
    if (coast && !bait.coasts.includes(coast)) leftOut[id] = `Not on the ${coastName(coast)}`
    // Not caught for bait in their part of the coast (grunion north of
    // Point Conception, live shrimp in New England).
    else if (local && Array.isArray(local.months) && local.months.length === 0) leftOut[id] = local.season
    else if (bait.liveOnly && profile?.uses_live_bait === 'no') leftOut[id] = 'Only good alive, and you don’t fish live bait'
  }

  const placeRank = (id: BaitMethodId) => {
    const index = places.findIndex((place) => BAIT_METHODS[id].places.includes(place))
    return index === -1 ? Infinity : index
  }
  const yours = said && !luresOnly
    ? BAIT_ORDER.filter(
        (id) =>
          !leftOut[id] &&
          (places.length === 0 || placeRank(id) !== Infinity) &&
          (methods.length === 0 || used.has(id)),
      ).sort((a, b) => placeRank(a) - placeRank(b) || BAIT_ORDER.indexOf(a) - BAIT_ORDER.indexOf(b))
    : []

  const why: BaitFit['why'] = {}
  for (const id of yours) {
    const place = places.find((candidate) => BAIT_METHODS[id].places.includes(candidate))
    const method = methods.find((candidate) => METHOD_BAITS[candidate].includes(id))
    why[id] = [place && PLACE_LABEL[place], method && METHOD_LABEL[method]].filter(Boolean).join(' · ')
  }

  return {
    yours,
    others: BAIT_ORDER.filter((id) => !yours.includes(id)),
    why,
    leftOut,
    places,
    luresOnly,
    beginner: profile?.experience === 'beginner',
  }
}

function coastName(coast: Coast) {
  return { atlantic: 'Atlantic', gulf: 'Gulf', pacific: 'Pacific coast', alaska: 'Alaska coast', hawaii: 'Hawaii coast' }[coast]
}

const PIER_NETS = 'Many piers ban cast nets: throw from the beach beside it or a dock instead, or check the pier’s rules.'

/** How to catch it from where they fish. */
export const BAIT_PLACE_TIPS: Partial<Record<BaitMethodId, Partial<Record<Place, string>>>> = {
  sand_fleas: {
    surf: 'Rake the wash right where you’ll fish: if there are sand fleas, the pompano and whiting are close.',
    pier: 'Rake the beach beside the pier before you walk out; the fish in the pier’s surf zone are eating them.',
    jetty: 'Rake the beach on either side of the jetty, where the sand meets the rocks.',
    wade: 'Rake the wash as you walk the beach to your spot.',
  },
  fiddler_crabs: {
    jetty: 'Check the marsh and mud at the land end of the jetty, and the muddy rocks at its base, at low tide.',
    bridge: 'Look on the mud banks under the bridge approaches at low tide.',
    pier: 'Look on any marsh or mud near the foot of the pier at low tide, or pick up a few dozen at a bait shop on the way.',
    wade: 'They’ll be on the mud you walk across at low tide: gather them before the water comes back.',
    kayak: 'Paddle to a marsh bank at low tide, hop out and gather them before you fish the rising tide.',
    inshore: 'Ease the bow onto a marsh bank at low tide and gather them before you head to the pilings.',
    surf: 'Look on the marsh behind the beach or along the inlet at low tide, not on the beach itself.',
  },
  cast_net_shrimp: {
    pier: PIER_NETS,
    bridge: 'Throw from the shore beside the bridge, not off it: nets snag on pilings, and many bridges ban them.',
    jetty: 'Throw on the sand side of the jetty, never over the rocks, which tear nets.',
    wade: 'Carry the net over your shoulder and throw ahead of you along grass edges; a floating bucket on your belt holds the shrimp.',
    kayak: 'A 4–5 ft net is easiest from a seat. Throw from a stable kayak, or step out in the shallows.',
    inshore: 'Throw from the bow at creek mouths on the falling tide, or under dock lights after dark.',
  },
  cast_net_baitfish: {
    surf: 'Watch the wash for mullet running the beach and throw just ahead of them from knee-deep water.',
    pier: PIER_NETS,
    jetty: 'Mullet and menhaden pass close along the rocks: throw onto the sand side, never over rock.',
    bridge: 'Throw from shore beside the bridge as schools pass in the current.',
    wade: 'Throw ahead of schools working the edge; keep a floating bucket tied to your belt.',
    kayak: 'Paddle quietly up to a school and throw a small net from the seat, or follow the diving birds.',
    inshore: 'Idle up to a pod of menhaden and throw from the bow: one or two throws of a 6–8 ft net fill the well.',
  },
  mud_minnows: {
    kayak: 'Set a trap in a marsh creek by the launch on the way out and pick it up on the way back.',
    inshore: 'Drop a trap or two in creek mouths as you head out and pick them up on the way back.',
    wade: 'Set a trap in a marsh ditch where you park, and check it when you start and finish.',
    jetty: 'Set a trap in a marsh ditch near the jetty’s land end.',
    bridge: 'Set a trap in the marsh creek beside the bridge approach.',
    pier: 'Set a trap in a marsh ditch near the pier, or buy them: they’re cheap and live for days.',
    surf: 'Set a trap in a marsh creek behind the beach; they’re the top bait for surf flounder.',
  },
  grass_shrimp: {
    wade: 'Sweep a dip net through the grass you’re wading.',
    kayak: 'Sweep a dip net through grass beds and along dock pilings from the seat.',
    pier: 'Sweep a long-handled dip net along the pilings near the foot of the pier.',
    inshore: 'Sweep a dip net through dock pilings and grass at the landing.',
  },
  pinfish_trap: {
    pier: 'Lower a pinfish trap beside a piling on a rope while you fish, and check it every half hour.',
    bridge: 'Lower a trap beside a piling on a rope, or fish a tiny hook with shrimp along the fenders.',
    jetty: 'Fish a tiny hook with a speck of shrimp in the gaps between the rocks.',
    kayak: 'A collapsible trap hangs off the side while you’re anchored.',
    inshore: 'Drop a trap on a grass flat or by a dock on the way out.',
    wade: 'Fish a tiny hook with shrimp over the grass as you wade.',
    offshore: 'Catch them inshore on the way out, or bring them from a trap you set the day before.',
  },
  sabiki: {
    pier: 'Jig it beside the pilings at first light, when bait schools stack up.',
    bridge: 'Drop it around the bridge lights at night, where bait gathers.',
    jetty: 'Jig it along the rocks at first light, where small baitfish hide in the gaps.',
    kayak: 'Jig it around channel markers and pilings and keep the catch in a bait tube or bucket beside you.',
    inshore: 'Mark bait on the fish finder or under birds, then drop and jig gently.',
    offshore: 'Load up on cigar minnows and sardines over the reef before you start fishing.',
  },
  squid: {
    pier: 'Squid gather under the pier lights at night: fish the edge of the light.',
    bridge: 'Fish the edge of the light under the bridge at night.',
    jetty: 'Cast a squid jig along the tip of the jetty after dark, where the current carries bait past.',
    kayak: 'Fish under dock lights near the launch after dark.',
    inshore: 'Hang a light over the side at anchor after dark and jig at its edge.',
    offshore: 'Hang a light over the side after dark; squid rise to it, and so do the fish that eat them.',
  },
  blue_crabs: {
    pier: 'Drop a ring or box trap on a rope while you fish, and check it every 15 minutes.',
    bridge: 'Drop a trap on a rope beside the pilings while you fish.',
    jetty: 'Drop a small trap in the calm water on the inside of the jetty.',
    wade: 'Scoop them with a dip net as they scoot across the flats.',
    kayak: 'Run a hand line with a chicken neck off the side while you’re anchored.',
    inshore: 'Drop traps by the docks on the way out and pull them on the way in.',
  },
  rock_crabs: {
    jetty: 'Turn rocks at the base of the jetty at low tide, and drop a small trap in the rocks overnight.',
    pier: 'Drop a small crab trap baited with fish scraps beside the pilings.',
    bridge: 'Drop a small trap beside the rocks around the bridge supports.',
    wade: 'Turn rocks and weed along the shore at low tide.',
  },
  worms: {
    wade: 'Dig the mud flats you wade at the bottom of the tide.',
    kayak: 'Paddle to a mud flat at low tide and dig before you fish the incoming.',
    inshore: 'Beach the boat on a mud flat at low tide and dig.',
    surf: 'Dig the sound-side or inlet mud flats, not the beach itself.',
    pier: 'Dig the mud flats near the pier at low tide, or buy them: bloodworms are pricey but live for days.',
  },
  shellfish: {
    jetty: 'Pry mussels off the rocks you’re standing on, at the low-tide line.',
    pier: 'Scrape barnacles and mussels off the pilings you can reach at low tide: the scrapings chum sheepshead in.',
    bridge: 'Scrape barnacles off the pilings and let them drift down as chum.',
    surf: 'Rake clams in the wash or the flats nearby, where shellfish harvest is open.',
    wade: 'Rake clams on the flats you wade, where shellfish harvest is open.',
  },
  bait_pump: {
    surf: 'Pump the low-tide flats at the edge of the beach, then fish the incoming tide over them.',
    jetty: 'Pump the sand flats beside the jetty at low tide.',
    wade: 'Pump the flats you wade at low tide.',
    pier: 'Pump the flats near the foot of the pier at low tide.',
  },
  ohiki: {
    surf: 'Catch them on the beach you’re fishing, after dark, before you cast out the slide-bait line.',
    jetty: 'Check the sand beach at the base of the breakwall after dark.',
    wade: 'Walk the waterline with a flashlight on the way to your spot.',
  },
  shiner_perch: {
    pier: 'Drop a tiny hook straight down beside the pilings under your feet.',
    jetty: 'Fish a tiny hook in the gaps between the rocks on the calm side.',
    kayak: 'Jig a sabiki along the dock pilings at the launch before you paddle out.',
    inshore: 'Fill the well at the marina docks before you run out for lingcod and halibut.',
    bridge: 'Drop a tiny hook along the bridge pilings.',
  },
  eels: {
    inshore: 'Set a pot in a creek mouth on the way in, and pull it on the way out the next morning.',
    kayak: 'Set a pot in a marsh creek by the launch at dusk and pull it at first light before you fish.',
    pier: 'Hang a pot off the pier on a rope overnight where the pier allows it, or buy them: most tackle shops near striper water sell live eels.',
    bridge: 'Set a pot in the creek beside the bridge approach at dusk.',
    jetty: 'Set a pot in the calm water inside the jetty at dusk.',
  },
  silversides: {
    surf: 'Sweep a small seine along the beach in the calm water between sets.',
    wade: 'Sweep a small seine along the sandy shore you’re wading.',
  },
  sand_eels: {
    surf: 'Rake the wet sand just above the waterline on a falling tide.',
    wade: 'Rake the wet sand along the shore you wade.',
  },
  grunion: {
    surf: 'On a posted run night, walk the wet sand just after high tide and pick them up by hand as they land.',
  },
}

/** What to carry and how to keep bait alive, from each place. */
export const PLACE_KIT: Record<Place, { carry: string; keep: string }> = {
  surf: {
    carry: 'A sand flea rake, a 6–8 ft cast net, and a bucket.',
    keep: 'Sand fleas in a bucket of damp sand; live baitfish in an aerated bucket in the shade, with the water changed often.',
  },
  pier: {
    carry: 'A bucket on a rope for fresh water, a battery aerator, a sabiki on a spare rod, and a trap on a rope.',
    keep: 'Keep the bucket in the shade and swap its water every 20–30 minutes with the bucket on the rope.',
  },
  bridge: {
    carry: 'A bucket on a rope, a battery aerator, a sabiki, and a crab or pinfish trap on a rope.',
    keep: 'Shade the bucket and swap its water often; bridge decks get hot.',
  },
  jetty: {
    carry: 'A small lidded bucket you can carry over the rocks, a sabiki, and a small crab trap.',
    keep: 'A lid keeps crabs in; wedge the bucket in the rocks so a wave or a slip can’t tip it.',
  },
  dock: {
    carry: 'A bucket on a rope, a battery aerator, a cast net and a small trap.',
    keep: 'Keep the bucket in the shade and swap its water often; a trap tied off the dock keeps pinfish or shrimp alive.',
  },
  wade: {
    carry: 'A floating bait bucket tied to your belt, and a cast net over your shoulder.',
    keep: 'The floating bucket keeps the bait in the water right beside you.',
  },
  kayak: {
    carry: 'A 4–5 ft cast net, a bait tube or a small lidded aerated bucket, and a sabiki on a short rod.',
    keep: 'A bait tube in a scupper hole, or a lidded aerated bucket in the tank well. Bungee it down.',
  },
  inshore: {
    carry: 'A 6–8 ft cast net, a couple of traps, and a sabiki.',
    keep: 'The live well with fresh water pumping; a round well keeps baitfish from bruising.',
  },
  offshore: {
    carry: 'A couple of sabikis and a squid light.',
    keep: 'A live well with fresh water pumping, not overcrowded.',
  },
}

/** How to throw a cast net, for a beginner. */
export const CAST_NET_STEPS = [
  'Start with a 4–6 ft net: big nets are hard to open well.',
  'Slip the hand line’s loop over your wrist (never tie it on) and coil the rope loosely in that hand.',
  'Hold the net by the line about a third of the way down from the top, and drape part of the lead line over your other hand or shoulder.',
  'Turn your body away from the target, then swing back and let go in one smooth motion, releasing the lead line last so the net spins open into a circle.',
  'Let it sink to the bottom, then pull the rope in steadily so the leads close together, and lift it out.',
]

/** Tips for a bait from the angler's places, best first. */
export function baitTipsFor(id: BaitMethodId, places: Place[]): { place: Place; tip: string }[] {
  const tips = BAIT_PLACE_TIPS[id] ?? {}
  return places.filter((place) => tips[place]).map((place) => ({ place, tip: tips[place]! }))
}
