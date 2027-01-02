import {
  Anchor,
  ArrowDownUp,
  Feather,
  Fish,
  FishSymbol,
  FishingHook,
  FishingRod,
  MoonStar,
  ShipWheel,
  Shrimp,
  Slice,
  Sprout,
  Sun,
  SunDim,
  Sunrise,
  Sunset,
  Trophy,
  Weight,
  Wind,
  type LucideIcon,
} from 'lucide-react'

/**
 * Pictograms for the fishing profile's choices (how you fish, when, what
 * with). Lucide's icon set, so every one shares a grid and stroke with
 * the rest of the site's icons; the float is the one it lacks, drawn to
 * match.
 */
const METHODS: Record<string, LucideIcon> = {
  bottom: Weight,
  casting: FishingRod,
  fly: Feather,
  jigging: ArrowDownUp,
  trolling: ShipWheel,
  drifting: Wind,
  bait: Shrimp,
}

const TIMES: Record<string, LucideIcon> = {
  dawn: Sunrise,
  morning: SunDim,
  afternoon: Sun,
  evening: Sunset,
  night: MoonStar,
}

const GEAR: Record<'lures' | 'live' | 'cut', LucideIcon> = {
  lures: FishingHook,
  live: Fish,
  cut: Slice,
}

const LEVELS: LucideIcon[] = [Sprout, Anchor, Trophy]

/** A float riding the surface: line in at the top, stem below. */
function FloatIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 2v4" />
      <circle cx="12" cy="11" r="5" />
      <path d="M7 11h10" />
      <path d="M12 16v3" />
      <path d="M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" />
    </svg>
  )
}

export function MethodIcon({ method, className }: { method: string; className?: string }) {
  if (method === 'float') return <FloatIcon className={className} />
  const Icon = METHODS[method]
  return Icon ? <Icon aria-hidden="true" className={className} /> : null
}

/** The profile has photos of each group's fish where there's room; this
 * stands in where there isn't. */
export function TargetIcon({ className }: { group: string; className?: string }) {
  return <FishSymbol aria-hidden="true" className={className} />
}

export function TimeIcon({ time, className }: { time: string; className?: string }) {
  const Icon = TIMES[time]
  return Icon ? <Icon aria-hidden="true" className={className} /> : null
}

export function GearIcon({ gear, className }: { gear: 'lures' | 'live' | 'cut'; className?: string }) {
  const Icon = GEAR[gear]
  return <Icon aria-hidden="true" className={className} />
}

/** Just starting, knows the basics, experienced. */
export function LevelIcon({ level, className }: { level: number; className?: string }) {
  const Icon = LEVELS[Math.min(Math.max(level, 1), LEVELS.length) - 1]
  return <Icon aria-hidden="true" className={className} />
}
