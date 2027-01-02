import { useId } from 'react'
import { requestUnits } from '@/lib/request-units'
import { localizeText } from '@/lib/units'
import type { RigId } from '@/lib/rigs'

/**
 * A drawing of each terminal rig (lib/rigs.ts) as a tackle diagram: the
 * parts in the order the line runs, each where it sits when the rig is
 * fishing (on the bottom, or hanging under the surface), every part
 * labeled. Each part is tagged `data-part` so rig-explorer.tsx can
 * single it out. Each is `role="img"` with a plain description; the
 * steps beside it say the same in words.
 */

// ----------------------------------------------------------------- style

/**
 * One flat, drawn-to-a-rule look, the same as the site's icons: every
 * piece of tackle is an even outline in the text color over the card,
 * lead is solid gray, and only three things carry color: the leader
 * (primary), anything that floats, and the bait (accent). All of it
 * comes from theme tokens, so each theme gets its own drawing.
 */
const INK = 'var(--color-text)'
const PAPER = 'var(--color-surface)'
const LEAD = 'var(--color-text-muted)'
const ACCENT = 'var(--color-accent)'
const BAIT = 'color-mix(in srgb, var(--color-accent) 30%, var(--color-surface))'
const LINE_W = 1.4

/** Kept so drawings made before the flat style still type-check: ids
 * were for per-drawing gradients, and there are none now. */
type P = { p: string }

const outline = { fill: PAPER, stroke: INK, strokeWidth: LINE_W, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const }
const baitStyle = { fill: BAIT, stroke: ACCENT, strokeWidth: 1.2, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const }

// ---------------------------------------------------------- the setting

/** Open water over the bottom, whose top edge is at `floor`. */
function Bottom({ box, floor }: Partial<P> & { box: Box; floor: number }) {
  const [x, y, w, h] = box
  return (
    <g aria-hidden="true">
      <rect x={x} y={y} width={w} height={floor - y} fill="var(--color-water)" opacity={0.28} />
      <rect x={x} y={floor} width={w} height={y + h - floor} fill="var(--color-sand)" opacity={0.5} />
      <path d={`M ${x} ${floor} H ${x + w}`} stroke="var(--color-sand)" strokeWidth={1.5} />
    </g>
  )
}

/** Air above, water below the surface at `surface`. */
function Surface({ box, surface }: Partial<P> & { box: Box; surface: number }) {
  const [x, y, w, h] = box
  return (
    <g aria-hidden="true">
      <rect x={x} y={surface} width={w} height={y + h - surface} fill="var(--color-water)" opacity={0.28} />
      <path d={`M ${x} ${surface} H ${x + w}`} stroke="var(--color-rain)" strokeWidth={1.5} strokeDasharray="10 6" opacity={0.7} />
    </g>
  )
}

// ----------------------------------------------------------------- line

export function Label({
  x,
  y,
  children,
  anchor = 'start',
}: {
  x: number
  y: number
  children: string
  anchor?: 'start' | 'middle' | 'end'
}) {
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      // A halo in the page color keeps labels legible over sand and water.
      strokeWidth={3}
      strokeLinejoin="round"
      paintOrder="stroke"
      className="fill-text stroke-surface text-[11px] font-medium"
    >
      {/* "18–36 in leader" reads "46–91 cm leader" for metric readers. */}
      {localizeText(children, requestUnits())}
    </text>
  )
}

/** Monofilament or braid. */
function MainLine({ d }: { d: string }) {
  return (
    <g data-part="line" fill="none" strokeLinecap="round">
      {/* A wide invisible stroke so the thin line is easy to tap. */}
      <path d={d} strokeWidth={10} stroke="transparent" pointerEvents="stroke" />
      <path d={d} strokeWidth={1.5} className="stroke-text-muted" />
    </g>
  )
}

/** Leader: a little heavier, in the primary color. */
function Leader({ d }: { d: string }) {
  return (
    <g data-part="leader" fill="none" strokeLinecap="round">
      <path d={d} strokeWidth={10} stroke="transparent" pointerEvents="stroke" />
      <path d={d} strokeWidth={2.2} className="stroke-primary" />
    </g>
  )
}

function Pointer({ d }: { d: string }) {
  return <path d={d} fill="none" strokeWidth={1} className="stroke-text-muted" />
}

/** How the rig is worked: a dashed path with an arrowhead drawn by the caller. */
const motion = { fill: 'none', strokeWidth: 1.4, strokeDasharray: '3 5', strokeLinecap: 'round' as const, className: 'stroke-text-muted' }

// ------------------------------------------------------------- hardware

/** Draws `d` as wire: one even stroke. */
export function Wire({ d, width, color = INK }: { d: string; width: number; color?: string }) {
  return <path d={d} fill="none" stroke={color} strokeWidth={Math.max(width, 1.2)} strokeLinecap="round" strokeLinejoin="round" />
}

/**
 * A hook hanging from its eye at (x, y), point to the right; about 22
 * wide and 40 tall. "J": a straight point with the barb inside it.
 * "circle": the point curls back toward the shank (it hooks the corner
 * of the mouth as the fish swims off, so circle hooks are set by
 * reeling, not jerking).
 */
export function Hook({ x, y, kind = 'j' }: { x: number; y: number; kind?: 'j' | 'circle' }) {
  const wire = { fill: 'none', stroke: INK, strokeWidth: 2.2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  const eye = <circle cx={x} cy={y} r={3.2} fill="none" stroke={INK} strokeWidth={1.6} />
  if (kind === 'circle') {
    return (
      <g data-part="hook">
        {eye}
        <path d={`M ${x} ${y + 3.4} V ${y + 22} A 10.5 10.5 0 0 0 ${x + 21} ${y + 22} C ${x + 21} ${y + 14} ${x + 16} ${y + 11.5} ${x + 9} ${y + 13.5}`} {...wire} />
        {/* Barb */}
        <path d={`M ${x + 12.5} ${y + 12.6} l 1.8 4`} {...wire} strokeWidth={1.6} />
      </g>
    )
  }
  return (
    <g data-part="hook">
      {eye}
      <path d={`M ${x} ${y + 3.4} V ${y + 30} A 8.5 8.5 0 0 0 ${x + 17} ${y + 30} V ${y + 15}`} {...wire} />
      {/* Barb */}
      <path d={`M ${x + 17} ${y + 19} l -3.6 4.6`} {...wire} strokeWidth={1.6} />
    </g>
  )
}

/** Barrel swivel from (x, y), 24 long; `vertical` hangs it down. */
function Swivel({ x, y, vertical = false }: Partial<P> & { x: number; y: number; vertical?: boolean }) {
  return (
    <g data-part="swivel" transform={vertical ? `rotate(90 ${x} ${y})` : undefined}>
      <circle cx={x + 3.3} cy={y} r={3.2} {...outline} fill="none" />
      <circle cx={x + 20.7} cy={y} r={3.2} {...outline} fill="none" />
      <rect x={x + 6.5} y={y - 3.8} width={11} height={7.6} rx={3.6} {...outline} />
      {/* The barrel's crimped waist */}
      <path d={`M ${x + 12} ${y - 3.6} V ${y + 3.6}`} stroke={INK} strokeWidth={1} />
    </g>
  )
}

/** Pyramid sinker hanging from its eye at (cx, y), resting point-up on sand. */
function Pyramid({ cx, y }: { cx: number; y: number }) {
  return (
    <g data-part="sinker">
      <circle cx={cx} cy={y + 2} r={2.8} fill="none" stroke={LEAD} strokeWidth={1.5} />
      <path d={`M ${cx} ${y + 6} L ${cx - 12} ${y + 33} H ${cx + 12} Z`} fill={LEAD} stroke={LEAD} strokeWidth={2} strokeLinejoin="round" />
      {/* The near edge, so it reads as a pyramid and not a flat triangle. */}
      <path d={`M ${cx} ${y + 7} L ${cx + 3} ${y + 33}`} stroke={PAPER} strokeWidth={1} opacity={0.6} />
    </g>
  )
}

/** Egg sinker centered at (cx, cy), threaded on the line. */
function EggSinker({ cx, cy, rx = 14, ry = 9 }: Partial<P> & { cx: number; cy: number; rx?: number; ry?: number }) {
  return (
    <g data-part="sinker">
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={LEAD} />
      {/* The hole the line runs through */}
      <path d={`M ${cx - rx + 3} ${cy} H ${cx + rx - 3}`} stroke={PAPER} strokeWidth={1} strokeDasharray="2 3" opacity={0.7} />
    </g>
  )
}

/** Split shot pinched on the line at (cx, cy). */
function SplitShot({ cx, cy }: Partial<P> & { cx: number; cy: number }) {
  return (
    <g data-part="sinker">
      <circle cx={cx} cy={cy} r={4.4} fill={LEAD} />
      <path d={`M ${cx - 4.4} ${cy} H ${cx + 4.4}`} stroke={PAPER} strokeWidth={1} />
    </g>
  )
}

/** Plastic bead threaded at (cx, cy). */
function Bead({ cx, cy, r = 4.4 }: Partial<P> & { cx: number; cy: number; r?: number }) {
  return (
    <g data-part="bead">
      <circle cx={cx} cy={cy} r={r} fill={ACCENT} />
    </g>
  )
}

/** Sinker slide: a plastic sleeve that rides the line, with a snap the
 * sinker clips to. Sleeve centered on (cx, y). */
function SinkerSlide({ cx, y }: { cx: number; y: number }) {
  return (
    <g data-part="slide">
      <rect x={cx - 10} y={y - 3.8} width={20} height={7.6} rx={3.6} {...outline} />
      <path d={`M ${cx} ${y + 3.8} V ${y + 9} c -3.5 0 -3.5 6 0 6 c 3.5 0 3.5 -6 0 -6`} fill="none" stroke={INK} strokeWidth={1.2} />
    </g>
  )
}

// ----------------------------------------------------------------- bait

/** A chunk of cut fish centered on (cx, cy): the hook goes through it
 * once, point showing. */
function CutBait({ cx, cy }: Partial<P> & { cx: number; cy: number }) {
  return (
    <g data-part="bait">
      <path d={`M ${cx - 12} ${cy - 5} L ${cx + 11} ${cy - 7} L ${cx + 13} ${cy + 5} L ${cx - 11} ${cy + 7} Z`} {...baitStyle} />
      {/* The skin side */}
      <path d={`M ${cx - 11.5} ${cy - 1.5} L ${cx + 11.6} ${cy - 3.2}`} stroke={ACCENT} strokeWidth={1} opacity={0.7} />
    </g>
  )
}

/** A piece of peeled shrimp threaded on a hook, around (x, y). */
function ShrimpPiece({ x, y }: { x: number; y: number }) {
  return (
    <g data-part="bait">
      <path d={`M ${x - 6} ${y - 6} c 4 -6 14 -5 15 3 c 1 6 -6 10 -11 8 c 4 -1 6 -4 5 -7 c -1 -3 -6 -4 -9 -4 Z`} {...baitStyle} />
    </g>
  )
}

/** A sand flea (mole crab), the classic pompano bait, around (x, y). */
function SandFlea({ x, y }: { x: number; y: number }) {
  return (
    <g data-part="bait">
      <ellipse cx={x} cy={y} rx={7} ry={4.8} {...baitStyle} />
      <path d={`M ${x - 3} ${y - 4.2} v 8.4 M ${x + 2} ${y - 4.4} v 8.8`} stroke={ACCENT} strokeWidth={0.9} />
    </g>
  )
}

/** A live shrimp hooked under the horn, head at (x, y), facing right. */
function LiveShrimp({ x, y }: Partial<P> & { x: number; y: number }) {
  return (
    <g data-part="bait">
      {/* Antennae */}
      <path d={`M ${x + 6} ${y - 1} c 10 -8 20 -9 30 -6`} fill="none" stroke={ACCENT} strokeWidth={1} strokeLinecap="round" />
      {/* Body: head, then the tail curling down to the fan */}
      <path d={`M ${x + 7} ${y} c -2 -5 -9 -7 -15 -5 c -7 2 -12 7 -13 14 c -1 5 2 9 6 9 c 0 -5 3 -9 8 -11 c 5 -2 11 -2 14 -7 Z`} {...baitStyle} />
      <path d={`M ${x - 21} ${y + 18} l -6 5 l 8 1 Z`} {...baitStyle} />
      <path d={`M ${x - 8} ${y - 4.5} q 1 5 -3 8 M ${x - 13} ${y - 2} q 1 5 -3 8 M ${x - 17} ${y + 2} q 1 4 -3 7`} fill="none" stroke={ACCENT} strokeWidth={0.9} />
      <circle cx={x + 2.5} cy={y - 2} r={1.1} fill={ACCENT} />
    </g>
  )
}

/** A finger mullet hooked through the back, nose at (x, y), facing left. */
function Baitfish({ x, y }: Partial<P> & { x: number; y: number }) {
  return (
    <g data-part="bait">
      <path
        d={`M ${x} ${y} c 6 -7 22 -9 36 -5 c 6 2 10 4 12 6 l 9 -6 l -2 9 l 2 9 l -9 -6 c -2 2 -6 4 -12 5 c -14 3 -30 2 -36 -4 c -1.5 -2 -1.5 -6 0 -8 Z`}
        {...baitStyle}
      />
      <path d={`M ${x + 11} ${y - 5} q 3 6 0 12`} fill="none" stroke={ACCENT} strokeWidth={1} />
      <circle cx={x + 5.5} cy={y - 0.6} r={1.3} fill={ACCENT} />
    </g>
  )
}

// ----------------------------------------------------------------- rigs

type Box = [number, number, number, number]

function FishFinder({ p, box }: P & { box: Box }) {
  return (
    <>
      <Bottom p={p} box={box} floor={150} />
      <MainLine d="M 8 22 L 70 104 Q 90 126 128 130" />
      <SinkerSlide cx={66} y={99} />
      <Pyramid cx={66} y={114} />
      <Bead p={p} cx={113} cy={127.4} />
      <Swivel p={p} x={124} y={130} />
      <Leader d="M 148 130 C 180 134 222 133 258 126" />
      <CutBait p={p} cx={272} cy={148} />
      <Hook x={260} y={124} kind="circle" />
      <Label x={10} y={14}>Main line</Label>
      <Label x={82} y={96}>Sinker slide</Label>
      <Label x={48} y={140} anchor="end">Pyramid</Label>
      <Label x={113} y={116} anchor="middle">Bead</Label>
      <Label x={136} y={150} anchor="middle">Swivel</Label>
      <Label x={204} y={122} anchor="middle">18–36 in leader</Label>
      <Label x={312} y={98} anchor="end">Circle hook</Label>
      <Label x={312} y={112} anchor="end">with cut bait</Label>
      <Label x={118} y={40}>The line runs through the slide,</Label>
      <Label x={118} y={55}>so a fish runs off feeling no weight</Label>
    </>
  )
}

function HiLo({ p, box, floats = false }: P & { box: Box; floats?: boolean }) {
  const droppers = [44, 90]
  return (
    <>
      <Bottom p={p} box={box} floor={168} />
      <MainLine d="M 110 0 V 10" />
      <Swivel p={p} x={110} y={10} vertical />
      <Leader d="M 110 34 V 124" />
      {droppers.map((y) => (
        <g key={y}>
          <Leader d={`M 110 ${y} q 28 1 48 10`} />
          {/* The dropper loop knot */}
          <circle cx={111.5} cy={y} r={2} fill="none" strokeWidth={1.2} className="stroke-primary" />
          {floats && (
            <g data-part="float">
              <ellipse cx={146} cy={y + 6.5} rx={7} ry={5} fill={ACCENT} />
            </g>
          )}
          {floats ? <SandFlea x={170} y={y + 40} /> : <ShrimpPiece x={170} y={y + 41} />}
          <Hook x={160} y={y + 10} />
        </g>
      ))}
      {/* Snap at the bottom: the sinker clips on and off */}
      <Wire d="M 110 124 c -3.5 0 -4 3 -4 6 V 134 c 0 3 4 3 4 0 V 128" width={1.2} />
      <Pyramid cx={110} y={132} />
      <Label x={124} y={24}>Swivel to main line</Label>
      <Label x={190} y={droppers[0] + 30}>{floats ? 'Float, hook, sand flea' : 'Dropper, hook, shrimp'}</Label>
      <Label x={190} y={droppers[1] + 30}>{floats ? 'Float, hook, sand flea' : 'Dropper, hook, shrimp'}</Label>
      <Pointer d={`M 90 ${droppers[0]} H 96 M 93 ${droppers[0]} V ${droppers[1]} M 90 ${droppers[1]} H 96`} />
      <Label x={86} y={(droppers[0] + droppers[1]) / 2 + 4} anchor="end">12–18 in</Label>
      <Label x={86} y={154} anchor="end">Snap + sinker</Label>
    </>
  )
}

function Knocker({ p, box }: P & { box: Box }) {
  return (
    <>
      <Bottom p={p} box={box} floor={146} />
      <MainLine d="M 8 30 L 120 104" />
      <Swivel p={p} x={120} y={104} />
      <Leader d="M 144 104 C 180 110 216 118 246 124" />
      <EggSinker p={p} cx={250} cy={125} />
      <CutBait p={p} cx={283} cy={152} />
      <Hook x={267} y={126} />
      <path d="M 236 90 L 248 110" {...motion} />
      <path d="M 250 113 l -6.5 -2 l 5.3 -3.6 Z" className="fill-text-muted" />
      <Label x={10} y={20}>Main line</Label>
      <Label x={124} y={124} anchor="middle">Swivel</Label>
      <Label x={190} y={104} anchor="middle">8–18 in leader</Label>
      <Label x={212} y={68} anchor="middle">Egg sinker slides down</Label>
      <Label x={212} y={82} anchor="middle">and rests on the hook eye</Label>
      <Label x={10} y={164}>Bait pinned to the bottom, by the rocks</Label>
    </>
  )
}

function PoppingCork({ p, box }: P & { box: Box }) {
  return (
    <>
      <Surface p={p} box={box} surface={44} />
      <MainLine d="M 110 0 V 18" />
      {/* Cork on a wire: concave cup on top (it pops), tapered body */}
      <g data-part="float">
        <Wire d="M 110 16 V 88" width={1.2} />
        {/* Cupped top (it pops), then the tapered body */}
        <path d="M 99 22 Q 110 28 121 22 L 118 40 H 102 Z" fill={ACCENT} stroke={ACCENT} strokeWidth={LINE_W} strokeLinejoin="round" />
        <path d="M 102 40 H 118 L 113.5 62 H 106.5 Z" {...outline} />
      </g>
      {/* Clacker beads on the wire */}
      <Bead cx={110} cy={70} r={3.6} />
      <g data-part="bead">
        <circle cx={110} cy={77.5} r={3.4} {...outline} />
      </g>
      <Bead cx={110} cy={85} r={3.6} />
      <Swivel p={p} x={110} y={92} vertical />
      <Leader d="M 110 116 V 138" />
      <Hook x={110} y={136} />
      <LiveShrimp p={p} x={124} y={150} />
      <Label x={130} y={32}>Popping cork</Label>
      <Label x={130} y={80}>Clacker beads</Label>
      <Label x={130} y={106}>Swivel</Label>
      <Label x={130} y={128}>18–36 in leader</Label>
      <Label x={170} y={156}>Live shrimp,</Label>
      <Label x={170} y={170}>hooked under the horn</Label>
    </>
  )
}

function Float({ p, box }: P & { box: Box }) {
  return (
    <>
      <Surface p={p} box={box} surface={50} />
      <MainLine d="M 110 0 V 90" />
      {/* Bobber stop: a little thread knot on the line */}
      <path d="M 106 12 h 8" strokeWidth={3.5} strokeLinecap="round" stroke={INK} />
      <Bead cx={110} cy={20} r={3.6} />
      {/* Slip float riding at the surface: colored top, plain bottom */}
      <g data-part="float">
        <path d="M 110 22 V 28 M 110 70 V 76" stroke={INK} strokeWidth={2} />
        <path d="M 98 48 C 98 34 104 28 110 28 C 116 28 122 34 122 48 Z" fill={ACCENT} stroke={ACCENT} strokeWidth={LINE_W} strokeLinejoin="round" />
        <path d="M 98 48 C 98 60 104 70 110 70 C 116 70 122 60 122 48 Z" {...outline} />
      </g>
      <SplitShot p={p} cx={110} cy={84} />
      <Swivel p={p} x={110} y={92} vertical />
      <Leader d="M 110 116 V 128" />
      <g transform="translate(88 167) scale(0.85)"><Baitfish p={p} x={0} y={0} /></g>
      <Hook x={110} y={126} />
      <Label x={124} y={16}>Bobber stop + bead</Label>
      <Label x={130} y={44}>Slip float</Label>
      <Label x={124} y={88}>Split shot</Label>
      <Label x={124} y={108}>Swivel</Label>
      <Label x={136} y={132}>Wire or fluoro leader</Label>
      <Label x={164} y={158}>Live finger mullet,</Label>
      <Label x={164} y={172}>hooked through the back</Label>
    </>
  )
}

function Jig({ p, box }: P & { box: Box }) {
  return (
    <>
      <Bottom p={p} box={box} floor={143} />
      <Leader d="M 10 52 H 128" />
      {/* Loop knot */}
      <ellipse cx={133} cy={52} rx={6} ry={4.5} fill="none" strokeWidth={1.6} className="stroke-primary" />
      {/* Soft plastic paddle tail: body, thin wrist, paddle */}
      <g data-part="bait">
        <path d="M 156 57 C 190 49 228 52 250 62 C 262 60 268 62 270 66 V 74 C 268 78 262 80 252 76 C 230 86 190 88 156 82 Z" {...baitStyle} />
        <ellipse cx={276} cy={70} rx={6} ry={16} {...baitStyle} />
        {[180, 194, 208, 222, 236].map((rx) => (
          <path key={rx} d={`M ${rx} ${56 + (rx - 156) * 0.04} v ${27 - (rx - 180) * 0.06}`} stroke={ACCENT} strokeWidth={0.9} opacity={0.6} />
        ))}
      </g>
      {/* Hook bend and point, coming out the top of the plastic */}
      <g data-part="hook">
        <path d="M 168 70 H 238 Q 247 70 247 58 Q 247 47 236 47" fill="none" stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
        <path d="M 240 47 l 4 4" stroke={INK} strokeWidth={1.6} strokeLinecap="round" />
        {/* Line tie at the top of the head */}
        <circle cx={138} cy={53} r={3.2} fill="none" stroke={INK} strokeWidth={1.6} />
      </g>
      {/* Round jig head with an eye */}
      <g data-part="sinker">
        <circle cx={150} cy={70} r={17} fill={LEAD} />
        <circle cx={146} cy={66} r={4} fill={PAPER} />
        <circle cx={146} cy={66} r={1.8} fill={INK} />
      </g>
      {/* How it's fished */}
      <path d="M 30 140 q 35 -40 70 0 q 35 -40 70 0 q 35 -40 70 0" {...motion} />
      <path d="M 240 140 l -7 -2 l 3 6 Z" className="fill-text-muted" />
      <Label x={64} y={42} anchor="middle">Leader</Label>
      <Label x={120} y={36} anchor="middle">Loop knot</Label>
      <Label x={236} y={34} anchor="middle">Hook point rides up</Label>
      <Label x={140} y={104} anchor="middle">Jig head</Label>
      <Label x={236} y={104} anchor="middle">Paddle-tail soft plastic</Label>
      <Label x={135} y={170} anchor="middle">Lift, then let it fall to the bottom</Label>
    </>
  )
}


/** Bank sinker: a rounded teardrop of lead hanging from its eye at (cx, y). */
function BankSinker({ cx, y, size = 1 }: P & { cx: number; y: number; size?: number }) {
  const k = size
  return (
    <g data-part="sinker">
      <circle cx={cx} cy={y + 2} r={2.8} fill="none" stroke={LEAD} strokeWidth={1.5} />
      <path
        d={`M ${cx} ${y + 5} C ${cx + 5 * k} ${y + 9 * k} ${cx + 10 * k} ${y + 20 * k} ${cx + 6 * k} ${y + 27 * k} C ${cx + 3 * k} ${y + 31 * k} ${cx - 3 * k} ${y + 31 * k} ${cx - 6 * k} ${y + 27 * k} C ${cx - 10 * k} ${y + 20 * k} ${cx - 5 * k} ${y + 9 * k} ${cx} ${y + 5} Z`}
        fill={LEAD}
      />
    </g>
  )
}

/** Brass three-way swivel centered at (cx, cy): eyes up-left, down and right. */
function ThreeWay({ cx, cy }: P & { cx: number; cy: number }) {
  return (
    <g data-part="swivel">
      <circle cx={cx - 9} cy={cy - 9} r={3} {...outline} fill="none" />
      <circle cx={cx} cy={cy + 11} r={3} {...outline} fill="none" />
      <circle cx={cx + 12} cy={cy} r={3} {...outline} fill="none" />
      <circle cx={cx} cy={cy} r={5.6} {...outline} />
    </g>
  )
}

/** Inline trolling sinker: a torpedo of lead with an eye at each end,
 * from (x1, y1) to (x2, y2). */
function TrollingSinker({ x1, y1, x2, y2 }: P & { x1: number; y1: number; x2: number; y2: number }) {
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI
  const length = Math.hypot(x2 - x1, y2 - y1)
  return (
    <g data-part="sinker" transform={`translate(${x1} ${y1}) rotate(${angle.toFixed(1)})`}>
      <path d={`M 0 0 h 4 M ${length - 4} 0 h 4`} stroke={LEAD} strokeWidth={1.6} strokeLinecap="round" />
      <path d={`M 4 0 C 8 -6 ${length * 0.6} -6.5 ${length - 4} 0 C ${length * 0.6} 6.5 8 6 4 0 Z`} fill={LEAD} />
    </g>
  )
}

/** A chrome trolling spoon, nose at (x, y), trailing a J hook. */
function Spoon({ x, y }: P & { x: number; y: number }) {
  return (
    <g data-part="bait">
      <circle cx={x - 0.4} cy={y} r={2.6} fill="none" stroke={INK} strokeWidth={1.3} />
      <path
        d={`M ${x + 2} ${y} C ${x + 10} ${y - 8} ${x + 34} ${y - 10} ${x + 42} ${y - 2} C ${x + 44} ${y + 2} ${x + 40} ${y + 7} ${x + 32} ${y + 8} C ${x + 20} ${y + 9} ${x + 8} ${y + 5} ${x + 2} ${y} Z`}
        {...outline}
      />
      {/* The dished face that makes it flash */}
      <path d={`M ${x + 9} ${y - 0.5} C ${x + 18} ${y - 5} ${x + 30} ${y - 5} ${x + 37} ${y - 1.5}`} fill="none" stroke={INK} strokeWidth={1} opacity={0.5} strokeLinecap="round" />
      <circle cx={x + 43.4} cy={y - 1} r={2.4} fill="none" stroke={INK} strokeWidth={1.2} />
      <g transform={`translate(${x + 45} ${y - 1}) rotate(-62) scale(0.62) translate(${-(x + 45)} ${-(y - 1)})`}>
        <Hook x={x + 45} y={y - 4.4} />
      </g>
    </g>
  )
}

/** A strip of squid trailing from a hook, from (x, y) to the right. */
function SquidStrip({ x, y }: { x: number; y: number }) {
  return (
    <path
      d={`M ${x} ${y - 3} C ${x + 14} ${y - 5} ${x + 26} ${y - 1} ${x + 40} ${y + 3} C ${x + 28} ${y + 2} ${x + 30} ${y + 6} ${x + 40} ${y + 8} C ${x + 26} ${y + 7} ${x + 12} ${y + 5} ${x} ${y + 3} Z`}
      data-part="bait"
      {...baitStyle}
    />
  )
}

/** A sabiki fly: a tiny gold hook dressed with pink and white fish skin,
 * hanging from its dropper at (x, y). */
function SabikiFly({ x, y }: { x: number; y: number }) {
  return (
    <g data-part="bait">
      {/* A wisp of fish skin over a tiny hook */}
      <path d={`M ${x - 1} ${y + 3} C ${x - 5} ${y + 9} ${x - 4} ${y + 15} ${x + 1} ${y + 17} C ${x + 3} ${y + 12} ${x + 2} ${y + 8} ${x - 1} ${y + 3} Z`} fill={ACCENT} />
      <path d={`M ${x} ${y} V ${y + 12} a 3 3 0 0 0 6 0 V ${y + 9}`} fill="none" stroke={INK} strokeWidth={1.2} strokeLinecap="round" />
    </g>
  )
}

function Trolling({ p, box }: P & { box: Box }) {
  return (
    <>
      <Surface p={p} box={box} surface={28} />
      {/* The boat or kayak is off to the left, moving away */}
      <MainLine d="M 0 6 C 40 24 80 60 112 86" />
      <TrollingSinker p={p} x1={112} y1={86} x2={146} y2={98} />
      <Leader d="M 146 98 C 176 108 204 114 222 116" />
      <g data-part="leader"><Wire d="M 222 116 L 246 118" width={1.4} /></g>
      <Spoon p={p} x={248} y={118} />
      <path d="M 196 16 H 150" {...motion} />
      <path d="M 146 16 l 6 -3.5 v 7 Z" className="fill-text-muted" />
      <Label x={202} y={20}>Boat or kayak, 3–6 kt</Label>
      <Label x={8} y={64}>Main line</Label>
      <Label x={58} y={120}>Inline trolling sinker</Label>
      <Label x={188} y={98} anchor="middle">6–15 ft leader</Label>
      <Label x={234} y={138} anchor="middle">Wire</Label>
      <Label x={268} y={102} anchor="middle">Spoon</Label>
      <Label x={10} y={170}>Runs deep and steady; strikes come in the turns</Label>
    </>
  )
}

function Drift({ p, box }: P & { box: Box }) {
  return (
    <>
      <Bottom p={p} box={box} floor={150} />
      <MainLine d="M 20 0 C 50 30 82 74 101 97" />
      <ThreeWay p={p} cx={110} cy={104} />
      <MainLine d="M 110 116 V 120" />
      <BankSinker p={p} cx={110} y={120} />
      <Leader d="M 122 104 C 160 106 200 112 236 114" />
      <SquidStrip x={250} y={130} />
      <Hook x={238} y={112} />
      <path d="M 196 20 H 246" {...motion} />
      <path d="M 250 20 l -6 -3.5 v 7 Z" className="fill-text-muted" />
      <Label x={192} y={24} anchor="end">Drifting with wind or tide</Label>
      <Label x={124} y={86}>Three-way swivel</Label>
      <Label x={98} y={124} anchor="end">Light dropper</Label>
      <Label x={98} y={141} anchor="end">Sinker on bottom</Label>
      <Label x={180} y={124} anchor="middle">24–36 in leader</Label>
      <Label x={312} y={104} anchor="end">Squid strip</Label>
    </>
  )
}

function Sabiki({ p, box }: P & { box: Box }) {
  const droppers = [30, 52, 74, 96, 118, 140]
  return (
    <>
      <Bottom p={p} box={box} floor={176} />
      <MainLine d="M 110 0 V 6" />
      <Swivel p={p} x={110} y={6} vertical />
      <MainLine d="M 110 30 V 150" />
      {droppers.map((y, index) => (
        <g key={y}>
          <MainLine d={`M 110 ${y} q 6 1 10 5`} />
          {index === 1 || index === 4 ? (
            <g transform={`translate(${118} ${y + 10}) scale(0.42)`}>
              <Baitfish p={p} x={0} y={0} />
            </g>
          ) : (
            <SabikiFly x={120} y={y + 4} />
          )}
        </g>
      ))}
      <Wire d="M 110 150 c -3.5 0 -4 3 -4 6 V 160 c 0 3 4 3 4 0 V 154" width={1.2} />
      <BankSinker p={p} cx={110} y={158} size={0.6} />
      <Label x={128} y={14}>Swivel to main line</Label>
      <Label x={176} y={64}>6 tiny flies on</Label>
      <Label x={176} y={78}>short droppers</Label>
      <Label x={176} y={124}>Bait loads up</Label>
      <Label x={96} y={170} anchor="end">1–2 oz sinker</Label>
    </>
  )
}

/** A crimp sleeve, centred on (x, y), lying along the line. */
function Crimp({ x, y }: { x: number; y: number }) {
  return (
    <g data-part="crimp">
      <rect x={x - 4.5} y={y - 3} width={9} height={6} rx={1.4} {...outline} />
      <path d={`M ${x} ${y - 3} V ${y + 3}`} stroke={INK} strokeWidth={1} />
    </g>
  )
}

/** A deep-drop light: a battery strobe that clips on above the hooks. */
function DropLight({ x, y }: { x: number; y: number }) {
  return (
    <g data-part="light">
      <circle cx={x} cy={y + 11} r={11} fill="var(--color-primary)" opacity={0.18} />
      <rect x={x - 4.2} y={y} width={8.4} height={22} rx={4} {...outline} />
      <rect x={x - 2} y={y + 7} width={4} height={8} rx={2} fill="var(--color-primary)" />
    </g>
  )
}

function DeepDrop({ p, box }: P & { box: Box }) {
  const droppers = [70, 98, 126]
  return (
    <>
      <Bottom p={p} box={box} floor={172} />
      <MainLine d="M 110 0 V 8" />
      <Swivel p={p} x={110} y={8} vertical />
      <MainLine d="M 110 32 V 38" />
      <DropLight x={110} y={38} />
      <MainLine d="M 110 60 V 140" />
      {droppers.map((y) => (
        <g key={y}>
          <MainLine d={`M 110 ${y} c 7 -5 14 -3 15 2`} />
          <g transform={`translate(125 ${y - 1}) scale(0.6)`}>
            <Hook x={0} y={0} kind="circle" />
            <SquidStrip x={8} y={34} />
          </g>
        </g>
      ))}
      <Wire d="M 110 140 c -3.5 0 -4 3 -4 6 V 150 c 0 3 4 3 4 0 V 144" width={1.2} />
      <BankSinker p={p} cx={110} y={146} size={0.85} />
      <Label x={128} y={18}>Braid to an electric reel</Label>
      <Label x={124} y={50}>Deep-drop light</Label>
      <Label x={176} y={84}>Circle hooks on</Label>
      <Label x={176} y={98}>3–5 dropper loops</Label>
      <Label x={176} y={140}>Squid strips</Label>
      <Label x={96} y={96} anchor="end">Heavy mono</Label>
      <Label x={96} y={110} anchor="end">backbone</Label>
      <Label x={96} y={162} anchor="end">2–5 lb sinker</Label>
    </>
  )
}

function Shark({ p, box }: P & { box: Box }) {
  return (
    <>
      <Bottom p={p} box={box} floor={150} />
      <MainLine d="M 6 14 L 58 96 Q 72 118 92 122" />
      <SinkerSlide cx={54} y={91} />
      <Pyramid cx={54} y={106} />
      <g transform="translate(94 122) scale(1.25) translate(-94 -122)">
        <Swivel p={p} x={94} y={122} />
      </g>
      {/* Heavy mono to a crimp, then the cable bite leader */}
      <Leader d="M 124 122 C 150 124 172 127 188 128" />
      <Crimp x={192} y={128} />
      <g data-part="leader"><Wire d="M 196 128 C 214 127 232 120 246 113" width={2.2} /></g>
      <Crimp x={249} y={111.5} />
      <g transform="translate(270 140) scale(1.25) translate(-270 -140)">
        <CutBait p={p} cx={270} cy={140} />
      </g>
      <Hook x={254} y={108} kind="circle" />
      <Label x={14} y={40}>Main line, 50–80 lb</Label>
      <Label x={72} y={90}>Slide + 6–10 oz sinker</Label>
      <Label x={100} y={108} anchor="middle">Big swivel</Label>
      <Label x={156} y={140} anchor="middle">6–10 ft heavy mono</Label>
      <Label x={214} y={112} anchor="middle">Cable</Label>
      <Label x={312} y={70} anchor="end">Non-offset circle</Label>
      <Label x={312} y={84} anchor="end">hook, fish chunk</Label>
    </>
  )
}

/** A fly rig: thick fly line, a loop-to-loop join, a leader that tapers
 * thinner toward the fly, a tippet knot, and a Clouser-style streamer
 * riding hook point up. */
function Fly({ p, box }: P & { box: Box }) {
  const line = 'M 0 8 C 30 14 60 40 96 70'
  return (
    <>
      <Surface p={p} box={box} surface={34} />
      {/* Fly line: thick and brightly colored, so you can see it on the water */}
      <g data-part="flyline" fill="none" strokeLinecap="round">
        <path d={line} strokeWidth={10} stroke="transparent" pointerEvents="stroke" />
        <path d={line} strokeWidth={3.6} stroke="var(--color-amber)" />
      </g>
      {/* Loop to loop */}
      <ellipse cx={100} cy={73} rx={5} ry={3.2} fill="none" stroke="var(--color-amber)" strokeWidth={2.2} transform="rotate(35 100 73)" />
      <ellipse cx={106} cy={77} rx={5} ry={3} fill="none" strokeWidth={1.6} className="stroke-primary" transform="rotate(35 106 77)" />
      {/* Tapered leader: heavy butt to a fine end */}
      <g data-part="leader" fill="none" strokeLinecap="round">
        <path d="M 110 80 C 135 90 165 96 196 100" strokeWidth={10} stroke="transparent" pointerEvents="stroke" />
        <path d="M 110 80 C 122 85 134 89 148 92" strokeWidth={2.4} className="stroke-primary" />
        <path d="M 148 92 C 165 96 180 98 196 100" strokeWidth={1.4} className="stroke-primary" />
      </g>
      {/* Double uni joining leader and tippet, then the fine tippet */}
      <g data-part="tippet">
        <rect x={194} y={97} width={9} height={6} rx={2} {...outline} />
        <path d="M 203 100 C 212 100 220 101 230 102" fill="none" strokeWidth={10} stroke="transparent" pointerEvents="stroke" />
        <path d="M 203 100 C 212 100 220 101 230 102" fill="none" strokeWidth={0.9} className="stroke-text-muted" />
      </g>
      {/* Clouser-style streamer: dumbbell eyes behind the hook eye, a
          white bucktail belly and chartreuse back over the point-up hook */}
      <g data-part="bait">
        <path d="M 236 100 C 262 84 292 84 316 96 C 292 104 264 108 236 108 Z" {...baitStyle} />
        <path d="M 250 96 C 270 90 292 90 308 95" fill="none" stroke={ACCENT} strokeWidth={1} opacity={0.7} />
        {/* Dumbbell eyes behind the hook eye */}
        <circle cx={240} cy={104} r={4.6} fill={ACCENT} />
        <circle cx={240} cy={104} r={1.8} fill={PAPER} />
      </g>
      <g data-part="hook">
        <circle cx={230} cy={102} r={2.6} fill="none" stroke={INK} strokeWidth={1.4} />
        <path d="M 233 104 H 278 Q 290 104 290 92 Q 290 83 280 83" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" />
        <path d="M 284 83 l 3.5 3.5" stroke={INK} strokeWidth={1.4} strokeLinecap="round" />
      </g>
      {/* How it's fished: stripped back in short pulls */}
      {[150, 190, 230].map((x) => (
        <path key={x} d={`M ${x + 24} 140 H ${x}`} {...motion} />
      ))}
      <path d="M 146 140 l 6 -3.5 v 7 Z" className="fill-text-muted" />
      <Label x={20} y={52}>Fly line</Label>
      <Label x={70} y={100} anchor="middle">Loop to loop</Label>
      <Label x={176} y={86} anchor="middle">9 ft tapered leader</Label>
      <Label x={200} y={124} anchor="middle">Tippet knot</Label>
      <Label x={312} y={72} anchor="end">Streamer fly</Label>
      <Label x={190} y={164} anchor="middle">Strip it back in short pulls</Label>
    </>
  )
}

const DESCRIPTIONS: Record<RigId, string> = {
  fish_finder:
    'Fish-finder rig on a sand bottom: a pyramid sinker on a slide moves freely on the main line, above a bead, a swivel, a long leader and a circle hook with cut bait.',
  hi_lo:
    'Hi-lo rig: a snap swivel at the top, two short droppers with hooks and shrimp 12 to 18 inches apart, and a pyramid sinker on the bottom.',
  pompano:
    'Pompano rig: a hi-lo rig with a small chartreuse float on each dropper above the hook, sand fleas for bait, and a pyramid sinker on the bottom.',
  knocker:
    'Knocker rig: main line, swivel, short leader, and an egg sinker that slides down to rest on the hook eye, holding cut bait to the bottom.',
  popping_cork:
    'Popping-cork rig: a cork floating at the surface with clacker beads below it, a swivel, a fluorocarbon leader and a hook with a live shrimp.',
  float:
    'Float rig: bobber stop and bead, a red and white slip float at the surface, split shot, swivel, leader and a hook with a live finger mullet.',
  trolling:
    'Trolling rig: the main line runs down from a moving boat to an inline trolling sinker, then a long leader and a short wire bite leader to a chrome spoon.',
  drift:
    'Drift rig: a three-way swivel, a short light dropper to a bank sinker on the bottom, and a long leader to a hook with a squid strip, drifting with the wind or tide.',
  deep_drop:
    'Deep-drop rig: braid from an electric reel to a swivel, a glowing deep-drop light, a heavy mono backbone with circle hooks and squid strips on three dropper loops, and a heavy bank sinker on the bottom.',
  shark:
    'Shark rig on a sand bottom: the main line through a sinker slide with a pyramid sinker, a big swivel, heavy mono to a crimp, a cable bite leader, and a large non-offset circle hook with a fish chunk.',
  sabiki:
    'Sabiki rig: a swivel at the top, six tiny flies on short droppers, two with baitfish on them, and a small sinker clipped to the bottom.',
  fly: 'Fly rig: a thick orange fly line joined loop to loop to a tapered leader, a knot to a fine tippet, and a white and chartreuse streamer fly with red eyes, riding hook point up, stripped back in short pulls.',
  jig: 'Jig: a leader tied with a loop knot to a painted jig head with a paddle-tail soft plastic, the hook point riding up, hopped along the bottom.',
}

// Every drawing sits on the same 320x180 canvas at the same scale (so
// hooks, sinkers and labels match from rig to rig), shifted so it is
// centered.
const VIEWBOX: Record<RigId, Box> = {
  fish_finder: [0, 0, 320, 180],
  hi_lo: [12, 0, 320, 180],
  pompano: [12, 0, 320, 180],
  knocker: [0, -10, 320, 180],
  popping_cork: [20, 0, 320, 180],
  float: [20, 0, 320, 180],
  jig: [0, 8, 320, 180],
  trolling: [0, 0, 320, 180],
  drift: [0, 0, 320, 180],
  sabiki: [12, 0, 320, 180],
  deep_drop: [12, 0, 320, 180],
  shark: [0, 0, 320, 180],
  fly: [0, 0, 320, 180],
}

const DRAWINGS: Record<RigId, (props: P & { box: Box }) => React.ReactNode> = {
  fish_finder: (props) => <FishFinder {...props} />,
  hi_lo: (props) => <HiLo {...props} />,
  pompano: (props) => <HiLo {...props} floats />,
  knocker: (props) => <Knocker {...props} />,
  popping_cork: (props) => <PoppingCork {...props} />,
  float: (props) => <Float {...props} />,
  jig: (props) => <Jig {...props} />,
  trolling: (props) => <Trolling {...props} />,
  drift: (props) => <Drift {...props} />,
  sabiki: (props) => <Sabiki {...props} />,
  deep_drop: (props) => <DeepDrop {...props} />,
  shark: (props) => <Shark {...props} />,
  fly: (props) => <Fly {...props} />,
}

export function RigDiagram({ id, className }: { id: RigId; className?: string }) {
  const p = `rig${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const box = VIEWBOX[id]
  return (
    <svg viewBox={box.join(' ')} role="img" aria-label={localizeText(DESCRIPTIONS[id], requestUnits())} className={className}>
      {DRAWINGS[id]({ p, box })}
    </svg>
  )
}
