/**
 * A small line drawing beside a page's title, one per page, so the Spots,
 * Guide and Catches pages don't all open on the same bare heading. Wider
 * screens only (phones keep the room for the page itself); decorative.
 */
export type HeadArtKind = 'spots' | 'find' | 'fish' | 'rigs' | 'bait' | 'catches'

export function HeadArt({ kind }: { kind: HeadArtKind }) {
  return (
    <svg
      viewBox="0 0 220 110"
      aria-hidden="true"
      className="hidden h-24 w-48 shrink-0 text-primary sm:block lg:h-28 lg:w-56"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {/* The waterline every drawing sits on. */}
      <path d="M 4 92 q 18 -6 36 0 t 36 0 t 36 0 t 36 0 t 36 0 t 36 0" strokeWidth={1.4} opacity={0.45} />
      <path d="M 20 102 q 18 -5 36 0 t 36 0 t 36 0 t 36 0 t 36 0" strokeWidth={1} opacity={0.25} />
      {ART[kind]}
    </svg>
  )
}

const ACCENT = 'text-accent'

const ART: Record<HeadArtKind, React.ReactNode> = {
  // A stretch of coast with three saved pins, one starred.
  spots: (
    <g strokeWidth={1.6}>
      <path d="M 10 70 C 40 60 60 74 90 64 S 150 50 210 58" opacity={0.6} />
      {[
        [48, 40],
        [118, 30],
        [176, 38],
      ].map(([x, y], i) => (
        <g key={x} className={i === 1 ? ACCENT : undefined}>
          <path d={`M ${x} ${y + 26} C ${x - 12} ${y + 12} ${x - 10} ${y} ${x} ${y} C ${x + 10} ${y} ${x + 12} ${y + 12} ${x} ${y + 26} Z`} />
          <circle cx={x} cy={y + 9} r={3.4} />
        </g>
      ))}
    </g>
  ),
  // A map pin dropping onto the coast, with contour lines.
  find: (
    <g strokeWidth={1.6}>
      <path d="M 14 74 C 50 66 80 80 120 70 S 180 60 208 66" opacity={0.6} />
      <path d="M 24 60 C 60 52 90 64 126 56 S 180 46 200 52" opacity={0.3} />
      <path d="M 40 46 C 70 40 100 50 130 44 S 176 36 190 40" opacity={0.18} />
      <g className={ACCENT}>
        <path d="M 120 64 C 104 46 106 22 120 22 C 134 22 136 46 120 64 Z" />
        <circle cx={120} cy={35} r={5} />
        <path d="M 112 70 q 8 4 16 0" opacity={0.6} />
      </g>
    </g>
  ),
  // A fish jumping clear of the water.
  fish: (
    <g strokeWidth={1.7}>
      <path d="M 60 70 C 80 30 140 24 168 46 L 190 30 L 184 56 L 198 72 L 170 62 C 146 84 92 88 60 70 Z" />
      <path d="M 120 36 C 126 28 136 26 142 30" />
      <path d="M 104 74 C 110 82 120 84 126 80" opacity={0.7} />
      <circle cx={80} cy={58} r={2.4} className={ACCENT} fill="currentColor" stroke="none" />
      <path d="M 96 52 C 110 46 130 46 150 52" opacity={0.4} />
      <path d="M 40 88 q 6 -8 12 0 M 196 88 q 5 -7 10 0" opacity={0.5} />
    </g>
  ),
  // A fish-finder rig: line, sinker slide, bead, swivel, leader and hook.
  rigs: (
    <g strokeWidth={1.6}>
      <path d="M 14 14 L 92 54" />
      <rect x={60} y={33} width={10} height={6} rx={2} transform="rotate(27 65 36)" />
      <path d="M 66 40 V 62" opacity={0.7} />
      <path d="M 60 62 h 12 l -2 12 h -8 Z" className={ACCENT} fill="currentColor" stroke="none" opacity={0.8} />
      <circle cx={86} cy={51} r={3} />
      <path d="M 92 54 l 6 3 m 0 0 l 4 -3 l 4 6 l -4 3 Z" />
      <path d="M 106 60 C 130 66 150 66 172 60" opacity={0.85} />
      <path d="M 172 60 V 74 a 8 8 0 0 1 -16 0" />
      <path d="M 156 74 l -3 -4" />
      <path d="M 182 30 c 6 6 6 14 0 20 M 194 24 c 8 10 8 22 0 32" opacity={0.35} />
    </g>
  ),
  // A cast net opening in the air.
  bait: (
    <g strokeWidth={1.5}>
      <path d="M 10 16 C 50 8 90 10 112 22" />
      <circle cx={114} cy={24} r={3} />
      <ellipse cx={114} cy={66} rx={78} ry={14} />
      {Array.from({ length: 9 }, (_, i) => {
        const x = 114 + 78 * Math.cos(Math.PI - (i / 8) * Math.PI)
        return <path key={i} d={`M 114 27 L ${x.toFixed(1)} ${66 + 4}`} opacity={0.45} />
      })}
      {Array.from({ length: 13 }, (_, i) => {
        const a = (i / 13) * Math.PI * 2
        return (
          <circle
            key={i}
            cx={(114 + 78 * Math.cos(a)).toFixed(1)}
            cy={(66 + 14 * Math.sin(a)).toFixed(1)}
            r={1.8}
            className={ACCENT}
            fill="currentColor"
            stroke="none"
          />
        )
      })}
    </g>
  ),
  // A fish laid on a measuring board.
  catches: (
    <g strokeWidth={1.6}>
      <rect x={14} y={58} width={192} height={18} rx={2} />
      {Array.from({ length: 23 }, (_, i) => (
        <path key={i} d={`M ${22 + i * 8} 58 v ${i % 4 === 0 ? 8 : 4}`} opacity={0.6} />
      ))}
      <path d="M 22 52 C 40 26 110 22 150 40 L 170 28 L 166 50 L 176 62 L 150 54 C 120 66 50 66 22 52 Z" />
      <circle cx={38} cy={46} r={2.2} className={ACCENT} fill="currentColor" stroke="none" />
      <path d="M 176 40 V 76" className={ACCENT} strokeDasharray="3 3" />
    </g>
  ),
}
