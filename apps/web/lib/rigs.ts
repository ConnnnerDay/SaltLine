/**
 * The terminal rigs the species catalogue recommends, as how-to content:
 * what each rig is, how to tie it, and how to fish it. Each species'
 * free-text `rig` (apps/api's guidance catalogue, e.g. "Fish finder rig
 * with steel leader") is matched to these by keyword (`rigsFor`), so the
 * "Rigs & tips" section can teach the rig once and list the species and
 * per-species hook/sinker under it. Diagrams: app/components/rig-diagram.tsx.
 */

export type RigId =
  | 'fish_finder'
  | 'hi_lo'
  | 'pompano'
  | 'knocker'
  | 'popping_cork'
  | 'float'
  | 'jig'
  | 'trolling'
  | 'drift'
  | 'sabiki'
  | 'deep_drop'
  | 'shark'
  | 'fly'

export type Rig = {
  id: RigId
  name: string
  /** One line: what it is and what it's for. */
  summary: string
  tie: string[]
  tips: string[]
  /** Main line and leader to spool and tie it with. */
  line: { main: string; leader: string }
}

export const RIGS: Record<RigId, Rig> = {
  fish_finder: {
    id: 'fish_finder',
    line: { main: '20–30 lb braid with a 40–50 lb shock leader', leader: '18–36 in of 20–30 lb fluorocarbon' },
    name: 'Fish-finder rig',
    summary:
      'A sliding sinker on the main line above a swivel and a long leader. A fish can pick up the bait and swim off without feeling the weight. With an egg sinker it is the Carolina rig.',
    tie: [
      'Put a sinker slide on the main line and clip a pyramid sinker to it, or slide on an egg sinker.',
      'Add a plastic bead so the sinker cannot chip the knot.',
      'Tie the main line to a barrel swivel with an improved clinch or Palomar knot.',
      'Tie 18–36 in of leader to the swivel. Use fluorocarbon for most fish and wire for bluefish.',
      'Finish with a circle hook, snelled or tied with a clinch knot.',
    ],
    tips: [
      'Cast past the breakers, let the sinker settle, then keep the line just snug.',
      'With a circle hook, do not jerk: when the rod loads up, reel steadily and the hook sets itself.',
      'Use a longer leader in calm, clear water and a shorter one in rough surf.',
      'Use the lightest sinker that holds bottom, and go heavier as the current picks up.',
    ],
  },
  hi_lo: {
    id: 'hi_lo',
    line: { main: '15–20 lb mono or braid', leader: '30–40 lb mono with two dropper loops' },
    name: 'Hi-lo (two-hook bottom) rig',
    summary:
      'Two short droppers, one above the other, with the sinker at the bottom. It puts two baits at two heights just off the bottom, the go-to for panfish.',
    tie: [
      'In about 3 ft of 30–40 lb mono, tie two dropper loops 12–18 in apart, or buy one made with three-way swivels.',
      'Tie a snap swivel at the top to clip onto the main line.',
      'Loop or snell a small hook (#4 to 1/0) onto each dropper.',
      'Tie a snap at the bottom for a pyramid or bank sinker.',
    ],
    tips: [
      'Use small pieces of bait. Spot, croaker and whiting have small mouths.',
      'Expect quick taps. Lift the rod smoothly rather than swinging hard.',
      'Fish the first trough and the edges of sandbars, where small fish feed.',
      'With two hooks, leave a hooked fish down for a few seconds and a second one may bite.',
    ],
  },
  pompano: {
    id: 'pompano',
    line: { main: '15–20 lb mono or braid', leader: '30–40 lb mono with two dropper loops and float beads' },
    name: 'Pompano rig',
    summary:
      'A hi-lo rig with a small foam float on each dropper. The floats lift the baits off the bottom, away from crabs, and the bright color draws strikes.',
    tie: [
      'Start with a two-dropper hi-lo rig.',
      'Thread a small orange or chartreuse float bead onto each dropper just above the hook.',
      'Use small, strong hooks (#1 to 1/0, Kahle or circle).',
      'Clip a 2–4 oz pyramid sinker to the bottom snap.',
    ],
    tips: [
      'Fish the near trough and the wash, where waves churn up sand fleas.',
      'Bait with sand fleas (mole crabs), clams or Fishbites.',
      'Rolling, sandy surf is pompano weather. Moving water beats slack water.',
      'Keep the rod in a sand spike with the line tight. Pompano hit hard and run.',
    ],
  },
  knocker: {
    id: 'knocker',
    line: { main: '30–50 lb braid', leader: '8–18 in of 30–50 lb fluorocarbon' },
    name: 'Knocker rig',
    summary:
      'An egg sinker that slides down the leader and rests on the hook eye. The bait stays pinned to structure, you feel every nibble, and it snags less than a separate sinker.',
    tie: [
      'Slide an egg sinker onto a short leader (8–18 in of fluorocarbon).',
      'Tie a strong, short-shank hook to the end, so the sinker sits against the eye.',
      'Join the leader to the main line with a barrel swivel or a double uni knot.',
    ],
    tips: [
      'Drop it straight down beside pilings, jetty rocks and bridge supports.',
      'Use the lightest sinker that reaches bottom in the current.',
      'Sheepshead and tautog nibble. Set the hook when you feel steady weight, not at the first tap.',
      'Fiddler crabs, clams and barnacle-crusted mussels are the classic baits.',
    ],
  },
  popping_cork: {
    id: 'popping_cork',
    line: { main: '15–20 lb braid', leader: '18–36 in of 15–20 lb fluorocarbon' },
    name: 'Popping-cork rig',
    summary:
      'A cork with clacking beads above a leader and a live shrimp or small jig. Popping the cork mimics feeding fish and pulls trout and reds in from a distance.',
    tie: [
      'Thread or clip a popping cork onto the main line.',
      'Tie a small swivel below it.',
      'Tie 18–36 in of fluorocarbon leader to the swivel. Set the length so the bait hangs just above the grass or bottom.',
      'Finish with a #1–1/0 hook (live shrimp) or a 1/8–1/4 oz jig head.',
    ],
    tips: [
      'Cast along grass edges, oyster bars and drop-offs.',
      'Snap the rod tip every few seconds to make the cork pop, then let it sit.',
      'When the cork ducks under, reel tight and sweep the rod. Do not wait.',
      'Moving tide and low light (dawn and dusk) are best.',
    ],
  },
  float: {
    id: 'float',
    line: { main: '15–30 lb mono or braid', leader: '12–24 in of wire or 30–50 lb fluorocarbon' },
    name: 'Float rig',
    summary:
      'A float suspends a live bait at the depth fish are feeding, then drifts it along the pier or current line. Leave off the float to free-line the bait.',
    tie: [
      'Put a bobber stop and a bead on the main line, then a slip float.',
      'Add a split shot or small egg sinker below the float to stand it upright.',
      'Tie on a swivel, then 12–24 in of leader. Use single-strand wire for Spanish mackerel and other toothy fish.',
      'Hook a live baitfish or shrimp lightly through the lips or back.',
    ],
    tips: [
      'Slide the bobber stop to set the depth; start shallow when fish are busting on top.',
      'Let the float drift with the current along the end of the pier.',
      'When it dives, reel tight before you lift. Do not yank it away from the fish.',
      'Free-line without a float when fish are right on the surface.',
    ],
  },
  jig: {
    id: 'jig',
    line: { main: '10–20 lb braid', leader: '2–3 ft of 15–30 lb fluorocarbon' },
    name: 'Jig',
    summary:
      'A weighted jig head with a soft plastic or swimbait body. Hopped along the bottom or jigged straight down over structure, it covers water fast.',
    tie: [
      'Tie the jig head to the leader with a loop knot (non-slip loop) so it swings freely.',
      'Thread the soft plastic straight onto the hook, with the point coming out of its back.',
      'Pick the lightest head that reaches bottom: 1/4 oz in shallow water, heavier in current or deep water.',
    ],
    tips: [
      'Cast, let it sink to the bottom, then lift the rod tip and let it fall back.',
      'Most bites come on the fall. Keep slack out of the line and watch it for a twitch.',
      'Over rock piles and reefs, drop it straight down and jig just off the bottom.',
      'Vary speed and color until the fish tell you what they want.',
    ],
  },
  trolling: {
    id: 'trolling',
    line: { main: '20–30 lb braid or mono', leader: '6–15 ft of 30–50 lb fluorocarbon, with a short wire bite leader for mackerel' },
    name: 'Trolling rig',
    summary:
      'A spoon, plug or rigged bait pulled behind a moving boat or kayak, held at depth by an inline trolling sinker or a planer. It covers miles of water to find scattered, moving fish: Spanish and king mackerel, bluefish, stripers.',
    tie: [
      'Tie the main line to one end of an inline trolling sinker (or a planer) with an improved clinch knot.',
      'Tie 6–15 ft of leader to the other end.',
      'Add 6–12 in of single-strand wire ahead of the lure for mackerel and bluefish (haywire twist).',
      'Finish with a trolling spoon or a diving plug, and let out line until it runs at the depth you want.',
    ],
    tips: [
      'Spoons and plugs: 3–6 knots. Live or dead bait: slow-troll at 1–3 knots.',
      'Troll in S-turns. The lure speeds up and rises on the outside of the turn and slows and sinks on the inside, and strikes often come in the turn.',
      'Follow birds, bait schools, tide lines and color changes.',
      'Set the drag light enough that a strike can’t pull the rod out of the holder.',
    ],
  },
  drift: {
    id: 'drift',
    line: { main: '15–20 lb braid', leader: '24–36 in of 20–30 lb fluorocarbon, plus a 6–12 in sinker dropper of lighter line' },
    name: 'Drift rig (three-way)',
    summary:
      'A three-way swivel with a short dropper to the sinker and a longer leader to the hook. The sinker ticks the bottom while the boat or kayak drifts, and the bait swims just above it. The classic flounder rig.',
    tie: [
      'Tie the main line to one eye of a three-way swivel.',
      'Tie 6–12 in of lighter line to the second eye and a bank sinker to that, so a snagged sinker breaks off and you keep the rest.',
      'Tie 24–36 in of leader to the third eye and a wide-gap hook or a bucktail jig to the end.',
      'Bait with a strip of squid or fish, or a live mud minnow.',
    ],
    tips: [
      'Use just enough weight to tick the bottom as you drift. Lift and drop it every few seconds.',
      'Drift with the wind or tide over channel edges, sloughs and drop-offs.',
      'When you feel weight, drop the rod tip and count to five before you reel tight. Flounder chew before they swallow.',
      'A drift sock slows the boat or kayak when wind and tide run fast.',
    ],
  },
  sabiki: {
    id: 'sabiki',
    line: { main: '10–20 lb mono or braid', leader: 'Bought pre-tied: 6 tiny hooks on short droppers' },
    name: 'Sabiki rig',
    summary:
      'A string of tiny flies on short droppers with a sinker at the bottom. Jigged gently, it catches live bait (cigar minnows, sardines, pinfish, menhaden) for the float, fish-finder and slow-troll rigs.',
    tie: [
      'Tie or clip the sabiki’s top swivel to the main line.',
      'Clip a 1–2 oz sinker to the snap at the bottom.',
      'Keep it on its card until it’s in the water. The little hooks tangle and grab everything.',
    ],
    tips: [
      'Drop it to where bait flickers around the pilings or shows on the fish finder, then jig a few inches at a time.',
      'Feel one fish, then wait a moment: the others often load up.',
      'Shake bait straight into the live well or bucket and handle it as little as possible.',
      'Use the smallest hooks the bait will take (size 6–10 for most).',
    ],
  },
  deep_drop: {
    id: 'deep_drop',
    line: { main: '65–100 lb braid, on an electric reel past about 500 ft', leader: '150–200 lb mono backbone with 100–150 lb droppers' },
    name: 'Deep-drop rig',
    summary:
      'Three to five circle hooks on dropper loops along a heavy mono backbone, a strobe light above them and a 2–5 lb sinker below, dropped to the bottom in 300–1,500 ft for tilefish, snowy grouper, barrelfish and rosefish.',
    tie: [
      'Tie a heavy swivel to the braid with a palomar, and the backbone to the swivel’s other eye.',
      'Tie three to five dropper loops about 2–3 ft apart down the backbone (or crimp on dropper swivels).',
      'Snell or crimp a 6/0–10/0 circle hook to each dropper, or loop it on through the dropper loop.',
      'Clip a deep-drop light just above the top hook, and a 2–5 lb sinker to a snap at the bottom with a lighter breakaway line so a snag costs only the lead.',
    ],
    tips: [
      'Bait every hook with squid or fish strips, and drop on the up-current side of the ledge or wreck so the drift carries you over it.',
      'Once the sinker hits, reel up a few turns and wait for steady thumps; let several fish hook up before you start up.',
      'Keep the line close to vertical: the more line out, the more the current bows it. Add weight if it won’t.',
      'Fish brought up from depth can’t swim back down: use a descending device to release any you can’t keep.',
    ],
  },
  shark: {
    id: 'shark',
    line: { main: '50–80 lb mono or braid on heavy conventional tackle', leader: '6–10 ft of 200–400 lb mono, then 2–4 ft of cable, crimped' },
    name: 'Shark rig',
    summary:
      'A fish-finder rig scaled up: a heavy sinker on a slide, a long heavy mono leader so the shark’s rough skin doesn’t cut it, and a cable bite section to a big circle hook with a fresh fish chunk.',
    tie: [
      'Slide a sinker slide (or a heavy spider or pyramid sinker on a slide) onto the main line, then tie on a 200 lb+ swivel.',
      'Crimp 6–10 ft of heavy mono to the swivel’s other eye, then crimp it to 2–4 ft of cable.',
      'Crimp a large non-offset circle hook (12/0–18/0) to the cable. Test every crimp with a hard pull.',
      'Bait it with a whole or half fish, or a big chunk of bonito, mackerel or mullet.',
    ],
    tips: [
      'Check the local rules before you go: hook types for sharks, and whether a beach or pier allows shark fishing, differ from place to place.',
      'Fish at night or dusk away from swimmers, and let the circle hook set itself: tighten up, don’t jerk.',
      'Keep big sharks in the water for the release, cut the leader close to the hook if you can’t reach it, and never drag one up a dry beach by the tail.',
      'Know the protected species (sand tiger, dusky and others can’t be kept): if in doubt, release it.',
    ],
  },
  fly: {
    id: 'fly',
    line: { main: 'Weight-forward floating fly line (sinking-tip for deeper water) on backing', leader: '9 ft tapered leader, then 2–3 ft of tippet' },
    name: 'Fly rig',
    summary:
      'A fly rod casts the weight of the line itself, not a lure: a thick fly line, a tapered leader that turns the fly over, and a light tippet tied to a fly that looks like a baitfish, shrimp or crab.',
    tie: [
      'Join the leader’s butt to the fly line, loop to loop: most fly lines come with a welded loop, and a surgeon’s loop makes one in the leader.',
      'Tie 2–3 ft of tippet to the end of the leader with a double uni. Add more as you change flies and it gets short.',
      'Tie the fly on: a loop knot lets a streamer or baitfish fly swim; a clinch knot is fine for small flies.',
      'For toothy fish, add a short piece of heavier bite tippet in front of the fly.',
    ],
    tips: [
      'Wind decides most fly days: cast with it behind or across you, and on the downwind side of a point or flat.',
      'Strip the fly back in short pulls with your line hand, and change the speed until something follows.',
      'Strip-set when a fish eats: pull the line with your hand, and only lift the rod once it’s tight.',
      'Sight-fishing a flat needs light, low wind and clear water; on cloudy or windy days, blind-cast edges and current seams instead.',
      'Rules on fly-only waters, hook types and barbs vary by water and season: check the local regulations.',
    ],
  },
}

// Keyword -> rig. The earliest match in a species' rig text is its main
// rig; later matches are alternatives ("Hi-lo rig or fish finder rig").
const KEYWORDS: [RegExp, RigId][] = [
  [/pompano rig/i, 'pompano'],
  [/sabiki/i, 'sabiki'],
  [/deep[- ]?drop|electric reel/i, 'deep_drop'],
  [/shark rig|cable leader/i, 'shark'],
  [/troll/i, 'trolling'],
  [/drift rig|three[- ]way|fluke rig/i, 'drift'],
  [/knocker/i, 'knocker'],
  [/popping[- ]cork/i, 'popping_cork'],
  [/hi-lo|dropper loop|double dropper/i, 'hi_lo'],
  [/fish ?finder|carolina|sliding (egg )?sinker|ulua setup/i, 'fish_finder'],
  [/float rig|under float|free-lined/i, 'float'],
  [/jig/i, 'jig'],
  [/\bfly (?:rod|rig|fishing)\b|\bon (?:a |the )?fly\b/i, 'fly'],
]

/** The rigs a species' rig text names, main rig first. */
export function rigsFor(rigText: string): RigId[] {
  const hits: { at: number; id: RigId }[] = []
  for (const [pattern, id] of KEYWORDS) {
    const match = pattern.exec(rigText)
    if (match && !hits.some((hit) => hit.id === id)) hits.push({ at: match.index, id })
  }
  return hits.sort((a, b) => a.at - b.at).map((hit) => hit.id)
}

// Fly patterns in a species' lure or rig text: a fish anglers take on a
// fly rod. A "shrimp fly rig" for rockfish is a bait rig of little flies
// on droppers, not fly fishing, so it doesn't count.
const FLY_PATTERNS =
  /\bclousers?\b|crazy charlie|merkin|deceiver|\bfly rod\b|\bon fly\b|fly fishing|fly patterns?|leech flies|sockeye flies|(?:crab|shrimp) flies(?! rig)/i

/** Whether a species is commonly taken on a fly, from its lure and rig
 * text. */
export function takesFly(text: string): boolean {
  return FLY_PATTERNS.test(text)
}

/** A species' rigs from its rig text, with the fly rig added last for a
 * fish taken on a fly when the angler fly fishes. */
export function rigsForFish(rigText: string, lureText: string | null | undefined, flyAngler: boolean): RigId[] {
  const rigs = rigsFor(rigText)
  if (flyAngler && !rigs.includes('fly') && takesFly(`${lureText ?? ''} ${rigText}`)) rigs.push('fly')
  return rigs
}

/** The rigs in the order the Rigs & knots guide lists them: bottom rigs,
 * then floats, lures and trolling, then catching bait. */
export const RIG_ORDER: RigId[] = [
  'fish_finder',
  'hi_lo',
  'pompano',
  'knocker',
  'drift',
  'deep_drop',
  'shark',
  'float',
  'popping_cork',
  'jig',
  'trolling',
  'fly',
  'sabiki',
]

/** A rig's page: /fish/rigs/fish-finder. */
export function rigHref(id: RigId) {
  return `/fish/rigs/${id.replace(/_/g, '-')}`
}

/** The id of a rig's folded entry in the forecast's "Rigs & tips"
 * (app/components/rig-jump.tsx opens it). */
export function rigAnchor(id: RigId) {
  return `rig-${id}`
}

/** The rig a page's slug names, or null for anything else. */
export function rigFromSlug(slug: string): RigId | null {
  const id = slug.replace(/-/g, '_')
  return Object.hasOwn(RIGS, id) ? (id as RigId) : null
}

/** Hooks on each rig as drawn: a hi-lo and a pompano rig carry two, a
 * sabiki six or more, a deep-drop rig three. */
export const RIG_HOOKS: Record<RigId, number> = {
  fish_finder: 1,
  hi_lo: 2,
  pompano: 2,
  knocker: 1,
  drift: 1,
  deep_drop: 3,
  shark: 1,
  float: 1,
  popping_cork: 1,
  jig: 1,
  trolling: 1,
  sabiki: 6,
  fly: 1,
}

/** Rigs that can be cut down to fewer hooks and still work. */
const CUT_DOWN = new Set<RigId>(['sabiki', 'deep_drop'])
/** Rigs fished without natural bait, which a bait-only limit leaves alone
 * (a sabiki is fished bare). */
const NO_BAIT = new Set<RigId>(['jig', 'trolling', 'sabiki', 'fly'])

/** A spot's hook limit for a fish (apps/api `max_hooks`): Florida's one
 * hook with natural bait for redfish and pompano, Alaska's two. */
export type HookLimit = { max: number | null; baitOnly: boolean }

/** Whether *id* can be fished under *limit*: as drawn, or cut down. */
export function rigAllowed(id: RigId, limit: HookLimit | null | undefined): boolean {
  if (!limit || limit.max === null) return true
  if (limit.baitOnly && NO_BAIT.has(id)) return true
  return RIG_HOOKS[id] <= limit.max || CUT_DOWN.has(id)
}

/** "Cut it down to 2 hooks": for a rig that's allowed only cut down. */
export function cutDownNote(id: RigId, limit: HookLimit | null | undefined): string | null {
  if (!limit || limit.max === null || !CUT_DOWN.has(id) || RIG_HOOKS[id] <= limit.max) return null
  if (limit.baitOnly && NO_BAIT.has(id)) return null
  return `Local rule: no more than ${limit.max === 1 ? 'one hook' : `${limit.max} hooks`} on a line here. Cut the ${id === 'sabiki' ? 'sabiki' : 'rig'} down to fit.`
}

/** The limit on every line at a spot (not just with bait for some fish),
 * from its fish: Alaska's two hooks, San Francisco Bay's three. */
export function lineLimitAt(picks: { max_hooks?: number | null; max_hooks_bait_only?: boolean }[]): HookLimit | null {
  const limits = picks
    .filter((pick) => typeof pick.max_hooks === 'number' && !pick.max_hooks_bait_only)
    .map((pick) => pick.max_hooks as number)
  return limits.length ? { max: Math.min(...limits), baitOnly: false } : null
}

/** A fish's sinker line as it reads on a page: the catalogue writes "None"
 * (or "None to split shot") for a fish fished with no lead. */
export function sinkerText(sinker: string | null | undefined): string {
  return (sinker ?? '').trim().replace(/^None\b/, 'No weight')
}
