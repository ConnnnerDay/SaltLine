import { Binoculars, Fish, FishingHook, MapPin, Ruler, Shrimp, type LucideIcon } from 'lucide-react'
import { Ripples, Sea } from './water'

/**
 * A marker buoy riding the swell beside a page's title, its sign showing
 * what the page is for, so the Spots, Guide and Catches pages don't all
 * open on the same bare heading. Wider screens only (phones keep the room
 * for the page itself); decorative.
 */
export type HeadArtKind = 'spots' | 'find' | 'fish' | 'rigs' | 'bait' | 'catches'

const SIGN: Record<HeadArtKind, LucideIcon> = {
  spots: MapPin,
  find: Binoculars,
  fish: Fish,
  rigs: FishingHook,
  bait: Shrimp,
  catches: Ruler,
}

export function HeadArt({ kind }: { kind: HeadArtKind }) {
  const Icon = SIGN[kind]
  return (
    <div
      aria-hidden="true"
      className="relative hidden h-24 w-56 shrink-0 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_22%,black_78%,transparent)] sm:block lg:h-28 lg:w-64"
    >
      <Sea height={44} className="absolute inset-x-0 bottom-0" />
      <svg viewBox="0 0 256 112" className="absolute inset-0 h-full w-full overflow-visible" fill="none">
        <Ripples cx={128} cy={86} rx={30} />
        <g className="float-bob">
          {/* The buoy: a round sign on a short mast over a float. */}
          <path d="M128 50v24" className="stroke-text-muted" strokeWidth="2" strokeLinecap="round" />
          <path d="M114 74h28l-4 12h-20z" className="fill-accent" />
          <path d="M116.7 82h22.6" className="stroke-bg/35" strokeWidth="2" />
          <circle cx="128" cy="32" r="19" className="fill-surface stroke-primary" strokeWidth="2" />
          <Icon x={117} y={21} width={22} height={22} className="text-primary" />
        </g>
      </svg>
    </div>
  )
}
