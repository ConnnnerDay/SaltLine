import { BigWave, Bridge, Kayak, Ship, WavesLadder, type LucideIcon } from 'lucide-react'

/**
 * One pictogram per place to fish, for the profile's "Where" choices.
 * Lucide's icons where it has one; the three it lacks (a pier, a jetty,
 * someone wading) are drawn on the same 24-unit grid with the same
 * 2-unit round stroke, so the set reads as one family.
 */
const WAVE = 'M2 20c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1'

const CUSTOM: Record<string, React.ReactNode> = {
  // A deck on pilings over the water.
  pier: (
    <>
      <path d="M2 9h20" />
      <path d="M5 9v7M12 9v7M19 9v7" />
      <path d="M5 9V5M19 9V5M5 5h14" />
      <path d={WAVE} />
    </>
  ),
  // A line of boulders running out into the water.
  jetty: (
    <>
      <path d="M2 16l2.5-5.5h4L11 16" />
      <path d="M11 16l2-4h3.5l2 4" />
      <path d="M7 10.5 9 6h4l1.8 6" />
      <path d="M18.5 16H22" />
      <path d={WAVE} />
    </>
  ),
  // Waist-deep, rod up.
  wade: (
    <>
      <circle cx="10" cy="5" r="2" />
      <path d="M10 7v8" />
      <path d="M10 10l4-1.5" />
      <path d="M13 11 20 3" />
      <path d="M2 15c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" />
      <path d={WAVE} />
    </>
  ),
}

const LUCIDE: Record<string, LucideIcon> = {
  surf: BigWave,
  bridge: Bridge,
  dock: WavesLadder,
  kayak: Kayak,
  inshore: Ship,
}

export function FishingTypeIcon({ type, className }: { type: string; className?: string }) {
  const Icon = LUCIDE[type]
  if (Icon) return <Icon aria-hidden="true" className={className} />
  const custom = CUSTOM[type]
  if (!custom) return null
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
      {custom}
    </svg>
  )
}
