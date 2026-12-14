/** Fishing-profile choices shared by the setup wizard (app/onboarding)
 * and the Preferences page. Values match apps/api's preference enums. */

export type Gear = 'yes' | 'sometimes' | 'no'

export const FISHING_TYPES: { value: string; label: string }[] = [
  { value: 'surf', label: 'Surf' },
  { value: 'pier', label: 'Pier' },
  { value: 'jetty', label: 'Jetty' },
  { value: 'bridge', label: 'Bridge' },
  { value: 'dock', label: 'Dock, seawall or bank' },
  { value: 'wade', label: 'Wade' },
  { value: 'kayak', label: 'Kayak' },
  { value: 'inshore', label: 'Inshore boat' },
]

/** How someone fishes once they're there (apps/api FishingMethod): picks
 * the rigs and knots they're shown (lib/rig-fit.ts). */
export const FISHING_METHODS: { value: string; label: string; hint: string }[] = [
  { value: 'bottom', label: 'Bait on the bottom', hint: 'Sinker down, wait for the bite' },
  { value: 'float', label: 'Under a float', hint: 'Or live-lining bait' },
  { value: 'casting', label: 'Casting lures', hint: 'Plugs, spoons, soft plastics' },
  { value: 'fly', label: 'Fly fishing', hint: 'Streamers and crab or shrimp flies on a fly rod' },
  { value: 'jigging', label: 'Jigging', hint: 'Hopped or straight down' },
  { value: 'trolling', label: 'Trolling', hint: 'Pulling lures or bait behind a moving boat or kayak' },
  { value: 'drifting', label: 'Drifting', hint: 'Letting the wind or tide move the boat over fish' },
  { value: 'bait', label: 'Catching my own bait', hint: 'Sabiki rigs for cigar minnows, pinfish, menhaden' },
]

/** The original app's condition-tolerance presets, as comfort limits. */
export const COMFORT_PRESETS = [
  { value: 'calm', label: 'Calm days only', wind: 10, surf: 2 },
  { value: 'moderate', label: 'Some chop is fine', wind: 15, surf: 4 },
  { value: 'rough', label: "I'll fish rough water", wind: 25, surf: 7 },
] as const

/** The original profile's "What are you mostly fishing for?" groups. */
export const TARGET_GROUPS: { value: string; label: string; examples: string }[] = [
  { value: 'bottom', label: 'Bottom fish', examples: 'drum, whiting, flounder, pompano' },
  { value: 'inshore_slam', label: 'Inshore slam', examples: 'red drum, trout, flounder, snook' },
  { value: 'pelagic', label: 'Fast movers', examples: 'bluefish, mackerel, jacks' },
  { value: 'structure', label: 'Structure fish', examples: 'sheepshead, tautog, black sea bass' },
  { value: 'gamefish', label: 'Big gamefish', examples: 'snook, ulua, sharks' },
  { value: 'flatfish', label: 'Flatfish', examples: 'flounder, halibut, sole, sanddabs' },
  { value: 'salmon', label: 'Salmon & steelhead', examples: 'chinook, coho, sockeye, steelhead' },
  { value: 'rockfish', label: 'Rockfish & lingcod', examples: 'Pacific rockfish, lingcod, cabezon, greenling' },
]

// The groups most anglers on each coast fish for, first. The rest keep
// their order after them: nothing is hidden, an Atlantic angler can still
// pick salmon.
const COAST_FIRST: Record<string, string[]> = {
  pacific: ['salmon', 'rockfish', 'flatfish', 'bottom'],
  alaska: ['salmon', 'rockfish', 'flatfish'],
  hawaii: ['gamefish', 'pelagic', 'structure'],
}

/** "What are you fishing for?" in the order that fits the home spot's
 * coast (`coastFor` in lib/bait-catching.ts); the usual order without one. */
export function targetGroupsFor(coast: string | null) {
  const first = (coast && COAST_FIRST[coast]) || []
  const rank = (value: string) => (first.includes(value) ? first.indexOf(value) : first.length)
  return [...TARGET_GROUPS].sort((a, b) => rank(a.value) - rank(b.value))
}

/** Three fish to picture for each group, from its examples (catalogue
 * ids in lib/species-photos.json). */
export const TARGET_GROUP_FISH: Record<string, { id: string; name: string }[]> = {
  bottom: [
    { id: 'black-drum', name: 'Black drum' },
    { id: 'whiting-sea-mullet', name: 'Whiting' },
    { id: 'pompano', name: 'Pompano' },
  ],
  inshore_slam: [
    { id: 'red-drum', name: 'Red drum' },
    { id: 'speckled-trout', name: 'Speckled trout' },
    { id: 'snook', name: 'Snook' },
  ],
  pelagic: [
    { id: 'bluefish', name: 'Bluefish' },
    { id: 'spanish-mackerel', name: 'Spanish mackerel' },
    { id: 'jack-crevalle', name: 'Jack crevalle' },
  ],
  structure: [
    { id: 'sheepshead', name: 'Sheepshead' },
    { id: 'tautog', name: 'Tautog' },
    { id: 'black-sea-bass', name: 'Black sea bass' },
  ],
  gamefish: [
    { id: 'snook', name: 'Snook' },
    { id: 'ulua-giant-trevally', name: 'Ulua (giant trevally)' },
    { id: 'blacktip-shark', name: 'Blacktip shark' },
  ],
  flatfish: [
    { id: 'flounder', name: 'Summer flounder' },
    { id: 'california-halibut', name: 'California halibut' },
    { id: 'starry-flounder', name: 'Starry flounder' },
  ],
  salmon: [
    { id: 'chinook-salmon', name: 'Chinook salmon' },
    { id: 'coho-salmon', name: 'Coho salmon' },
    { id: 'steelhead-trout-sea-run-rainbow', name: 'Steelhead' },
  ],
  rockfish: [
    { id: 'black-rockfish', name: 'Black rockfish' },
    { id: 'lingcod', name: 'Lingcod' },
    { id: 'cabezon', name: 'Cabezon' },
  ],
}

export type GroupPhoto = { id: string; name: string; src: string; credit: string; license: string; source_url: string }

export const FISHING_TIMES: { value: string; label: string }[] = [
  { value: 'dawn', label: 'Dawn' },
  { value: 'morning', label: 'Morning' },
  { value: 'afternoon', label: 'Afternoon' },
  { value: 'evening', label: 'Evening' },
  { value: 'night', label: 'Night' },
]

export const TIDE_PREFERENCES: { value: string; label: string }[] = [
  { value: 'incoming', label: 'Incoming' },
  { value: 'outgoing', label: 'Outgoing' },
  { value: 'high', label: 'High' },
  { value: 'low', label: 'Low' },
  { value: 'moving', label: 'Any moving water' },
]

/** What each level changes. "Just starting out" changes the most
 * (rig-fit's knot order, personalize's beginner tip and rough-day
 * markdown, bait-fit's cast-net steps, the fish page's handling pictures). */
export const EXPERIENCE = [
  {
    value: 'beginner',
    label: 'Just starting out',
    detail:
      'Easiest knots first, a starter tip in "Pack for today", cast-net steps, extra pictures for handling fish, and a rougher day (20 kt wind, big surf) rated a little lower unless you set your own limits.',
  },
  {
    value: 'intermediate',
    label: 'I know the basics',
    detail: 'Rigs and knots for how you fish, with the tying steps open and no beginner extras.',
  },
  {
    value: 'experienced',
    label: 'Experienced',
    detail: 'Today’s hook and sinker sizes right on each rig, and tying steps folded away until you open them.',
  },
] as const

/** Whether they keep fish to eat: fish commonly kept to eat move up
 * "What's biting" for a keeper; catch and release gets release tips.
 * What may be kept, and how many, is always the rules' to say. */
export const KEEP_FISH = [
  { value: 'keep', label: 'Usually keep some to eat' },
  { value: 'sometimes', label: 'Sometimes' },
  { value: 'release', label: 'Release almost everything' },
] as const

/** The heaviest rod and line they usually bring. Fish usually fished with
 * heavier gear move down "What's biting", and Pack for today says when the
 * day's sinker is more than that rod casts well. */
export const TACKLE = [
  { value: 'light', label: 'Light', detail: 'About 6–12 lb line, light spinning rod' },
  { value: 'medium', label: 'Medium', detail: 'About 12–20 lb line, 7–9 ft rod' },
  { value: 'heavy', label: 'Heavy', detail: '20 lb and up: surf, pier or boat rods' },
] as const
