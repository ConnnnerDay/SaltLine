import type { BaitArtId } from '@/lib/bait-info'
import {
  Baitfish,
  BlueCrab,
  RockCrab,
  GhostCrab,
  Chunk,
  CLAM,
  CLAM_MEAT,
  Fiddler,
  GHOST,
  GHOST_LINE,
  GREEN,
  Hook,
  INK,
  ink,
  PAPER,
  PUPIL,
  WATER,
  SandFlea,
  Shrimp,
  SQUID,
  SQUID_SPOT,
  WormPath,
} from './bait-art'

/**
 * A drawing of the bait itself, in the same hand-drawn style as the "How
 * to hook it" panels (bait-art.tsx), whose ink and paper follow the
 * theme. Used on the Bait this month cards and in the bait pop-up (bait-term.tsx). Decorative: the bait's name is
 * always beside it.
 */
export function BaitPortrait({ art, className = 'h-16 w-24' }: { art: BaitArtId; className?: string }) {
  return (
    <svg viewBox="0 0 200 120" aria-hidden="true" className={`shrink-0 ${className}`}>
      <rect x="2" y="2" width="196" height="116" rx="14" fill={PAPER} />
      <path d="M2 96 C50 88 150 104 198 94 V104 a14 14 0 0 1 -14 14 H16 a14 14 0 0 1 -14 -14 Z" fill={WATER} />
      {DRAWINGS[art]}
      <rect x="2" y="2" width="196" height="116" rx="14" fill="none" stroke="var(--color-border)" strokeWidth="2" />
    </svg>
  )
}

const DRAWINGS: Record<BaitArtId, React.ReactNode> = {
  shrimp: <Shrimp x={16} y={52} s={0.88} />,
  'ghost-shrimp': <Shrimp x={16} y={52} s={0.88} body={GHOST} line={GHOST_LINE} spot={false} />,
  'sand-flea': <SandFlea x={38} y={40} s={1.15} eggs />,
  fiddler: <Fiddler x={94} y={66} s={1.35} />,
  'blue-crab': <BlueCrab x={100} y={70} s={0.82} />,
  'rock-crab': <RockCrab x={100} y={72} s={0.95} />,
  'ghost-crab': <GhostCrab x={100} y={72} s={1.25} />,
  eel: (
    <g>
      {/* A long, olive American eel in an S, head at the right: ink edge,
          body, a pale belly line, the fin running along its back, an eye
          and a small pectoral fin. */}
      <path d="M22 78 C44 50 70 50 92 70 S140 92 160 62 C166 52 174 48 182 50" fill="none" stroke={INK} strokeWidth={17} strokeLinecap="round" />
      <path d="M22 78 C44 50 70 50 92 70 S140 92 160 62 C166 52 174 48 182 50" fill="none" stroke="#6b6a3a" strokeWidth={12.5} strokeLinecap="round" />
      <path d="M30 80 C48 60 70 60 90 76 S138 96 158 68" fill="none" stroke="#c9b96a" strokeWidth={3} strokeLinecap="round" opacity={0.85} />
      <path d="M26 70 C44 46 70 44 94 62 S140 84 158 56" fill="none" stroke="#4b4a26" strokeWidth={2} strokeLinecap="round" strokeDasharray="2 3" />
      <path d="M166 58 l-6 10 l9 -3 Z" fill="#8a8648" stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
      <circle cx="178" cy="49" r="2.2" fill={PUPIL} />
      <path d="M186 52 l3 1" stroke={INK} strokeWidth={1.6} strokeLinecap="round" />
    </g>
  ),
  worm: (
    <WormPath
      d="M28 74 C48 36 76 40 92 62 S136 92 150 60 S178 44 180 58"
      rings={[
        [46, 52],
        [66, 44],
        [84, 54],
        [104, 72],
        [124, 78],
        [146, 66],
        [164, 50],
      ]}
    />
  ),
  clam: (
    <g>
      {/* An open clam beside a closed one, and a mussel. */}
      <path d="M30 70 C30 44 82 44 82 70 C70 78 42 78 30 70 Z" fill={CLAM} {...ink} strokeWidth={2.6} />
      {[40, 50, 60, 70].map((rx) => (
        <path key={rx} d={`M${rx} 52 C${rx - 2} 60 ${rx - 2} 68 ${rx} 74`} fill="none" stroke="#c9a875" strokeWidth={1.4} />
      ))}
      <path d="M96 74 C96 52 146 52 146 74 C134 80 108 80 96 74 Z" fill={CLAM} {...ink} strokeWidth={2.6} />
      <ellipse cx="121" cy="72" rx="18" ry="6" fill={CLAM_MEAT} {...ink} strokeWidth={1.8} />
      <path d="M96 76 C96 92 146 92 146 76" fill={CLAM} {...ink} strokeWidth={2.6} />
      <path d="M152 56 C168 44 186 50 182 64 C178 76 160 82 150 76 C144 70 146 62 152 56 Z" fill="#2f3a56" {...ink} strokeWidth={2.4} />
      <path d="M156 62 C164 56 174 56 178 60" fill="none" stroke="#5b6b8f" strokeWidth={1.6} />
    </g>
  ),
  squid: (
    <g>
      {/* Mantle with its fins, head and arms trailing right. */}
      <path d="M26 60 L48 42 L48 78 Z" fill={SQUID} {...ink} strokeWidth={2.4} />
      <path d="M40 60 C40 46 70 42 110 46 C122 48 128 54 128 60 C128 66 122 72 110 74 C70 78 40 74 40 60 Z" fill={SQUID} {...ink} strokeWidth={2.6} />
      {[
        [60, 52],
        [74, 64],
        [88, 50],
        [100, 66],
        [66, 68],
      ].map(([cx, cy]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="2.6" fill={SQUID_SPOT} />
      ))}
      <path d="M128 52 C136 50 142 54 142 60 C142 66 136 70 128 68 Z" fill={SQUID} {...ink} strokeWidth={2.2} />
      <circle cx="136" cy="57" r="3" fill={PUPIL} />
      {[-10, -4, 2, 8, 14].map((dy) => (
        <path key={dy} d={`M142 ${60 + dy / 2} C156 ${60 + dy} 166 ${60 + dy * 1.6} 180 ${60 + dy * 1.4}`} fill="none" {...ink} strokeWidth={2.2} />
      ))}
    </g>
  ),
  octopus: (
    <g>
      <path d="M74 54 C74 26 126 26 126 54 C126 66 118 72 100 72 C82 72 74 66 74 54 Z" fill="#d98a8a" {...ink} strokeWidth={2.6} />
      <circle cx="90" cy="52" r="3.4" fill={PUPIL} />
      <circle cx="110" cy="52" r="3.4" fill={PUPIL} />
      {[
        'M80 68 C64 76 54 90 40 86',
        'M88 72 C82 86 76 96 64 98',
        'M96 72 C96 88 92 98 86 104',
        'M104 72 C106 88 112 98 120 102',
        'M112 72 C120 84 130 92 142 92',
        'M120 68 C136 74 148 84 162 80',
      ].map((d) => (
        <g key={d}>
          <path d={d} fill="none" stroke={INK} strokeWidth="9" strokeLinecap="round" />
          <path d={d} fill="none" stroke="#d98a8a" strokeWidth="5.5" strokeLinecap="round" />
        </g>
      ))}
    </g>
  ),
  baitfish: <Baitfish x={34} y={42} w={112} />,
  cut: (
    <g>
      <Chunk x={24} y={44} w={74} h={34} />
      <Chunk x={108} y={50} w={64} h={30} />
    </g>
  ),
  limu: (
    <g fill="none" strokeLinecap="round">
      {[
        'M70 100 C66 80 78 70 72 50 C68 38 76 28 82 22',
        'M92 100 C96 82 86 68 94 52 C100 40 94 30 98 18',
        'M112 100 C110 84 122 74 118 58 C114 46 124 36 128 28',
        'M130 100 C134 88 128 78 136 66',
      ].map((d) => (
        <g key={d}>
          <path d={d} stroke={INK} strokeWidth="9" />
          <path d={d} stroke={GREEN} strokeWidth="5.5" />
        </g>
      ))}
      <path d="M56 100 h88" stroke="#8a7a5a" strokeWidth="6" />
    </g>
  ),
  lure: (
    <g>
      {/* A bucktail jig: lead head, eye, hair skirt, hook. */}
      <path d="M118 60 C140 58 160 52 176 58 C160 64 140 66 118 64 Z" fill="#f4f1e8" {...ink} strokeWidth={2} />
      <path d="M124 61 C142 60 156 57 170 59" fill="none" stroke="#d9d2bf" strokeWidth={1.4} />
      <path d="M90 62 C90 48 118 48 120 62 C118 74 90 74 90 62 Z" fill="#e63946" {...ink} strokeWidth={2.6} />
      <circle cx="100" cy="59" r="5" fill="#fffbe6" {...ink} strokeWidth={1.6} />
      <circle cx="99" cy="59" r="2.4" fill={PUPIL} />
      <path d="M90 58 L78 52" {...ink} strokeWidth={2.4} />
      <circle cx="74" cy="50" r="4" fill="none" {...ink} strokeWidth={2} />
      <Hook x={160} y={56} s={0.9} />
    </g>
  ),
}
