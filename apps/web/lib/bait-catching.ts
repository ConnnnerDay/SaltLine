/**
 * Catching your own bait: what's there to catch, where, and when. A surf
 * angler rakes sand fleas, a jetty angler grabs fiddler crabs at low
 * tide, a boat or pier angler fills the well with a sabiki or a cast
 * net. Which of these work depends on the coast (fiddler crabs aren't on
 * the Pacific), the month (sand fleas and fiddlers dig in for winter)
 * and where they fish.
 *
 * Used by the Rigs & knots guide (every method) and the forecast's
 * Biting tab (the methods that catch today's baits, at this spot, this
 * month, for someone whose profile says they catch their own bait).
 * Pure, so server components share it.
 */
import type { Place } from '@/lib/rig-fit'
import type { RigId } from '@/lib/rigs'
import type { BaitArtId } from '@/lib/bait-info'

export type Coast = 'atlantic' | 'gulf' | 'pacific' | 'alaska' | 'hawaii'

/** Parts of a coast with their own bait seasons (`seasonZone`). */
export type Zone = 'florida' | 'south_texas' | 'mid_atlantic' | 'northeast' | 'maine' | 'pacific_north' | 'washington'

/** A zone inside another, with its own gear rules but the same seasons
 * unless a method says otherwise: Maine allows no cast nets or seines,
 * Washington takes forage fish only by jig or dip net. */
const ZONE_PARENT: Partial<Record<Zone, Zone>> = { maine: 'northeast', washington: 'pacific_north' }

export const COAST_LABEL: Record<Coast, string> = {
  atlantic: 'Atlantic',
  gulf: 'Gulf',
  pacific: 'Pacific',
  alaska: 'Alaska',
  hawaii: 'Hawaii',
}

export type BaitMethodId =
  | 'sand_fleas'
  | 'fiddler_crabs'
  | 'cast_net_shrimp'
  | 'cast_net_baitfish'
  | 'mud_minnows'
  | 'sabiki'
  | 'bait_pump'
  | 'shellfish'
  | 'blue_crabs'
  | 'rock_crabs'
  | 'worms'
  | 'grass_shrimp'
  | 'pinfish_trap'
  | 'squid'
  | 'eels'
  | 'sand_eels'
  | 'silversides'
  | 'grunion'
  | 'oama'
  | 'opae'
  | 'ohiki'
  | 'shiner_perch'

/** A rule that holds only in some places or months, shown on the Bait
 * page only when the angler's home spot meets it: its state closes one of
 * `closed` (apps/api's verified rules), it's in one of `states`, or the
 * month is one of `months`. "{state}" in the text becomes the state. */
export type BaitLocalNote = { text: string; closed?: string[]; states?: string[]; months?: number[] }

export type BaitMethod = {
  id: BaitMethodId
  /** Its drawing (bait-portrait.tsx). */
  art: BaitArtId
  /** "Sand fleas". */
  name: string
  /** The tool: "Sand flea rake". */
  tool: string
  /** One line: what it is and what it catches. */
  summary: string
  how: string[]
  keep: string
  places: Place[]
  coasts: Coast[]
  /** Months it works (1–12); `all` when it works year-round. */
  months: number[] | 'all'
  /** A coast where the season differs (squid: spring in New England,
   * winter in California). */
  monthsByCoast?: Partial<Record<Coast, number[]>>
  /** "Apr–Nov": the season as people say it. */
  season: string
  /** A region where its season differs from the coast's (`seasonZone`):
   * Florida's sand fleas and shrimp all winter, New England's short
   * summers, grunion only in Southern California. Empty months: not
   * found there. */
  zones?: Partial<Record<Zone, { months: number[] | 'all'; season: string }>>
  /** Matches the bait it catches in a fish's bait text ("sand fleas"). */
  matches: RegExp
  /** When it's done with a rig on the rig pages (the sabiki). */
  rig?: RigId
  /** Caught with a cast net: beginners get the how-to-throw steps. */
  castNet?: boolean
  /** Only any good alive (pinfish, mud minnows): left out for someone
   * who doesn't fish live bait. */
  liveOnly?: boolean
  /** Rules for some places only (`BaitLocalNote`). */
  local?: BaitLocalNote[]
}

const SHORE: Place[] = ['surf', 'pier', 'jetty', 'bridge', 'dock', 'wade']

export const BAIT_METHODS: Record<BaitMethodId, BaitMethod> = {
  sand_fleas: {
    id: 'sand_fleas',
    art: 'sand-flea',
    name: 'Sand fleas (mole crabs)',
    tool: 'Sand flea rake',
    summary:
      'Small crabs that ride the swash on sandy beaches: the top bait for pompano, whiting, sheepshead and black drum, and for surfperch and corbina on the Pacific (where they’re called sand crabs).',
    how: [
      'Walk the wash on a falling tide and watch where a wave pulls back: a cluster of little V-shaped ripples marks a colony.',
      'Set the rake just below them, let the next wave wash over, then drag it up the slope into the backwash and lift.',
      'Shake out the sand and pick the softest ones, and orange-egged females, for the hook.',
    ],
    keep: 'In a bucket of damp sand in the shade, not under water. Extras keep for months frozen.',
    places: ['surf', 'pier', 'jetty', 'wade'],
    coasts: ['atlantic', 'gulf', 'pacific'],
    months: [4, 5, 6, 7, 8, 9, 10, 11],
    season: 'Apr–Nov (best summer)',
    monthsByCoast: { pacific: [3, 4, 5, 6, 7, 8, 9, 10, 11] },
    zones: { florida: { months: 'all', season: 'Year-round in Florida (best winter and spring)' }, northeast: { months: [6, 7, 8, 9], season: 'Jun–Sep in New York and New England' }, pacific_north: { months: [5, 6, 7, 8, 9], season: 'May–Sep north of Point Conception' }, mid_atlantic: { months: [5, 6, 7, 8, 9, 10], season: 'May–Oct in the Mid-Atlantic' } },
    matches: /sand ?flea|mole crab|sand crab/i,
  },
  fiddler_crabs: {
    id: 'fiddler_crabs',
    art: 'fiddler',
    name: 'Fiddler crabs',
    tool: 'By hand, or a bucket sunk in the mud',
    summary:
      'Small marsh crabs (the males carry one big claw) that sheepshead, black drum and tautog can’t leave alone around jetties, bridges and docks.',
    how: [
      'Go at low tide to a marsh edge, a mud bank, or the muddy base of a jetty, causeway or bridge: they come out of their burrows by the hundreds.',
      'Sink a bucket so its rim is level with the mud, then walk slowly toward the herd and drive them into it; or block a group with a board and scoop.',
      'Hook one through the back corner of the shell, or break off the big claw so it can’t grab the hook.',
    ],
    keep: 'A bucket with a handful of wet marsh grass and no standing water, shaded. They live for days.',
    places: ['dock', 'jetty', 'bridge', 'pier', 'wade', 'kayak', 'inshore', 'surf'],
    coasts: ['atlantic', 'gulf'],
    months: [4, 5, 6, 7, 8, 9, 10],
    season: 'Apr–Oct (they dig in when it’s cold)',
    zones: { florida: { months: 'all', season: 'Year-round in Florida (fewer on cold days)' }, northeast: { months: [5, 6, 7, 8, 9], season: 'May–Sep in New York and New England' }, mid_atlantic: { months: [5, 6, 7, 8, 9, 10], season: 'May–Oct in the Mid-Atlantic' } },
    // "Small crabs" on the Atlantic and Gulf are mostly fiddlers.
    matches: /fiddler|(small|tiny|live) (live )?crabs?\b/i,
  },
  cast_net_shrimp: {
    id: 'cast_net_shrimp',
    art: 'shrimp',
    name: 'Live shrimp',
    tool: 'Cast net, 3/8 in mesh, 5–8 ft',
    summary:
      'The do-everything inshore bait for trout, redfish, flounder and drum, caught in creeks and along grass edges, or under dock lights at night.',
    how: [
      'Throw on a falling tide at creek mouths and grass edges where shrimp get flushed out, or under a dock light after dark.',
      'Let the net sink to the bottom before you pull: shrimp are on the bottom.',
      'Pick the lively ones and keep them out of the sun right away.',
    ],
    keep: 'An aerated bucket or live well, out of the sun; change or aerate the water often.',
    places: ['dock', 'pier', 'jetty', 'bridge', 'wade', 'kayak', 'inshore'],
    coasts: ['atlantic', 'gulf'],
    months: [5, 6, 7, 8, 9, 10, 11],
    season: 'May–Nov (fall is best)',
    zones: { florida: { months: 'all', season: 'Year-round in Florida' }, northeast: { months: [], season: 'Not caught for bait north of New Jersey' }, south_texas: { months: 'all', season: 'Year-round in South Texas (fewer in cold snaps)' }, mid_atlantic: { months: [7, 8, 9, 10], season: 'Jul–Oct in the Mid-Atlantic (scarce north of Virginia)' } },
    matches: /(?<!(ghost|mud|sand|grass|gulp!?|plastic|artificial) )shrimp/i,
    castNet: true,
  },
  cast_net_baitfish: {
    id: 'cast_net_baitfish',
    art: 'baitfish',
    name: 'Finger mullet and menhaden',
    tool: 'Cast net, 3/8–1/2 in mesh',
    summary:
      'Schools of finger mullet in the surf and creeks, and menhaden (pogies, bunker) in the sounds: live or cut, they catch flounder, red drum, bluefish, king mackerel and tarpon.',
    how: [
      'Look for nervous water, flips and diving birds, and throw just ahead of the school as it moves.',
      'Mullet run the beach and inlets in late summer and fall; menhaden pod up in sounds and off the beach.',
      'Take only what your well can keep alive, and cut the rest for chunk bait.',
      'In New York and New England, bunker are usually snagged instead: cast a weighted treble hook into the school and reel it back in sharp sweeps (where snagging bait is allowed).',
    ],
    local: [
      {
        closed: ['alewife', 'blueback-herring'],
        text: 'River herring (alewives and blueback herring) can’t be kept in {state}, even for bait: let them go. They have one dark spot behind the gill cover and a saw-toothed belly; Atlantic (sea) herring have no spot.',
      },
    ],
    keep: 'A round, aerated tank or bucket with fresh salt water; menhaden need lots of oxygen.',
    places: ['dock', 'surf', 'pier', 'jetty', 'bridge', 'wade', 'kayak', 'inshore'],
    coasts: ['atlantic', 'gulf'],
    months: [5, 6, 7, 8, 9, 10, 11],
    season: 'May–Nov (the mullet run is Aug–Nov)',
    zones: { maine: { months: [], season: 'Not legal gear in Maine: recreational fishing there is hook and line, minnow traps, hand dip nets and spears only' }, florida: { months: 'all', season: 'Year-round in Florida (the mullet run is Sep–Nov)' }, northeast: { months: [5, 6, 7, 8, 9, 10], season: 'May–Oct in New York and New England (bunker; finger mullet Aug–Oct)' }, south_texas: { months: 'all', season: 'Year-round in South Texas (fewer in cold snaps)' }, mid_atlantic: { months: [5, 6, 7, 8, 9, 10, 11], season: 'May–Nov in the Mid-Atlantic (bunker; the mullet run is Sep–Oct)' } },
    matches: /mullet|menhaden|pog(y|ies)|bunker/i,
    castNet: true,
  },
  mud_minnows: {
    id: 'mud_minnows',
    art: 'baitfish',
    name: 'Mud minnows',
    tool: 'Minnow trap',
    summary:
      'Tough little killifish (mummichogs, cocahoes) that live in every marsh creek and stay lively on the hook: a favorite for flounder and red drum.',
    how: [
      'Bait a minnow trap with crushed crab, fish scraps or bread and set it in a marsh creek or ditch at the top of the tide.',
      'Set it where it will still be under water at low tide, or the minnows die when it drains, and check it within a few hours.',
      'Hook them through both lips, or behind the dorsal fin to fish them on the bottom.',
    ],
    keep: 'A bucket of salt water kept cool; they live a long time with little care.',
    places: ['dock', 'surf', 'pier', 'jetty', 'bridge', 'wade', 'kayak', 'inshore'],
    coasts: ['atlantic', 'gulf'],
    months: 'all',
    season: 'Year-round (best Mar–Nov)',
    zones: { northeast: { months: [4, 5, 6, 7, 8, 9, 10, 11], season: 'Apr–Nov in New York and New England (they bury in the mud in winter)' }, mid_atlantic: { months: [3, 4, 5, 6, 7, 8, 9, 10, 11], season: 'Mar–Nov in the Mid-Atlantic (they bury in the mud in winter)' } },
    matches: /mud ?minnow|mummichog|killifish|cocahoe|bull minnow|(small|live) (live )?minnows?/i,
    liveOnly: true,
  },
  sabiki: {
    id: 'sabiki',
    art: 'baitfish',
    name: 'Baitfish on a sabiki',
    tool: 'Sabiki rig',
    summary:
      'Cigar minnows, sardines, pilchards, threadfin herring, blue runners and pinfish, jigged up around piers, bridges, markers and reefs for live bait.',
    how: [
      'Find bait first: around pilings and markers, under bridge lights at night, or on the fish finder over reefs.',
      'Drop the sabiki into them and jig gently a few inches at a time; wait for more than one to load up.',
      'Shake them straight into the well without handling them.',
      'In the Pacific Northwest and Alaska the same rig is sold as a herring jig: jig it around docks and piers for herring. In New England, a mackerel tree loads up on mackerel the same way.',
    ],
    local: [
      {
        closed: ['alewife', 'blueback-herring'],
        text: 'River herring (alewives and blueback herring) can’t be kept in {state}, even for bait: let them go. They have one dark spot behind the gill cover and a saw-toothed belly; Atlantic (sea) herring have no spot.',
      },
    ],
    keep: 'A live well or aerated bucket with fresh salt water. Round tanks keep baitfish from bruising.',
    places: ['dock', 'pier', 'bridge', 'jetty', 'kayak', 'inshore', 'offshore'],
    coasts: ['atlantic', 'gulf', 'pacific', 'alaska', 'hawaii'],
    months: 'all',
    season: 'Year-round where bait schools',
    zones: { northeast: { months: [5, 6, 7, 8, 9, 10, 11], season: 'May–Nov in New York and New England (mackerel, herring, peanut bunker)' }, mid_atlantic: { months: [4, 5, 6, 7, 8, 9, 10, 11], season: 'Apr–Nov in the Mid-Atlantic' } },
    matches: /cigar minnow|sardine|pilchard|threadfin|herring|goggle[- ]?eye|blue runner|pinfish|scad|anchov|mackerel(?! rig)|ballyhoo|akule|halalu|opelu|(live|cut|small) (spot|croaker)/i,
    rig: 'sabiki',
  },
  bait_pump: {
    id: 'bait_pump',
    art: 'ghost-shrimp',
    name: 'Ghost shrimp',
    tool: 'Bait pump (yabby pump)',
    summary:
      'Soft burrowing shrimp on sand and mud flats: a top bait for surfperch, sheepshead, pompano and croakers.',
    how: [
      'At low tide, find flats dotted with small holes with little mounds beside them.',
      'Set the pump over a hole, push down while pulling the handle up, then empty it on the sand; repeat two or three times per hole.',
      'Pick out the shrimp before the next wave and fill the holes back in.',
    ],
    keep: 'A small bucket of cool sea water, or damp seaweed in a cooler; they don’t last long in warm water.',
    places: ['surf', 'jetty', 'pier', 'wade'],
    coasts: ['pacific', 'atlantic', 'gulf'],
    months: 'all',
    season: 'Year-round on low tides',
    zones: { northeast: { months: [], season: 'Not pumped for bait north of New Jersey' }, mid_atlantic: { months: [], season: 'Rarely pumped for bait north of the Carolinas' } },
    matches: /ghost shrimp|mud shrimp|sand shrimp|yabby/i,
  },
  shellfish: {
    id: 'shellfish',
    art: 'clam',
    name: 'Mussels, clams and barnacles',
    tool: 'Hands and a putty knife, or a clam rake',
    summary:
      'Mussels and barnacles scraped off pilings and rocks, or clams raked from the flats, for surfperch, tautog, sheepshead and black drum. Scraping barnacles off a piling also chums sheepshead in.',
    how: [
      'Pry mussels off rocks and pilings at low tide with a putty knife; rake clams on sand or mud flats.',
      'Crack them and thread the meat on the hook, tough foot first; tie with bait thread if it’s soft.',
      'Check your state’s shellfish rules and the beach’s status before you take any: licenses and closures for pollution or toxins depend on where you are.',
      'Never eat what you take for bait unless that beach is tested and open: mussels and clams can carry paralytic shellfish poison.',
    ],
    local: [
      { states: ['CA'], months: [5, 6, 7, 8, 9, 10], text: 'California’s annual quarantine on sport-caught mussels is on now (May–Oct): don’t eat any you take.' },
      { states: ['AK'], text: 'Most Alaska beaches aren’t tested for paralytic shellfish poison: don’t eat shellfish you take for bait.' },
    ],
    keep: 'In a cooler, out of standing water; shuck as you go.',
    places: ['dock', 'surf', 'pier', 'jetty', 'bridge', 'wade'],
    coasts: ['atlantic', 'gulf', 'pacific', 'alaska'],
    months: 'all',
    season: 'Year-round (check closures)',
    matches: /mussel|clam(?! worm)|barnacle|oyster/i,
  },
  blue_crabs: {
    id: 'blue_crabs',
    art: 'blue-crab',
    name: 'Blue crabs',
    tool: 'Crab trap or a chicken neck on a string, and a dip net',
    summary:
      'Halved or quartered for black drum, redfish, sheepshead and cobia; small whole ones (pass crabs) for tarpon and permit.',
    how: [
      'Drop a baited trap or a chicken neck on a string off a dock, pier or bridge on a moving tide.',
      'Pull the string up slowly until you see the crab, then slide a dip net under it before it lets go.',
      'For bait, take the shell off a larger crab and cut it in halves or quarters with the legs on.',
      'Check your state’s crab rules first: size limits, whether egg-bearing (sponge) females can be kept, and trap licenses and buoys depend on where you are.',
      'In the Chesapeake and Delaware Bay, peelers (crabs about to shed, with a red line on the edge of the back paddle) are the top bait for weakfish, stripers and croaker: peel them and hook the soft crab.',
    ],
    keep: 'A cooler or basket with wet burlap or seaweed, out of standing water and in the shade.',
    places: ['dock', 'pier', 'bridge', 'jetty', 'wade', 'kayak', 'inshore'],
    coasts: ['atlantic', 'gulf'],
    months: [4, 5, 6, 7, 8, 9, 10, 11],
    season: 'Apr–Nov',
    zones: { florida: { months: 'all', season: 'Year-round in Florida' }, northeast: { months: [6, 7, 8, 9, 10], season: 'Jun–Oct in New York and New England' }, south_texas: { months: 'all', season: 'Year-round in South Texas (fewer in cold snaps)' } },
    matches: /blue crab|pass crab|calico crab|lady crab|(?<!(sand|mole|fiddler|rock|green|shore|asian|jonah|hermit|small|tiny|live|in) )\bcrabs?\b(?! trap| net)/i,
  },
  rock_crabs: {
    id: 'rock_crabs',
    art: 'rock-crab',
    name: 'Green and rock crabs',
    tool: 'By hand at low tide, or a small crab trap',
    summary:
      'The crabs living in the rocks of every northern jetty and breakwall: the bait for tautog (blackfish), and good for black drum and sheepshead too.',
    how: [
      'At low tide, turn rocks along the jetty base and in tide pools; grab them from behind the claws.',
      'Or drop a small trap baited with fish scraps beside the rocks overnight.',
      'Use small ones whole with legs off, or halve bigger ones; hook through a leg socket and out the top.',
    ],
    keep: 'A bucket with wet seaweed, out of standing water.',
    places: ['jetty', 'pier', 'bridge', 'wade'],
    coasts: ['atlantic', 'pacific'],
    months: [4, 5, 6, 7, 8, 9, 10, 11],
    season: 'Apr–Nov',
    monthsByCoast: { pacific: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
    zones: { northeast: { months: [5, 6, 7, 8, 9, 10, 11], season: 'May–Nov in New York and New England' }, florida: { months: [], season: 'Not found in Florida' } },
    matches: /green crab|rock crab|asian crab|jonah crab|shore crab|(small|tiny|live) (live )?crabs?\b/i,
  },
  worms: {
    id: 'worms',
    art: 'worm',
    name: 'Bloodworms and sandworms',
    tool: 'Clam hoe or garden fork, on a low tide',
    summary:
      'Marine worms dug from mud flats: the bait for striped bass, weakfish, kingfish, spot and croaker, and pile worms for Pacific surfperch.',
    how: [
      'Dig mud and muddy-sand flats at the bottom of a low tide, where small holes dot the surface.',
      'Turn the mud over a fork-load at a time and pick the worms out quickly; they dig fast.',
      'Bloodworms bite with tiny jaws: hold them behind the head.',
      'On the Pacific, dig pile worms from mussel beds and under rocks in muddy bays, or pump sand shrimp alongside them.',
    ],
    keep: 'In damp seaweed or newspaper in a cool cooler, not in water.',
    places: ['surf', 'pier', 'jetty', 'bridge', 'wade', 'kayak', 'inshore'],
    coasts: ['atlantic', 'pacific'],
    months: [3, 4, 5, 6, 7, 8, 9, 10, 11],
    season: 'Mar–Nov',
    zones: { florida: { months: [], season: 'Not dug for bait in Florida: buy them' } },
    monthsByCoast: { pacific: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
    // Not Gulp! or plastic worms, tube worms (not dug) or red worms (freshwater).
    matches: /bloodworm|blood worm|(?<!(gulp!?|plastic) )sand ?worms?|clam ?worm|pile ?worm|lugworm|(?<!(gulp!?|plastic|tube|red|sand|pile|blood|clam) )\bworms?\b/i,
  },
  grass_shrimp: {
    id: 'grass_shrimp',
    art: 'shrimp',
    name: 'Grass shrimp',
    tool: 'Fine-mesh dip net',
    summary:
      'Tiny clear shrimp in grass beds and around docks: weakfish, spotted seatrout, white perch and panfish love them, and they make good chum.',
    how: [
      'Sweep a fine-mesh dip net through submerged grass and along dock pilings on a rising tide.',
      'Shake the grass over a bucket to drop out the shrimp tangled in it.',
      'Hook two or three at a time through the tail.',
    ],
    keep: 'A bucket of cool, aerated salt water with a bit of grass.',
    places: ['dock', 'pier', 'bridge', 'jetty', 'wade', 'kayak', 'inshore'],
    coasts: ['atlantic', 'gulf'],
    months: [4, 5, 6, 7, 8, 9, 10, 11],
    season: 'Apr–Nov',
    zones: { florida: { months: 'all', season: 'Year-round in Florida' }, northeast: { months: [5, 6, 7, 8, 9, 10], season: 'May–Oct in New York and New England' }, south_texas: { months: 'all', season: 'Year-round in South Texas (fewer in cold snaps)' } },
    matches: /grass shrimp/i,
    liveOnly: true,
  },
  pinfish_trap: {
    id: 'pinfish_trap',
    art: 'baitfish',
    name: 'Pinfish and pigfish',
    tool: 'Pinfish trap, or a tiny hook and shrimp',
    summary:
      'Hardy live baits for redfish, grouper, snook, cobia and big trout, found on every grass flat, dock and jetty in the warm months.',
    how: [
      'Bait a pinfish trap with a bit of squid or fish and drop it near grass, docks or rocks for half an hour.',
      'Or fish a size 10 hook with a speck of shrimp under a dock or along the rocks.',
      'Some anglers clip the tips of the top-fin spines so a fish can swallow one more easily.',
    ],
    keep: 'An aerated bucket or live well; they’re tough and live for days.',
    places: ['dock', 'pier', 'bridge', 'jetty', 'wade', 'kayak', 'inshore', 'offshore'],
    coasts: ['atlantic', 'gulf'],
    months: [4, 5, 6, 7, 8, 9, 10, 11],
    season: 'Apr–Nov',
    zones: { florida: { months: 'all', season: 'Year-round in Florida (fewer on cold days)' }, northeast: { months: [], season: 'Rare north of Virginia' }, south_texas: { months: 'all', season: 'Year-round in South Texas (fewer in cold snaps)' }, mid_atlantic: { months: [6, 7, 8, 9, 10], season: 'Jun–Oct in the Mid-Atlantic' } },
    matches: /pinfish|pigfish|piggy perch|grunt/i,
    liveOnly: true,
  },
  squid: {
    id: 'squid',
    art: 'squid',
    name: 'Squid under the lights',
    tool: 'Squid jig, at night',
    summary:
      'Fresh squid beats frozen for nearly everything: it’s jigged at night under pier and dock lights when it comes inshore.',
    how: [
      'Fish the edge of the light under a pier, dock or anchored boat after dark.',
      'Cast a squid jig, let it sink, then twitch it and let it fall again: they grab it on the drop.',
      'Reel steadily (no slack) so it stays on the barbless jig, and point it away from you as it comes up: they ink.',
    ],
    keep: 'On ice straight away; fresh squid is tough and stays on the hook.',
    places: ['dock', 'pier', 'bridge', 'jetty', 'kayak', 'inshore', 'offshore'],
    coasts: ['atlantic', 'pacific', 'hawaii'],
    months: [4, 5, 6, 9, 10, 11],
    monthsByCoast: { pacific: [10, 11, 12, 1, 2, 3], hawaii: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
    season: 'Atlantic spring and fall; California winter',
    matches: /squid/i,
  },
  eels: {
    id: 'eels',
    art: 'eel',
    name: 'Live eels',
    tool: 'Eel pot, set overnight',
    summary:
      'American eels, the night bait for big striped bass from the Chesapeake to Maine, and a favorite for cobia: tough, and they swim on the hook for hours.',
    how: [
      'Bait an eel pot with crushed crab, clams or fish scraps and set it on the bottom of a marsh creek or beside a dock on a rope, before dark.',
      'Pull it at first light: eels feed at night and crawl in through the funnels.',
      'Check your state’s size and bag limits for eels, and whether your pot needs a license, before you set it.',
      'Grab them with a rag or a handful of sand, and hook them through the lips or the eye sockets.',
    ],
    keep: 'Cool and damp, not under water: a cooler with ice under a wet towel slows them down. They live for days.',
    places: ['inshore', 'kayak', 'jetty', 'bridge', 'pier', 'wade', 'surf'],
    coasts: ['atlantic'],
    months: [4, 5, 6, 7, 8, 9, 10, 11],
    season: 'Apr–Nov',
    zones: { northeast: { months: [5, 6, 7, 8, 9, 10], season: 'May–Oct in New York and New England' }, florida: { months: [], season: 'Rarely used for bait in Florida' } },
    // Not sand eels, eelgrass or eel skins.
    matches: /(?<!sand ?)\beels?\b(?! ?(grass|skin))/i,
    liveOnly: true,
  },
  sand_eels: {
    id: 'sand_eels',
    art: 'baitfish',
    name: 'Sand eels (sand lance)',
    tool: 'Rake or seine net on a sandy beach',
    summary:
      'Slender baitfish that bury in the sand at the waterline: striped bass, bluefish and fluke feed on them, and they make a top bait whole or on a jig.',
    how: [
      'On a falling tide, rake the wet sand just above the waterline where they’ve buried themselves.',
      'Or drag a small seine net along a sandy shoreline in the shallows.',
      'Hook them through the eyes or lips to fish them live or dead.',
    ],
    keep: 'Live in an aerated bucket, or on ice for the day.',
    places: ['surf', 'jetty', 'wade'],
    coasts: ['atlantic', 'pacific', 'alaska'],
    months: [4, 5, 6, 7, 8, 9, 10],
    season: 'Apr–Oct',
    zones: { washington: { months: [], season: 'Not legal gear in Washington: forage fish like sand lance are taken only with a forage fish jig or dip net' }, maine: { months: [], season: 'Not legal gear in Maine: recreational fishing there is hook and line, minnow traps, hand dip nets and spears only' }, florida: { months: [], season: 'Not found in Florida' } },
    monthsByCoast: { alaska: [5, 6, 7, 8, 9] },
    matches: /sand eel|sand lance|sandeel/i,
  },
  silversides: {
    id: 'silversides',
    art: 'baitfish',
    name: 'Silversides and glass minnows',
    tool: 'Small seine net, or a fine-mesh cast net',
    summary:
      'Finger-length baitfish schooling in the surf and along sandy shores: weakfish, fluke, bluefish, striped bass and Spanish mackerel feed on them.',
    how: [
      'Look for small silver flashes and dimples in the shallows along a sandy beach or sound shore.',
      'With a partner, walk a small seine out knee-deep and sweep it back to the beach in a half-circle.',
      'Hook one or two through the eyes, or tip a small jig with one.',
    ],
    keep: 'An aerated bucket for a few hours, or on ice; they don’t live long.',
    places: ['surf', 'wade', 'jetty', 'pier'],
    coasts: ['atlantic', 'gulf'],
    months: [4, 5, 6, 7, 8, 9, 10, 11],
    season: 'Apr–Nov',
    zones: { maine: { months: [], season: 'Not legal gear in Maine: recreational fishing there is hook and line, minnow traps, hand dip nets and spears only' }, florida: { months: 'all', season: 'Year-round in Florida' }, northeast: { months: [5, 6, 7, 8, 9, 10, 11], season: 'May–Nov in New York and New England (spearing)' } },
    matches: /silverside|spearing|glass minnow|bay anchov/i,
  },
  grunion: {
    id: 'grunion',
    art: 'baitfish',
    name: 'Grunion',
    tool: 'Bare hands only, on posted run nights',
    summary:
      'Small California silversides that spawn on the beach on spring and summer nights after the highest tides: a top live or fresh bait for halibut and bass.',
    how: [
      'Check the state’s grunion run schedule: runs come for a few nights after the new and full moons, just after high tide.',
      'They may be taken only by hand (no nets, no digging holes), anyone 16 or older needs a fishing license, and April and May are look-only.',
      'Walk the wet sand as the waves retreat and pick them up as they land; take only what you’ll use.',
    ],
    keep: 'A bucket of sea water for the night, or on ice.',
    places: ['surf'],
    coasts: ['pacific'],
    months: [3, 6, 7, 8],
    season: 'Mar and Jun–Aug on posted nights (Apr–May look only)',
    zones: { pacific_north: { months: [], season: 'Only on Southern California beaches' } },
    matches: /grunion/i,
  },
  oama: {
    id: 'oama',
    art: 'baitfish',
    name: 'ʻOama (juvenile goatfish)',
    tool: 'Tiny hooks with bread or ʻopae, on an ultralight rod',
    summary:
      'The summer run of young goatfish over Hawaii’s sandy shallows: the premier live bait for papio and other jacks.',
    how: [
      'In late summer, look for schools over sandy bottom in calm, shallow water inside the reef.',
      'Fish a size 16–20 hook under a tiny float with a bit of bread, fish or ʻopae, and lift gently when the float dips.',
      'Hawaii sets a daily bag limit for ʻoama: check the state’s rules before you keep any.',
    ],
    keep: 'A bucket with an aerator, changing the water often; they’re delicate.',
    places: ['surf', 'pier', 'jetty', 'wade'],
    coasts: ['hawaii'],
    months: [6, 7, 8, 9, 10],
    season: 'Jun–Oct',
    matches: /ʻ?oama|weke/i,
    liveOnly: true,
  },
  opae: {
    id: 'opae',
    art: 'shrimp',
    name: 'ʻOpae (small shrimp)',
    tool: 'Fine-mesh hand net',
    summary:
      'Small shrimp from tide pools, seaweed and harbor rocks: a deadly bait for papio and ʻoʻio (bonefish), and the bait for catching ʻoama.',
    how: [
      'At low tide, work a small hand net along the edges of tide pools, seaweed and harbor rocks.',
      'Herd them toward the net with a hand or a stick rather than chasing them.',
      'Hook through the tail on a small hook, or several on a slightly larger one.',
    ],
    keep: 'A small bucket of cool sea water with a little seaweed, in the shade.',
    places: ['surf', 'pier', 'jetty', 'wade'],
    coasts: ['hawaii'],
    months: 'all',
    season: 'Year-round',
    matches: /ʻ?opae/i,
  },
  ohiki: {
    id: 'ohiki',
    art: 'ghost-crab',
    name: 'ʻŌhiki (white crabs)',
    tool: 'A flashlight and a bucket, at night',
    summary:
      'The pale ghost crabs that run Hawaii’s sand beaches at night: the classic ulua bait, fished whole on a slide-bait rig.',
    how: [
      'After dark, walk the wet sand near the waterline with a flashlight: they freeze in the beam or run for the water.',
      'Cut them off from the water and pin them gently with a hand or a small net; they’re fast, so work with a partner.',
      'Keep the biggest for ulua and leave the rest; take only what you’ll fish that night.',
    ],
    keep: 'A bucket with damp sand and a lid, in the shade. They don’t like standing water.',
    places: ['surf', 'jetty', 'wade'],
    coasts: ['hawaii'],
    months: 'all',
    season: 'Year-round, on dark nights',
    matches: /ʻ?[oō]hiki|white crab|ghost crab/i,
  },
  shiner_perch: {
    id: 'shiner_perch',
    art: 'baitfish',
    name: 'Shiner perch',
    tool: 'Tiny hooks with bits of mussel or worm',
    summary:
      'Small silver surfperch that school around docks and pilings from California to Puget Sound: a top live bait for lingcod, halibut and rockfish.',
    how: [
      'Fish a size 10–12 hook, or a sabiki, with a speck of mussel, worm or shrimp right beside the pilings.',
      'They bite all day around docks and marinas; when one comes up, the rest of the school is right there.',
      'Hook them through the lips or behind the dorsal fin, and check your state’s perch limits: some count toward the surfperch limit.',
    ],
    keep: 'An aerated bucket of cool sea water, changed often.',
    places: ['dock', 'pier', 'jetty', 'kayak', 'inshore', 'bridge'],
    coasts: ['pacific', 'alaska'],
    months: 'all',
    season: 'Year-round (best spring and summer)',
    matches: /shiner|pile perch/i,
    liveOnly: true,
  },
}

export const BAIT_ORDER: BaitMethodId[] = [
  'sand_fleas',
  'fiddler_crabs',
  'cast_net_shrimp',
  'cast_net_baitfish',
  'mud_minnows',
  'bait_pump',
  'grass_shrimp',
  'blue_crabs',
  'rock_crabs',
  'worms',
  'eels',
  'sand_eels',
  'shellfish',
  'pinfish_trap',
  'silversides',
  'grunion',
  'sabiki',
  'oama',
  'opae',
  'ohiki',
  'shiner_perch',
  'squid',
]

/** The page anchor for a bait method in the Rigs & knots guide. */
export function baitAnchor(id: BaitMethodId) {
  return `bait-${id.replace(/_/g, '-')}`
}

/** Which coast a point is on (US). Rough, but bait ranges are rough too. */
export function coastFor(lat: number | undefined, lng: number | undefined): Coast | null {
  if (lat === undefined || lng === undefined) return null
  if (lng < -150 && lat < 30) return 'hawaii'
  // The outer Aleutians are past the date line.
  if (lat > 51 && (lng < -129 || lng > 160)) return 'alaska'
  if (lng < -115) return 'pacific'
  // Florida's Gulf side and everything west to Texas.
  if (lat < 31 && lng < -81.7 && lng > -98) return 'gulf'
  return 'atlantic'
}

/** The part of a coast a point is in, where bait seasons differ from the
 * rest of it:
 * - florida: the peninsula south of St. Augustine and Cedar Key, warm
 *   enough all winter for sand fleas, shrimp and pinfish (the Panhandle
 *   and Texas get real winters);
 * - south_texas: Corpus Christi south, mild enough that shrimp, mullet
 *   and pinfish are caught all winter;
 * - mid_atlantic: Virginia Beach to the Jersey Shore, colder than the
 *   Carolinas: shorter seasons, and shrimp are scarce;
 * - northeast: New York and New England, where crabs, minnows and bait
 *   schools are around for a shorter summer, and shrimp and pinfish
 *   aren't caught for bait at all;
 * - pacific_north: north of Point Conception, past the grunion's range
 *   and with a shorter sand crab season. */
export function seasonZone(lat: number | undefined, lng: number | undefined): Zone | null {
  if (lat === undefined || lng === undefined) return null
  const coast = coastFor(lat, lng)
  if ((coast === 'atlantic' || coast === 'gulf') && lat < 29.5 && lng > -83.5 && lng < -79.5) return 'florida'
  if (coast === 'gulf' && lat < 28.5 && lng < -96) return 'south_texas'
  // Maine starts across the Piscataqua from Portsmouth, NH.
  if (coast === 'atlantic' && lat >= 43.08 && (lng > -70.82 || lat >= 43.35)) return 'maine'
  if (coast === 'atlantic' && lat >= 40.5) return 'northeast'
  if (coast === 'atlantic' && lat >= 36.5) return 'mid_atlantic'
  // Washington starts across the Columbia from Astoria, OR.
  if (coast === 'pacific' && lat >= 46.24) return 'washington'
  if (coast === 'pacific' && lat >= 34.5) return 'pacific_north'
  return null
}

/** Whether it's caught for bait at all on this coast and in this part of it. */
export function foundIn(method: BaitMethod, coast: Coast | null, zone: Zone | null = null) {
  if (coast && !method.coasts.includes(coast)) return false
  const months = zoneSeason(method, zone)?.months
  return !(Array.isArray(months) && months.length === 0)
}

/** apps/api's local fishing areas (lib/fish.ts ZONE_LABEL) in the bait
 * zones, for the Fish guide, which knows the area rather than the point. */
const AREA_ZONE: Record<string, Zone> = {
  gulf_of_maine: 'northeast',
  southern_new_england: 'northeast',
  new_jersey: 'mid_atlantic',
  delmarva: 'mid_atlantic',
  virginia_capes: 'mid_atlantic',
  space_treasure_coast: 'florida',
  southeast_florida: 'florida',
  florida_keys: 'florida',
  southwest_florida: 'florida',
  tampa_bay: 'florida',
  south_texas: 'south_texas',
  central_coast: 'pacific_north',
  bay_area: 'pacific_north',
  north_coast: 'pacific_north',
  oregon: 'pacific_north',
  washington_coast: 'washington',
  puget_sound: 'washington',
}

export function zoneForArea(area: string | null | undefined): Zone | null {
  return (area && AREA_ZONE[area]) || null
}

/** The way to catch a bait named in a bait list ("Fiddler crabs",
 * "Clams and crab pieces" is clams): the bait named first. */
export function howToCatch(name: string): BaitMethodId | undefined {
  return BAIT_ORDER.map((id) => ({ id, at: name.search(BAIT_METHODS[id].matches) }))
    .filter(({ at }) => at >= 0)
    .sort((x, y) => x.at - y.at)[0]?.id
}

/** A bait's months in a zone, when the zone changes them. */
export function zoneMonths(id: BaitMethodId, zone: Zone | null): number[] | null {
  const months = zoneSeason(BAIT_METHODS[id], zone)?.months
  if (!months) return null
  return months === 'all' ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : months
}

function zoneSeason(method: BaitMethod, zone: Zone | null): { months: number[] | 'all'; season: string } | undefined {
  if (!zone) return undefined
  return method.zones?.[zone] ?? zoneSeason(method, ZONE_PARENT[zone] ?? null)
}

export function inSeason(method: BaitMethod, month: number, coast: Coast | null = null, zone: Zone | null = null) {
  const months = zoneSeason(method, zone)?.months ?? (coast && method.monthsByCoast?.[coast]) ?? method.months
  return months === 'all' || months.includes(month)
}

/** The season as people say it, for their part of the coast. */
export function seasonFor(method: BaitMethod, zone: Zone | null = null) {
  return zoneSeason(method, zone)?.season ?? method.season
}

/** The ways to catch the bait a forecast's fish want, here and now:
 * on this coast, in this month, best fit to where they fish first. */
export function baitToCatch(
  picks: { id: string; name: string; bait: string }[],
  { coast, month, places, zone = null }: { coast: Coast | null; month: number; places: Place[]; zone?: Zone | null },
): { method: BaitMethod; fish: string[] }[] {
  const shoreOnly = places.length > 0 && places.every((place) => SHORE.includes(place))
  return BAIT_ORDER.map((id) => BAIT_METHODS[id])
    .filter((method) => (coast ? method.coasts.includes(coast) : true) && inSeason(method, month, coast, zone))
    // A sabiki needs something to fish it from that a surf angler lacks.
    .filter((method) => !(shoreOnly && places.length && !method.places.some((place) => places.includes(place))))
    .map((method) => ({ method, fish: picks.filter((pick) => method.matches.test(pick.bait)).map((pick) => pick.name) }))
    .filter((entry) => entry.fish.length > 0)
    // Where they fish first, then guide order (squid, which nearly every
    // fish takes frozen, comes last).
    .sort((a, b) => fits(b.method, places) - fits(a.method, places) || BAIT_ORDER.indexOf(a.method.id) - BAIT_ORDER.indexOf(b.method.id))
}

/** Baits today's fish want that are found on this coast but not this
 * month ("Sand fleas: Apr–Nov"), so it's clear why they aren't offered. */
export function baitOutOfSeason(
  picks: { bait: string }[],
  { coast, month, zone = null }: { coast: Coast | null; month: number; zone?: Zone | null },
): BaitMethod[] {
  return BAIT_ORDER.map((id) => BAIT_METHODS[id]).filter(
    (method) =>
      (coast ? method.coasts.includes(coast) : true) &&
      !inSeason(method, month, coast, zone) &&
      method.id !== 'squid' &&
      picks.some((pick) => method.matches.test(pick.bait)),
  )
}

function fits(method: BaitMethod, places: Place[]) {
  return places.some((place) => method.places.includes(place)) ? 1 : 0
}

/** The *method*'s local rules that hold at the home spot: in its *state*,
 * this *month*, with the fish its state *closed* to keeping today. */
export function localNotes(
  method: BaitMethod,
  { state, month, closed }: { state: string | null; month: number; closed: ReadonlySet<string> },
): string[] {
  return (method.local ?? [])
    .filter(
      (note) =>
        (!note.closed || note.closed.some((id) => closed.has(id))) &&
        (!note.states || (state !== null && note.states.includes(state))) &&
        (!note.months || note.months.includes(month)) &&
        (note.closed || note.states || note.months),
    )
    .map((note) => note.text.replaceAll('{state}', STATE_NAME[state ?? ''] ?? state ?? 'this state'))
}

const STATE_NAME: Record<string, string> = {
  ME: 'Maine', NH: 'New Hampshire', MA: 'Massachusetts', RI: 'Rhode Island', CT: 'Connecticut', NY: 'New York',
  NJ: 'New Jersey', DE: 'Delaware', MD: 'Maryland', VA: 'Virginia', NC: 'North Carolina', SC: 'South Carolina',
  GA: 'Georgia', FL: 'Florida', AL: 'Alabama', MS: 'Mississippi', LA: 'Louisiana', TX: 'Texas', CA: 'California',
  OR: 'Oregon', WA: 'Washington', AK: 'Alaska', HI: 'Hawaii',
}
