import { requestUnits } from '@/lib/request-units'
import { localizeText } from '@/lib/units'
import type { KnotId } from '@/lib/knots'
import { Hook, Label, Wire } from './rig-diagram'

/**
 * Each knot (lib/knots.ts) drawn as it looks tied and drawn tight, in the
 * rig pictures' style (rig-diagram.tsx): line in its real colors (clear
 * mono, hi-vis braid, the leader in the primary color, steel wire), the
 * wraps counted as the steps say, and the parts labeled. The steps beside
 * it say how to get there; this shows what "right" looks like.
 */

type Kind = 'mono' | 'braid' | 'fluoro' | 'wire'

const LINE: Record<Exclude<Kind, 'wire'>, { body: string; edge: string }> = {
  mono: { body: '#dfe6ea', edge: '#5b6670' },
  braid: { body: '#c6d43e', edge: '#5d6614' },
  fluoro: { body: 'var(--color-primary)', edge: '#0f4d41' },
}

/** One strand of line along `d`. */
function Strand({ d, kind = 'mono', width = 2.2 }: { d: string; kind?: Kind; width?: number }) {
  if (kind === 'wire') return <Wire d={d} width={width * 0.75} />
  const color = LINE[kind]
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} strokeWidth={width + 1.1} stroke={color.edge} opacity={0.75} />
      <path d={d} strokeWidth={width} style={{ stroke: color.body }} />
      {kind === 'braid' ? (
        // Braid's woven texture
        <path d={d} strokeWidth={width * 0.55} stroke={color.edge} strokeDasharray="1 1.6" opacity={0.55} />
      ) : (
        <path d={d} strokeWidth={width * 0.35} stroke="#ffffff" opacity={0.55} transform="translate(-0.3 -0.45)" />
      )}
    </g>
  )
}

/** `n` wraps around a bundle of radius `r` centered on y, from x1 to x2.
 * The back of each turn shows faintly between the fronts. */
function Coils({
  x1,
  x2,
  y,
  r,
  n,
  kind = 'mono',
  width = 2.2,
}: {
  x1: number
  x2: number
  y: number
  r: number
  n: number
  kind?: Kind
  width?: number
}) {
  const step = (x2 - x1) / n
  const backs: string[] = []
  const fronts: string[] = []
  for (let i = 0; i < n; i++) {
    const x = x1 + i * step
    fronts.push(`M ${x} ${y - r} C ${x + step * 0.25} ${y - r * 0.4} ${x + step * 0.55} ${y + r * 0.4} ${x + step * 0.8} ${y + r}`)
    if (i < n - 1) backs.push(`M ${x + step * 0.8} ${y + r} L ${x + step} ${y - r}`)
  }
  return (
    <g>
      <g opacity={0.35}>
        <Strand d={backs.join(' ')} kind={kind} width={width * 0.8} />
      </g>
      <Strand d={fronts.join(' ')} kind={kind} width={width} />
    </g>
  )
}

/** A trimmed tag end: a short stub at (x, y) heading off at `angle`°. */
function Tag({ x, y, angle, kind = 'mono', length = 9 }: { x: number; y: number; angle: number; kind?: Kind; length?: number }) {
  const rad = (angle * Math.PI) / 180
  return <Strand d={`M ${x} ${y} l ${(Math.cos(rad) * length).toFixed(2)} ${(Math.sin(rad) * length).toFixed(2)}`} kind={kind} width={2} />
}

/** A hook lying on its side, eye at (x, y) facing right, shank and bend
 * to the left (Hook from rig-diagram, turned and enlarged). */
function SideHook({ x, y, scale = 1.5 }: { x: number; y: number; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale}) rotate(90) translate(${-x} ${-y})`}>
      <Hook x={x} y={y - 3.4} />
    </g>
  )
}

/** A ring: a swivel or lure eye, centered on (cx, cy). */
function Ring({ cx, cy, r = 6 }: { cx: number; cy: number; r?: number }) {
  return <Wire d={`M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0`} width={1.8} />
}

/** An overhand knot drawn tight: a small crossed bundle at (cx, cy). */
function Overhand({ cx, cy, kind = 'mono', size = 7 }: { cx: number; cy: number; kind?: Kind; size?: number }) {
  const s = size
  return (
    <g>
      <Strand d={`M ${cx - s} ${cy + s * 0.5} C ${cx - s * 0.2} ${cy - s * 1.1} ${cx + s * 0.6} ${cy - s} ${cx + s * 0.4} ${cy}`} kind={kind} />
      <Strand d={`M ${cx + s * 0.4} ${cy} C ${cx + s * 0.2} ${cy + s} ${cx - s * 0.7} ${cy + s * 0.9} ${cx - s * 0.6} ${cy - s * 0.2} C ${cx - s * 0.5} ${cy - s} ${cx + s * 0.5} ${cy - s * 0.6} ${cx + s} ${cy - s * 0.45}`} kind={kind} />
    </g>
  )
}

/** Enlarges the knot itself around (cx, cy) and centers it, so the wraps
 * read at card size; labels stay outside, at normal size. */
function Zoom({ cx, cy, s, to = [130, 62], children }: { cx: number; cy: number; s: number; to?: [number, number]; children: React.ReactNode }) {
  return <g transform={`translate(${to[0]} ${to[1]}) scale(${s}) translate(${-cx} ${-cy})`}>{children}</g>
}

// ---------------------------------------------------------------- knots

function ImprovedClinch() {
  return (
    <>
      <Zoom cx={86} cy={58} s={1.5}>
      <SideHook x={56} y={58} />
      <Strand d="M 70 58 H 252" />
      {/* Through the eye and back along the line */}
      <Strand d="M 64 55 C 56 50 56 66 64 61 L 72 61" />
      <Coils x1={74} x2={122} y={58} r={4.2} n={6} />
      {/* Tag back through the small loop at the eye, then the big loop */}
      <Strand d="M 122 58 C 110 46 82 46 72 55" />
      <Tag x={72} y={55} angle={-130} />
      </Zoom>
      <Label x={130} y={30} anchor="middle">Tag tucked back through</Label>
      <Label x={148} y={92} anchor="middle">5–7 wraps</Label>
      <Label x={254} y={50} anchor="end">Standing line</Label>
    </>
  )
}

function Palomar() {
  return (
    <>
      <Zoom cx={60} cy={58} s={1.5}>
      <SideHook x={56} y={58} />
      {/* The loop went over the hook: it now sits around the shank */}
      <Strand d="M 74 54 C 62 46 42 44 34 50 C 28 56 30 64 38 66 C 48 69 62 66 74 62" />
      {/* Doubled line through the eye to the knot */}
      <Strand d="M 64 54.5 H 80" />
      <Strand d="M 64 61.5 H 80" />
      <Overhand cx={86} cy={58} size={7.5} />
      <Strand d="M 93 55 H 252" />
      <Tag x={93} y={61} angle={35} />
      </Zoom>
      <Label x={169} y={34} anchor="middle">Overhand knot</Label>
      <Label x={206} y={96} anchor="middle">Loop passed over the hook</Label>
      <Label x={254} y={50} anchor="end">Standing line</Label>
    </>
  )
}

function Uni() {
  return (
    <>
      <Zoom cx={90} cy={58} s={1.5}>
      <Ring cx={52} cy={58} />
      {/* Through the eye and doubled back */}
      <Strand d="M 54 52 C 64 52 64 55 72 55 H 128" />
      <Strand d="M 54 64 C 64 64 64 61 72 61 H 252" />
      <Coils x1={80} x2={124} y={58} r={6} n={5} />
      <Tag x={128} y={55} angle={-35} />
      </Zoom>
      <Label x={140} y={30} anchor="middle">4–6 wraps over the doubled line</Label>
      <Label x={140} y={100} anchor="middle">Then slide it down to the eye</Label>
    </>
  )
}

function DoubleUni() {
  return (
    <>
      <Zoom cx={130} cy={58} s={1.8}>
      <Strand d="M 8 56 H 152" kind="braid" width={1.6} />
      <Strand d="M 252 60 H 108" kind="fluoro" width={2.6} />
      {/* Each line's tag ties a uni knot around the other */}
      <Coils x1={110} x2={128} y={58} r={5} n={8} kind="braid" width={1.4} />
      <Coils x1={132} x2={150} y={58} r={5.4} n={4} kind="fluoro" width={2.4} />
      <Tag x={110} y={55} angle={-140} kind="braid" length={7} />
      <Tag x={150} y={61} angle={40} kind="fluoro" length={7} />
      </Zoom>
      <Label x={8} y={44}>Braid</Label>
      <Label x={254} y={44} anchor="end">Leader</Label>
      <Label x={112} y={96} anchor="end">8 wraps braid</Label>
      <Label x={148} y={96}>4–5 wraps mono</Label>
    </>
  )
}

function Fg() {
  const weaves: string[] = []
  for (let x = 96; x < 166; x += 7) {
    weaves.push(`M ${x} ${52} L ${x + 3.5} ${64} M ${x + 3.5} ${52} L ${x + 7} ${64}`)
  }
  return (
    <>
      <Zoom cx={140} cy={58} s={1.4}>
      <Strand d="M 252 58 H 92" kind="fluoro" width={3.2} />
      <circle cx={91} cy={58} r={2.6} fill="#0f4d41" opacity={0.7} />
      <Strand d="M 8 52 H 96" kind="braid" width={1.4} />
      <Strand d={weaves.join(' ')} kind="braid" width={1.4} />
      {/* Half hitches to finish */}
      <Strand d="M 168 52 c 4 0 4 12 8 12 c 4 0 4 -12 8 -12 c 4 0 4 12 8 12" kind="braid" width={1.4} />
      <Tag x={192} y={64} angle={40} kind="braid" length={6} />
      </Zoom>
      <Label x={8} y={40}>Braid</Label>
      <Label x={254} y={40} anchor="end">Leader</Label>
      <Label x={104} y={98} anchor="middle">15–20 criss-cross wraps</Label>
      <Label x={214} y={98} anchor="middle">Half hitches</Label>
    </>
  )
}

function SurgeonsLoop() {
  return (
    <>
      <Zoom cx={80} cy={58} s={1.4}>
      <Strand d="M 252 58 H 128" />
      {/* The loop, with the double overhand at its throat */}
      <Strand d="M 120 54 C 90 46 50 36 30 46 C 16 54 22 68 36 70 C 60 74 96 66 120 62" />
      <Overhand cx={124} cy={58} size={7} />
      <Overhand cx={116} cy={58} size={6} />
      <Tag x={131} y={63} angle={40} />
      </Zoom>
      <Label x={96} y={26} anchor="middle">Loop</Label>
      <Label x={196} y={98} anchor="middle">Double overhand knot</Label>
    </>
  )
}

function DropperLoop() {
  return (
    <>
      <Zoom cx={130} cy={60} s={1.3} to={[130, 70]}>
      <Strand d="M 8 74 H 108 M 152 74 H 252" kind="fluoro" />
      {/* Twisted barrel, with the loop standing out from its middle */}
      <Coils x1={106} x2={128} y={74} r={4.6} n={4} kind="fluoro" />
      <Coils x1={132} x2={154} y={74} r={4.6} n={4} kind="fluoro" />
      <Strand d="M 128 70 C 118 50 112 26 126 18 C 134 14 142 22 138 40 C 136 52 132 62 132 70" kind="fluoro" />
      </Zoom>
      <Label x={152} y={30}>Loop stands out</Label>
      <Label x={152} y={44}>from the line</Label>
      <Label x={130} y={107} anchor="middle">6–8 twists, loop pushed through</Label>
    </>
  )
}

function Haywire() {
  const twists: string[] = []
  for (let i = 0; i < 5; i++) {
    const x = 68 + i * 10
    twists.push(`M ${x} 53 C ${x + 4} 53 ${x + 6} 63 ${x + 10} 63`, `M ${x} 63 C ${x + 4} 63 ${x + 6} 53 ${x + 10} 53`)
  }
  return (
    <>
      <Zoom cx={95} cy={58} s={1.4}>
      <SideHook x={56} y={58} />
      <Wire d="M 64 55 C 60 50 56 54 58 58 C 60 62 64 62 68 63" width={1.5} />
      <Wire d="M 64 55 L 68 53" width={1.5} />
      <Wire d={twists.join(' ')} width={1.5} />
      <Wire d="M 118 58 H 252" width={1.5} />
      {/* Barrel wraps, tag snapped off clean */}
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <Wire key={i} d={`M ${120 + i * 3.4} 53.5 C ${121 + i * 3.4} 56 ${122 + i * 3.4} 60 ${123 + i * 3.4} 62.5`} width={1.5} />
      ))}
      </Zoom>
      <Label x={127} y={32} anchor="middle">4–5 haywire twists</Label>
      <Label x={186} y={96} anchor="middle">5–6 barrel wraps</Label>
    </>
  )
}

function Snell() {
  return (
    <>
      <Zoom cx={100} cy={58} s={1.3}>
      <SideHook x={118} y={58} scale={2.1} />
      {/* Line leaves straight out of the front of the eye */}
      <Strand d="M 124 58 H 252" />
      <Strand d="M 116 61 H 80" />
      <Coils x1={80} x2={112} y={58} r={4.6} n={7} />
      <Tag x={80} y={61} angle={150} />
      </Zoom>
      <Label x={110} y={28} anchor="middle">6–8 wraps on the shank</Label>
      <Label x={254} y={48} anchor="end">Leaves the eye straight</Label>
    </>
  )
}

function Albright() {
  return (
    <>
      <Zoom cx={128} cy={58} s={1.6}>
      {/* Wire folded into a loop */}
      <Wire d="M 8 52 H 148 C 158 52 158 64 148 64 H 112" width={1.5} />
      {/* Line in through the loop, wrapped back over both strands, out again */}
      <Strand d="M 252 58 H 150 M 152 58 C 140 58 110 58 98 58" kind="mono" width={1.8} />
      <Coils x1={100} x2={140} y={58} r={7.4} n={10} width={1.8} />
      <Strand d="M 140 51 C 146 56 150 58 156 61" width={1.8} />
      <Tag x={156} y={61} angle={30} length={6} />
      </Zoom>
      <Label x={8} y={40}>Wire</Label>
      <Label x={254} y={40} anchor="end">Main line</Label>
      <Label x={130} y={100} anchor="middle">10–12 wraps over both strands</Label>
    </>
  )
}

function NonSlipLoop() {
  return (
    <>
      <Zoom cx={95} cy={58} s={1.4}>
      <Ring cx={46} cy={58} r={6.5} />
      {/* Open loop through the eye */}
      <Strand d="M 104 55 C 88 48 64 46 50 51" />
      <Strand d="M 104 61 C 88 68 64 70 50 65" />
      <Overhand cx={108} cy={58} size={7} />
      <Coils x1={116} x2={146} y={58} r={4.2} n={5} />
      <Strand d="M 146 58 H 252" />
      <Tag x={116} y={62} angle={140} />
      </Zoom>
      <Label x={104} y={30} anchor="middle">Open loop: the lure swings free</Label>
      <Label x={184} y={98} anchor="middle">Overhand + 4–7 wraps</Label>
    </>
  )
}

const DRAWINGS: Record<KnotId, () => React.ReactNode> = {
  improved_clinch: ImprovedClinch,
  palomar: Palomar,
  uni_knot: Uni,
  uni_to_uni: DoubleUni,
  fg_knot: Fg,
  surgeons_loop: SurgeonsLoop,
  dropper_loop: DropperLoop,
  haywire_twist: Haywire,
  snell_knot: Snell,
  albright_knot: Albright,
  non_slip_loop: NonSlipLoop,
}

const DESCRIPTIONS: Record<KnotId, string> = {
  improved_clinch: 'Improved clinch knot tied to a hook eye: five to seven wraps around the standing line, the tag tucked back through.',
  palomar: 'Palomar knot: a doubled line through the hook eye, an overhand knot, and the loop passed over the hook.',
  uni_knot: 'Uni knot: the line through the eye and doubled back, with four to six wraps over the doubled line.',
  uni_to_uni: 'Double uni knot joining braid to a leader: two uni knots, each tied around the other line, pulled together.',
  fg_knot: 'FG knot: braid woven in criss-cross wraps around the leader, finished with half hitches.',
  surgeons_loop: 'Surgeon’s loop: a loop at the end of the line held by a double overhand knot.',
  dropper_loop: 'Dropper loop: a loop standing out from the middle of the leader, held by twists on each side.',
  haywire_twist: 'Haywire twist: wire through the hook eye, four to five open twists, then tight barrel wraps.',
  snell_knot: 'Snell knot: the leader wrapped six to eight times around the hook shank, leaving straight out of the eye.',
  albright_knot: 'Albright knot: the main line through a loop in the wire, wrapped back over both wire strands and out through the loop.',
  non_slip_loop: 'Non-slip loop knot: an open loop through a lure eye, held by an overhand knot and four to seven wraps.',
}

export function KnotDiagram({ id, className }: { id: KnotId; className?: string }) {
  const Drawing = DRAWINGS[id]
  return (
    <svg viewBox="0 10 260 100" role="img" aria-label={localizeText(DESCRIPTIONS[id], requestUnits())} className={className}>
      <Drawing />
    </svg>
  )
}
