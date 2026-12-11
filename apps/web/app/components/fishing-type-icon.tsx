/** A small picture for each place someone fishes from (lib/profile-options
 * FISHING_TYPES), drawn on the same waterline so a row of them reads as
 * one set. Decorative: the chip's label says what it is. */

const WATER = 'M1 19c2.5-1.6 4.5-1.6 7 0s4.5 1.6 7 0 4.5-1.6 7 0 4.5 1.6 7 0'

const SCENES: Record<string, React.ReactNode> = {
  // A rod in a sand spike, line out to a breaking wave.
  surf: (
    <>
      <path d="M1 21h12" />
      <path d="M5 21 13 6" />
      <path d="M13 6c4 2 7 6 9 11" strokeDasharray="1.5 1.5" />
      <path d="M17 19c1-4 4-6 7-6 3 0 4 2 3 4-1-1-3-1-3 1 0 1 1 1 2 1" />
      <path d="M16 21c3-1 6-1 9 0s4 1 6 0" />
    </>
  ),
  // Deck on pilings with a rod over the rail.
  pier: (
    <>
      <path d="M1 10h20" />
      <path d="M4 10v11M10 10v11M16 10v11" />
      <path d="M18 10 25 3" />
      <path d="M25 3v13" strokeDasharray="1.5 1.5" />
      <path d="M1 19c2.5-1.6 4.5-1.6 7 0s4.5 1.6 7 0 4.5-1.6 7 0 4.5 1.6 7 0" />
    </>
  ),
  // Piled boulders running out into the water, a rod off the top one.
  jetty: (
    <>
      <path d="M2 18q1-5 4-5t4 5" />
      <path d="M9 18q1-8 6-8t6 8" />
      <path d="M20 18q1-4 4-4t4 4" />
      <path d="M15 10 22 3" />
      <path d="M22 3v9" strokeDasharray="1.5 1.5" />
      <path d={WATER} />
    </>
  ),
  // A deck on two piers over an arch, a line down from the end.
  bridge: (
    <>
      <path d="M1 7h30" />
      <path d="M5 7v11M27 7v11" />
      <path d="M5 13c4-4 18-4 22 0" />
      <path d="M30 7v11" strokeDasharray="1.5 1.5" />
      <path d={WATER} />
    </>
  ),
  // A seawall with marsh grass behind it and a small dock off it, a rod
  // over the end.
  dock: (
    <>
      <path d="M1 12h8v7" />
      <path d="M2 12l-1-4M4 12V7M6 12l1-4" />
      <path d="M9 12h12" />
      <path d="M13 12v7M19 12v7" />
      <path d="M20 12l6-7" />
      <path d="M26 5v11" strokeDasharray="1.5 1.5" />
      <path d={WATER} />
    </>
  ),
  // An angler waist-deep, rod up.
  wade: (
    <>
      <circle cx="13" cy="5" r="2" />
      <path d="M13 7v10M13 10l6-2M19 8l7-6" />
      <path d="M26 2v14" strokeDasharray="1.5 1.5" />
      <path d={WATER} />
    </>
  ),
  // A sit-on-top kayak with paddle across.
  kayak: (
    <>
      <path d="M2 15c4 3 24 3 28 0-6-2-22-2-28 0z" />
      <circle cx="15" cy="10" r="1.8" />
      <path d="M8 9l15 4" />
      <path d={WATER} />
    </>
  ),
  // A low skiff with a console.
  inshore: (
    <>
      <path d="M2 13h27l-3 4H6z" />
      <path d="M14 13V9h5v4" />
      <path d="M19 9l6-6" />
      <path d={WATER} />
    </>
  ),
  // A sportfisher: high bow, cabin and tower, outriggers.
  offshore: (
    <>
      <path d="M2 14h28l-4 4H7z" />
      <path d="M9 14v-4h10l2 4" />
      <path d="M12 10V5h5v5M12 5h5" />
      <path d="M17 5l10-4M12 5 4 1" />
      <path d={WATER} />
    </>
  ),
}

export function FishingTypeIcon({ type, className }: { type: string; className?: string }) {
  const scene = SCENES[type]
  if (!scene) return null
  return (
    <svg
      viewBox="0 0 32 24"
      width="32"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {scene}
    </svg>
  )
}
