/**
 * What a bait is, for the pop-up behind every bait name (app/components/
 * bait-term.tsx): a plain description, and for natural baits how to get
 * your own. `kind` decides what else the pop-up shows:
 * - `natural`: caught or gathered. How to get your own, plus where to buy.
 * - `shop`: bought (frozen, salted or cut). Where to buy only.
 * - `lure`: artificial. Just what it is; anglers already carry these.
 * - `pantry`: from the kitchen or grocery store (bread, corn, chicken
 *   liver). Just what it is and how to use it.
 *
 * `art` names the drawing (app/components/bait-portrait.tsx). Entries are
 * checked in order, so specific ones ("ghost shrimp") come before general
 * ones ("shrimp").
 */
export type BaitKind = 'natural' | 'shop' | 'lure' | 'pantry'

export type BaitArtId =
  | 'shrimp'
  | 'ghost-shrimp'
  | 'sand-flea'
  | 'fiddler'
  | 'blue-crab'
  | 'rock-crab'
  | 'eel'
  | 'ghost-crab'
  | 'worm'
  | 'clam'
  | 'squid'
  | 'octopus'
  | 'baitfish'
  | 'cut'
  | 'limu'
  | 'lure'

export type BaitInfo = {
  id: string
  name: string
  kind: BaitKind
  /** No drawing for a few (bread, crickets): the pop-up skips it. */
  art?: BaitArtId
  /** What it is, in a sentence or two. */
  what: string
  /** Natural baits: how to catch or gather your own. */
  getYourOwn?: string[]
  /** Keeping it fresh or alive. */
  keep?: string
  /** A rule to check before gathering (licenses, closures). */
  rules?: string
}

type Entry = BaitInfo & { match: RegExp }

const ENTRIES: Entry[] = [
  {
    id: 'fishbites',
    match: /fishbites|artificial strips?|gulp/i,
    name: 'Scented artificial bait',
    kind: 'lure',
    art: 'lure',
    what: 'Strips or soft baits soaked in scent (Fishbites, Gulp!). They stay on the hook longer than real bait and keep for months in the tackle box.',
  },
  {
    id: 'lure',
    match: /\bjigs?\b|\bdarts?\b|\bplugs?\b|feathers?|\bspoons?\b|soft plastics?|\blures?\b|sabiki|swimbaits?|poppers?|spreader bars?|bucktails?/i,
    name: 'Lures',
    kind: 'lure',
    art: 'lure',
    what: 'Artificial baits you cast or troll and work so they move like prey: jigs, darts, spoons, plugs, feathers and soft plastics. Fished on the same line as bait, no refrigerator needed.',
  },
  {
    id: 'pantry',
    match: /bread|dough|\bcorn\b|\bpeas\b|chicken liver|oatmeal|\brice\b/i,
    name: 'Bread, dough and kitchen baits',
    kind: 'pantry',
    what: 'Bread, dough balls, corn, peas and chicken liver from the grocery store. Bread and dough catch mullet and other plant eaters on a tiny hook; chicken liver is a classic catfish bait in brackish water. Pinch it firmly onto the hook so it stays on the cast.',
  },
  {
    id: 'nightcrawler',
    match: /nightcrawlers?|earthworms?/i,
    name: 'Nightcrawlers',
    kind: 'shop',
    art: 'worm',
    what: 'Big earthworms, the classic freshwater bait. In brackish rivers and creeks they catch catfish, white perch and other fish that move between fresh and salt water.',
    keep: 'Keep them in their bedding in a cool place, out of the sun. Never in water.',
  },
  {
    id: 'cricket',
    match: /crickets?/i,
    name: 'Crickets',
    kind: 'shop',
    what: 'Live crickets, a freshwater bait that works in brackish water for panfish and perch. Hook them once through the collar behind the head so they stay lively.',
    keep: 'Keep them in a vented cricket tube or box, out of the sun.',
  },
  {
    id: 'chum',
    match: /\bchum\b/i,
    name: 'Chum',
    kind: 'shop',
    art: 'cut',
    what: 'Ground-up oily fish, usually sold as frozen blocks. It is not a hook bait: put it in a mesh chum bag hung in the water to build a scent slick that pulls fish to you.',
    keep: 'Frozen until you use it. It thaws slowly in the bag, which is the point.',
  },
  {
    id: 'urchin',
    match: /sea urchins?|\burchins?\b/i,
    name: 'Sea urchins',
    kind: 'natural',
    what: 'Spiny urchins from rocky bottoms. Cracked open, the soft insides are a top bait for sheepshead and other fish with crushing teeth.',
    getYourOwn: ['Pick them off rocks and jetty boulders at low tide with gloves; the spines are sharp.'],
    rules: 'Check your state’s rules before you take urchins: limits and protected kinds depend on where you are.',
  },
  {
    id: 'eel',
    match: /\beels?\b(?<!sand eels?)/i,
    name: 'Live eels',
    kind: 'natural',
    art: 'eel',
    what: 'American eels, the classic night bait for big striped bass and a favorite for cobia. Tough, slimy and hard to kill, they swim on the hook for a long time.',
    getYourOwn: ['Set a baited eel pot in a creek or marsh overnight.'],
    keep: 'Keep them cool and damp (a cooler with ice under a wet towel slows them down) rather than in a bucket of water.',
    rules: 'Check your state’s size and bag limits for eels, and whether your pot needs a license.',
  },
  {
    id: 'ghost-shrimp',
    match: /ghost shrimp|mud shrimp|sand shrimp|yabb/i,
    name: 'Ghost shrimp',
    kind: 'natural',
    art: 'ghost-shrimp',
    what: 'Pale, soft-shelled shrimp that live in burrows in sand and mud flats. Look for the small holes they leave on the flat at low tide. Surf perch, corbina and croakers love them.',
    getYourOwn: [
      'Go at low tide to a sand or mud flat with lots of small, round burrow holes.',
      'Push a bait pump (yabby pump) over a hole, pull up, and empty the sand onto the flat.',
      'Pick out the shrimp before they dig back in.',
    ],
    keep: 'Keep them in a bucket with a little seawater, out of the sun. They last a day or two cool.',
  },
  {
    id: 'opae',
    match: /ʻ?opae/i,
    name: 'ʻŌpae (small shrimp)',
    kind: 'natural',
    art: 'shrimp',
    what: 'Small shrimp from Hawaiian tide pools, seaweed and harbor rocks, used whole on small hooks for papio, ʻoʻio and reef fish.',
    getYourOwn: ['At low tide, work a small dip net along tide pool edges, seaweed and harbor rocks.'],
    keep: 'Keep them in a bucket of water from where you caught them, shaded.',
    rules: 'Some native ʻōpae are protected. Check Hawaii DLNR rules before you net them.',
  },
  {
    id: 'shrimp',
    match: /shrimp/i,
    name: 'Shrimp',
    kind: 'natural',
    art: 'shrimp',
    what: 'The most widely used inshore bait: almost everything eats a shrimp. Live shrimp kick and draw strikes; dead or frozen pieces work on the bottom.',
    getYourOwn: [
      'Throw a cast net in shallow creeks, marsh edges and along docks, especially on a falling tide.',
      'At night, shrimp gather under dock lights, where you can scoop them with a long dip net.',
    ],
    keep: 'Live: an aerated bucket of seawater, changed often, kept cool and shaded. Dead: on ice, not in the water melt.',
    rules: 'Check your state’s rules for cast-netting shrimp: limits, net size and licenses depend on where you are.',
  },
  {
    id: 'sand-flea',
    match: /sand fleas?|mole crabs?|sand crabs?/i,
    name: 'Sand fleas (mole crabs)',
    kind: 'natural',
    art: 'sand-flea',
    what: 'Small, egg-shaped crabs that bury themselves in the wet sand where waves wash up. The top surf bait for pompano, whiting, redfish, sheepshead and surf perch. Females with orange eggs work best.',
    getYourOwn: [
      'Walk the wet sand as a wave pulls back and look for little V-shaped ripples where their antennae stick up.',
      'Scoop under them with a sand flea rake (a wire-mesh basket on a pole) or dig fast with your hands.',
      'Shake the sand out and pick them up. The best spots are where waves wash up on a sandy beach.',
    ],
    keep: 'Keep them in a bucket with a little damp sand, not under water, out of the sun. They stay alive for a day or so.',
  },
  {
    id: 'fiddler',
    match: /fiddler/i,
    name: 'Fiddler crabs',
    kind: 'natural',
    art: 'fiddler',
    what: 'Small marsh crabs; the males have one oversized claw. The go-to bait for sheepshead and black drum around pilings and rocks.',
    getYourOwn: [
      'Go to a marsh mud flat or sandy bank at low tide, where hundreds of them come out of their burrows.',
      'Herd them toward a bucket or a bottle sunk to its rim in the mud, or grab them by hand. Wear boots.',
    ],
    keep: 'Keep them in a bucket with a damp rag or some marsh grass, not water, with the lid on. They live for days.',
  },
  {
    id: 'blue-crab',
    match: /blue crabs?|live crabs?|crab pieces|\bcrabs?\b/i,
    name: 'Blue crab',
    kind: 'natural',
    art: 'blue-crab',
    what: 'Fished whole and small (quarter-sized) for redfish, cobia and tarpon, or cut in halves and quarters for big drum and sheepshead.',
    getYourOwn: [
      'Tie a chicken neck to a string, lower it off a dock or pier, and pull it up slowly. Scoop the crab with a dip net before it lets go.',
      'Or set a crab trap or ring net where it is allowed.',
    ],
    keep: 'Keep them alive in a cooler with a damp towel, not in water.',
    rules: 'Check your state’s crab rules before you keep any: size limits, egg-bearing (sponge) females and trap licenses depend on where you are.',
  },
  {
    id: 'worm',
    match: /worms?/i,
    name: 'Bloodworms and sandworms',
    kind: 'natural',
    art: 'worm',
    what: 'Marine worms dug from tidal mud flats. Bloodworms bite with a small set of jaws, so handle them by the body. Striped bass, croakers, spot, kingfish and flounder all take them.',
    getYourOwn: [
      'At low tide, dig a mud flat with a clam rake or garden fork where you see small holes and worm castings.',
      'Turn the mud over and pick the worms out by hand.',
    ],
    keep: 'Keep them in the paper or seaweed they come in, cool (a cooler, not on direct ice), not wet. They last several days.',
    rules: 'Check your state’s rules before you dig worms. Many anglers simply buy them.',
  },
  {
    id: 'clam',
    match: /clams?|mussels?/i,
    name: 'Clams and mussels',
    kind: 'natural',
    art: 'clam',
    what: 'Shellfish opened and fished as soft meat on the bottom. Black drum, sheepshead, tautog, striped bass and surf perch love them.',
    getYourOwn: [
      'Dig clams in sand or mud at low tide (look for small holes, or feel for them with your feet in shallow water).',
      'Pull mussels off rocks and pilings at low tide.',
      'Crack the shell and use the meat. Tie it on with bait thread so it stays put.',
    ],
    keep: 'Keep them in a cooler, not in fresh water. Opened meat should go on ice.',
    rules: 'Check your state’s shellfish rules and the beach’s status before you dig: licenses and closures for pollution or red tide depend on where you are.',
  },
  {
    id: 'squid',
    match: /squid|\bika\b/i,
    name: 'Squid',
    kind: 'shop',
    art: 'squid',
    what: 'Tough, white, scented meat that stays on the hook. Sold frozen in boxes; fished whole for bigger fish or cut into strips.',
    keep: 'Keep it frozen until the trip, then on ice. Refreezing makes it mushy.',
  },
  {
    id: 'octopus',
    match: /tako|octopus/i,
    name: 'Tako (octopus)',
    kind: 'shop',
    art: 'octopus',
    what: 'Octopus, used in cut pieces for reef fish and ulua in Hawaii. Very tough on the hook.',
    keep: 'On ice, or frozen between trips.',
  },
  {
    id: 'limu',
    match: /limu|seaweed/i,
    name: 'Limu (seaweed)',
    kind: 'natural',
    art: 'limu',
    what: 'Seaweed, the natural food of plant-eating fish like nenue (rudderfish) and kala. Fished in a small wad on a little hook.',
    getYourOwn: ['Gather a small handful from rocks in the shallows, taking only what you need.'],
    rules: 'Hawaii limits limu gathering in some places and for some kinds. Check DLNR rules.',
  },
  {
    id: 'cut',
    match: /\bcut\b|\bstrips?\b|\bchunks?\b|\bbelly\b|\bsteaks?\b|\bfillets?\b|\bpieces?\b/i,
    name: 'Cut bait',
    kind: 'shop',
    art: 'cut',
    what: 'Pieces of oily fish (mullet, menhaden, mackerel, bluefish, spot) cut into chunks or strips. Blood and oil leave a scent trail for sharks, bluefish, drum and catfish. You can also cut your own from baitfish you catch.',
    keep: 'Fresh is best: keep it on ice and cut it as you go. Frozen works in a pinch.',
  },
  {
    id: 'grunion',
    match: /grunion/i,
    name: 'Grunion',
    kind: 'natural',
    art: 'baitfish',
    what: 'Small silver fish that come all the way up California beaches on spring and summer night tides to spawn in the sand.',
    getYourOwn: ['During a run, grab them by hand on the sand as the wave pulls back.'],
    rules: 'California allows hand-catching only, needs a fishing license, and closes some months. Check CDFW grunion rules first.',
  },
  {
    id: 'mullet',
    match: /mullet/i,
    name: 'Mullet',
    kind: 'natural',
    art: 'baitfish',
    what: 'A schooling fish you see flipping along beaches and creeks. Small "finger mullet" are top live bait for flounder, redfish and snook; bigger ones are cut for chunk bait.',
    getYourOwn: [
      'Throw a cast net over a school moving along the beach, inlet or creek edge. They run thick in fall.',
    ],
    keep: 'Live: an aerated bucket or bait well, not crowded. Dead: on ice for cut bait.',
  },
  {
    id: 'menhaden',
    match: /menhaden|pogy|pogies|bunker/i,
    name: 'Menhaden (bunker, pogies)',
    kind: 'natural',
    art: 'baitfish',
    what: 'Oily, schooling baitfish; the oil makes a strong scent trail. Live for cobia, kingfish, tarpon and striped bass; cut into chunks for drum, sharks and blues.',
    getYourOwn: ['Throw a cast net over a school "flipping" on the surface, or snag one with a weighted treble hook.'],
    keep: 'They need lots of fresh, aerated water to stay alive. Cut bait goes on ice.',
  },
  {
    id: 'baitfish',
    match: /anchov|sardine|silverside|minnow|threadfin|runner|opelu|halalu|ʻ?oama|herring|pinfish|killifish|mackerel|ballyhoo|bait ?fish|sand lance|sand eels?|bluefish|bonito|\bshad\b|smelt|bluegill|small fish|live fish|whole (small )?fish|fresh whole fish/i,
    name: 'Small baitfish',
    kind: 'natural',
    art: 'baitfish',
    what: 'Small schooling fish (anchovies, sardines, minnows, cigar minnows, threadfin, blue runners, ʻoama, halalu and more) fished live, dead or as cut bait. Live ones swimming on the hook draw strikes from most game fish.',
    getYourOwn: [
      'Use a sabiki rig (a string of tiny feathered hooks) around piers, buoys and bait schools.',
      'Or throw a cast net over a school, or set a minnow trap in a creek.',
    ],
    keep: 'Live: an aerated bucket of seawater, kept cool, not crowded. Dead: on ice.',
  },
]

/** The bait a phrase names ("Live sand fleas", "cut mullet"), or null. */
export function baitInfoFor(phrase: string): BaitInfo | null {
  // The name outside any brackets decides ("Menhaden (live or cut)" is
  // menhaden, not cut bait); the brackets are a fallback ("Cut bait
  // (spot/croaker)" still finds cut bait by its own name first).
  const bare = phrase.replace(/\s*\([^)]*\)/g, '').trim()
  const entry =
    (bare && ENTRIES.find((candidate) => candidate.match.test(bare))) ||
    ENTRIES.find((candidate) => candidate.match.test(phrase))
  if (!entry) return null
  const { match: _match, ...info } = entry
  return info
}

/** Splits a bait line into its baits and the words between them
 * ("Clams and crab pieces" -> "Clams", " and ", "crab pieces"). */
// ", or" / ", and" join as one separator (else "or live blue runner"
// would be one bait name), and a spaced dash splits a heading from its
// list ("Large rigged baits — whole mackerel").
const BAIT_SPLIT = /(\s*[,;/]\s*(?:(?:or|and|plus)\s+)?|\s+(?:or|and|plus)\s+|\s+[—–]\s+)/i

/** A bait line as alternating [bait, separator, bait, ...] pieces. A
 * comma or "and" inside brackets doesn't split ("Live crabs (blue crab,
 * fiddler)" stays one bait). */
export function splitBaitLine(line: string): string[] {
  const raw = line.split(BAIT_SPLIT)
  const out: string[] = []
  for (let i = 0; i < raw.length; i += 2) {
    const piece = raw[i]
    const prev = out.length ? out[out.length - 1] : null
    const depth = prev === null ? 0 : (prev.match(/\(/g) ?? []).length - (prev.match(/\)/g) ?? []).length
    // Inside brackets, or a bare "Live" / "Fresh" before "or frozen
    // anchovy": keep it with the bait it belongs to.
    const bareState = prev !== null && /^\s*(live|fresh|frozen|dead|whole)\s*$/i.test(prev)
    if (prev !== null && (depth > 0 || bareState)) out[out.length - 1] = prev + raw[i - 1] + piece
    else {
      if (i > 0) out.push(raw[i - 1])
      out.push(piece)
    }
  }
  return out
}

/** The first bait a line names, for its picture ("Clams and crab
 * pieces" -> clams). */
export function firstBaitIn(line: string): BaitInfo | null {
  for (const part of splitBaitLine(line)) {
    const info = baitInfoFor(part)
    if (info) return info
  }
  return null
}
