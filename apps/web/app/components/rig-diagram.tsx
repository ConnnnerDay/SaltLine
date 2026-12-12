import { useId } from 'react'
import { requestUnits } from '@/lib/request-units'
import { localizeText } from '@/lib/units'
import type { RigId } from '@/lib/rigs'

/**
 * Original illustrations of each terminal rig (lib/rigs.ts), drawn to
 * look like the real tackle: steel hooks with a barb, brass barrel
 * swivels, shaded lead sinkers, glossy beads and foam floats, and the
 * bait on the hook. Each rig sits where it fishes: on a sand bottom, or
 * hanging under the surface. Every part is labeled.
 *
 * Tackle keeps its own colors (lead is gray, brass is gold) in both
 * themes; the water, line and labels use theme tokens. The leader stays
 * in the primary color so it reads apart from the main line, as in the
 * tying steps. Each is `role="img"` with a plain description; the steps
 * beside it say the same in words.
 */

// ---------------------------------------------------------------- colors

const STEEL = { dark: '#3d464e', mid: '#7d8a95', light: '#e9eef2' }
const BRASS = { dark: '#7a5a1e', mid: '#b8923f', light: '#f2dc96' }
const LEAD = { dark: '#4c545b', mid: '#7f8992', light: '#b8c1c8' }

/** Gradient ids are per drawing (several can share a page, and one may
 * sit inside a closed <details>, where another's defs wouldn't render). */
type P = { p: string }
const url = (p: string, name: string) => `url(#${p}-${name})`

function Defs({ p }: P) {
  return (
    <defs>
      <linearGradient id={`${p}-water`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" style={{ stopColor: 'var(--color-primary)' }} stopOpacity="0.02" />
        <stop offset="1" style={{ stopColor: 'var(--color-primary)' }} stopOpacity="0.13" />
      </linearGradient>
      <linearGradient id={`${p}-sky`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" style={{ stopColor: 'var(--color-text-muted)' }} stopOpacity="0" />
        <stop offset="1" style={{ stopColor: 'var(--color-text-muted)' }} stopOpacity="0.06" />
      </linearGradient>
      <linearGradient id={`${p}-sand`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#d9c497" stopOpacity="0.55" />
        <stop offset="1" stopColor="#a98f5c" stopOpacity="0.35" />
      </linearGradient>
      <linearGradient id={`${p}-brass`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={BRASS.light} />
        <stop offset="0.45" stopColor={BRASS.mid} />
        <stop offset="1" stopColor={BRASS.dark} />
      </linearGradient>
      <radialGradient id={`${p}-lead`} cx="0.35" cy="0.3" r="0.8">
        <stop offset="0" stopColor={LEAD.light} />
        <stop offset="0.55" stopColor={LEAD.mid} />
        <stop offset="1" stopColor={LEAD.dark} />
      </radialGradient>
      <radialGradient id={`${p}-bead`} cx="0.35" cy="0.3" r="0.75">
        <stop offset="0" stopColor="#ffb3a1" />
        <stop offset="0.45" stopColor="#e5483a" />
        <stop offset="1" stopColor="#8e1d16" />
      </radialGradient>
      <radialGradient id={`${p}-chartreuse`} cx="0.35" cy="0.3" r="0.8">
        <stop offset="0" stopColor="#f5ffb8" />
        <stop offset="0.5" stopColor="#c6e33a" />
        <stop offset="1" stopColor="#6f8a12" />
      </radialGradient>
      <linearGradient id={`${p}-orange`} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#ffb25c" />
        <stop offset="0.4" stopColor="#f47c20" />
        <stop offset="1" stopColor="#b14d06" />
      </linearGradient>
      <linearGradient id={`${p}-white`} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset="0.55" stopColor="#e4e8ea" />
        <stop offset="1" stopColor="#a9b2b8" />
      </linearGradient>
      <linearGradient id={`${p}-red`} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#ff7a6e" />
        <stop offset="0.45" stopColor="#d92d20" />
        <stop offset="1" stopColor="#7c120b" />
      </linearGradient>
      <linearGradient id={`${p}-plastic`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#5b3a1f" />
        <stop offset="0.35" stopColor="#a86a34" />
        <stop offset="0.7" stopColor="#d9b48a" />
        <stop offset="1" stopColor="#f3e6d2" />
      </linearGradient>
      <linearGradient id={`${p}-chrome`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset="0.3" stopColor="#a6b1b9" />
        <stop offset="0.55" stopColor="#eef2f4" />
        <stop offset="1" stopColor="#5e6a73" />
      </linearGradient>
      <linearGradient id={`${p}-mullet`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#47596a" />
        <stop offset="0.45" stopColor="#a9b8c4" />
        <stop offset="1" stopColor="#f1f4f6" />
      </linearGradient>
      <linearGradient id={`${p}-flesh`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#e9a0a0" />
        <stop offset="1" stopColor="#b3484e" />
      </linearGradient>
      <linearGradient id={`${p}-shrimp`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#d8cdb8" stopOpacity="0.95" />
        <stop offset="1" stopColor="#9c8c72" stopOpacity="0.95" />
      </linearGradient>
    </defs>
  )
}

// ---------------------------------------------------------- the setting

/** Open water over a sand bottom whose top edge is at `floor`. */
function Bottom({ p, box, floor }: P & { box: Box; floor: number }) {
  const [x, y, w, h] = box
  const grains = []
  for (let i = 0; i < 46; i++) {
    // A fixed scatter (no Math.random: the same picture every render).
    const gx = x + ((i * 53) % w)
    const gy = floor + 5 + ((i * 29) % Math.max(1, y + h - floor - 7))
    grains.push(<circle key={i} cx={gx} cy={gy} r={i % 3 === 0 ? 0.9 : 0.6} fill="#7a6644" opacity={0.35} />)
  }
  return (
    <g aria-hidden="true">
      <rect x={x} y={y} width={w} height={h} fill={url(p, 'water')} />
      <path
        d={`M ${x} ${floor} q 40 -4 80 0 t 80 0 t 80 0 t 80 0 t 80 0 V ${y + h} H ${x} Z`}
        fill={url(p, 'sand')}
      />
      {grains}
    </g>
  )
}

/** Air above, water below the surface at `surface`. */
function Surface({ p, box, surface }: P & { box: Box; surface: number }) {
  const [x, y, w, h] = box
  return (
    <g aria-hidden="true">
      <rect x={x} y={y} width={w} height={surface - y} fill={url(p, 'sky')} />
      <rect x={x} y={surface} width={w} height={y + h - surface} fill={url(p, 'water')} />
      <path
        d={`M ${x} ${surface} q 10 -2.5 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0`}
        fill="none"
        strokeWidth={1.1}
        className="stroke-primary"
        opacity={0.55}
      />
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
      strokeWidth={2.4}
      strokeLinejoin="round"
      strokeOpacity={0.6}
      paintOrder="stroke"
      className="fill-text-muted stroke-bg text-[11.5px] font-medium"
    >
      {/* "18–36 in leader" reads "46–91 cm leader" for metric readers. */}
      {localizeText(children, requestUnits())}
    </text>
  )
}

/** Monofilament or braid: thin, with a faint sheen. */
function MainLine({ d }: { d: string }) {
  return (
    <g data-part="line" fill="none" strokeLinecap="round">
      {/* A wide invisible stroke so the thin line is easy to tap. */}
      <path d={d} strokeWidth={10} stroke="transparent" pointerEvents="stroke" />
      <path d={d} strokeWidth={1.4} className="stroke-text-muted" />
      <path d={d} strokeWidth={0.5} stroke="#ffffff" opacity={0.25} />
    </g>
  )
}

/** Fluorocarbon leader: a little heavier, in the primary color. */
function Leader({ d }: { d: string }) {
  return (
    <g data-part="leader" fill="none" strokeLinecap="round">
      <path d={d} strokeWidth={10} stroke="transparent" pointerEvents="stroke" />
      <path d={d} strokeWidth={1.9} className="stroke-primary" opacity={0.9} />
      <path d={d} strokeWidth={0.6} stroke="#ffffff" opacity={0.35} />
    </g>
  )
}

function Pointer({ d }: { d: string }) {
  return <path d={d} fill="none" strokeWidth={1} className="stroke-text-muted" opacity={0.5} />
}

// ------------------------------------------------------------- hardware

/** Draws `d` as polished wire: a dark edge, steel body and a highlight. */
export function Wire({ d, width, color = STEEL }: { d: string; width: number; color?: typeof STEEL }) {
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} strokeWidth={width + 0.9} stroke={color.dark} />
      <path d={d} strokeWidth={width} stroke={color.mid} />
      <path d={d} strokeWidth={width * 0.32} stroke={color.light} opacity={0.85} transform="translate(-0.45 -0.35)" />
    </g>
  )
}

/**
 * A hook hanging from its eye at (x, y), point to the right; about 22
 * wide and 40 tall. "J": a straight point with the barb inside it.
 * "circle": the point curls back toward the shank (it hooks the corner
 * of the mouth as the fish swims off, so circle hooks are set by
 * reeling, not jerking).
 */
export function Hook({ x, y, kind = 'j' }: { x: number; y: number; kind?: 'j' | 'circle' }) {
  const eye = <Wire d={`M ${x} ${y + 3.4} a 3.4 3.4 0 1 1 0.01 0`} width={1.5} />
  if (kind === 'circle') {
    return (
      <g data-part="hook">
        {eye}
        <Wire d={`M ${x} ${y + 3.4} V ${y + 22} A 10.5 10.5 0 0 0 ${x + 21} ${y + 22} C ${x + 21} ${y + 14} ${x + 17} ${y + 11.5} ${x + 11} ${y + 13}`} width={2.2} />
        {/* Point and barb */}
        <path d={`M ${x + 12.5} ${y + 11.6} L ${x + 7} ${y + 13.6} L ${x + 12.8} ${y + 14.6} Z`} fill={STEEL.mid} stroke={STEEL.dark} strokeWidth={0.6} strokeLinejoin="round" />
        <path d={`M ${x + 13.4} ${y + 14} l 0.6 3.6 l 1.6 -2.6 Z`} fill={STEEL.mid} stroke={STEEL.dark} strokeWidth={0.5} />
      </g>
    )
  }
  return (
    <g data-part="hook">
      {eye}
      <Wire d={`M ${x} ${y + 3.4} V ${y + 30} A 8.5 8.5 0 0 0 ${x + 17} ${y + 30} V ${y + 21}`} width={2.2} />
      {/* Needle point and the barb on its inside */}
      <path d={`M ${x + 15.6} ${y + 21.4} L ${x + 17} ${y + 13.5} L ${x + 18.4} ${y + 21.4} Z`} fill={STEEL.mid} stroke={STEEL.dark} strokeWidth={0.6} strokeLinejoin="round" />
      <path d={`M ${x + 15.8} ${y + 20} L ${x + 12.6} ${y + 24.8} L ${x + 16} ${y + 23.2} Z`} fill={STEEL.mid} stroke={STEEL.dark} strokeWidth={0.5} strokeLinejoin="round" />
    </g>
  )
}

/** Brass barrel swivel from (x, y), 24 long; `vertical` hangs it down. */
function Swivel({ p, x, y, vertical = false }: P & { x: number; y: number; vertical?: boolean }) {
  return (
    <g data-part="swivel" transform={vertical ? `rotate(90 ${x} ${y})` : undefined}>
      <Wire d={`M ${x + 6.5} ${y} a 3.2 3.2 0 1 0 -6.4 0 a 3.2 3.2 0 1 0 6.4 0`} width={1.3} color={BRASS} />
      <Wire d={`M ${x + 24} ${y} a 3.2 3.2 0 1 0 -6.4 0 a 3.2 3.2 0 1 0 6.4 0`} width={1.3} color={BRASS} />
      <rect x={x + 6} y={y - 3.6} width={12} height={7.2} rx={3.4} fill={url(p, 'brass')} stroke={BRASS.dark} strokeWidth={0.6} />
      {/* The barrel's crimped waist */}
      <path d={`M ${x + 12} ${y - 3.4} V ${y + 3.4}`} stroke={BRASS.dark} strokeWidth={0.7} opacity={0.7} />
    </g>
  )
}

/** Pyramid sinker hanging from its eye at (cx, y), resting point-up on sand. */
function Pyramid({ cx, y }: { cx: number; y: number }) {
  return (
    <g data-part="sinker">
      <Wire d={`M ${cx} ${y + 3} a 3 3 0 1 1 0.01 0`} width={1.2} />
      {/* Two faces of the pyramid catch the light differently. */}
      <path d={`M ${cx} ${y + 5} L ${cx - 13} ${y + 32} L ${cx + 2} ${y + 34} Z`} fill={LEAD.light} />
      <path d={`M ${cx} ${y + 5} L ${cx + 2} ${y + 34} L ${cx + 13} ${y + 31} Z`} fill={LEAD.dark} />
      <path d={`M ${cx} ${y + 5} L ${cx - 13} ${y + 32} L ${cx + 2} ${y + 34} L ${cx + 13} ${y + 31} Z`} fill="none" stroke="#2f3439" strokeWidth={0.7} strokeLinejoin="round" />
      <path d={`M ${cx} ${y + 6} L ${cx - 8} ${y + 24}`} stroke="#ffffff" strokeWidth={0.8} opacity={0.4} strokeLinecap="round" />
    </g>
  )
}

/** Egg sinker centered at (cx, cy), threaded on the line. */
function EggSinker({ p, cx, cy, rx = 14, ry = 9 }: P & { cx: number; cy: number; rx?: number; ry?: number }) {
  return (
    <g data-part="sinker">
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={url(p, 'lead')} stroke="#2f3439" strokeWidth={0.7} />
      <ellipse cx={cx - rx * 0.35} cy={cy - ry * 0.45} rx={rx * 0.35} ry={ry * 0.18} fill="#ffffff" opacity={0.35} />
    </g>
  )
}

/** Split shot pinched on the line at (cx, cy). */
function SplitShot({ p, cx, cy }: P & { cx: number; cy: number }) {
  return (
    <g data-part="sinker">
      <circle cx={cx} cy={cy} r={4.2} fill={url(p, 'lead')} stroke="#2f3439" strokeWidth={0.6} />
      <path d={`M ${cx - 4} ${cy} H ${cx + 4}`} stroke="#2f3439" strokeWidth={0.7} />
    </g>
  )
}

/** Glossy plastic bead threaded at (cx, cy). */
function Bead({ p, cx, cy, r = 4.4 }: P & { cx: number; cy: number; r?: number }) {
  return (
    <g data-part="bead">
      <circle cx={cx} cy={cy} r={r} fill={url(p, 'bead')} />
      <circle cx={cx - r * 0.35} cy={cy - r * 0.4} r={r * 0.28} fill="#ffffff" opacity={0.8} />
    </g>
  )
}

/** Sinker slide: a plastic sleeve that rides the line, with a snap the
 * sinker clips to. Sleeve centered on (cx, y). */
function SinkerSlide({ cx, y }: { cx: number; y: number }) {
  return (
    <g data-part="slide">
      <rect x={cx - 10} y={y - 3.6} width={20} height={7.2} rx={3.4} fill="#22272b" stroke="#0e1113" strokeWidth={0.6} />
      <rect x={cx - 8.5} y={y - 2.6} width={17} height={1.6} rx={0.8} fill="#ffffff" opacity={0.25} />
      <Wire d={`M ${cx} ${y + 3.6} V ${y + 9} c -3.5 0 -3.5 6 0 6 c 3.5 0 3.5 -6 0 -6`} width={1} />
    </g>
  )
}

// ----------------------------------------------------------------- bait

/** A chunk of cut mullet, skin side up, centered on (cx, cy): the hook
 * goes through it once, point showing. */
function CutBait({ p, cx, cy }: P & { cx: number; cy: number }) {
  return (
    <g data-part="bait">
      <path
        d={`M ${cx - 11} ${cy - 4} C ${cx - 8} ${cy - 8} ${cx + 6} ${cy - 9} ${cx + 11} ${cy - 5} L ${cx + 12} ${cy + 4} C ${cx + 6} ${cy + 8} ${cx - 7} ${cy + 8} ${cx - 12} ${cy + 4} Z`}
        fill={url(p, 'mullet')}
        stroke="#3b4752"
        strokeWidth={0.6}
        strokeLinejoin="round"
      />
      {/* Cut ends show red flesh */}
      <path d={`M ${cx + 11} ${cy - 5} L ${cx + 12} ${cy + 4} C ${cx + 14} ${cy + 2} ${cx + 14} ${cy - 3} ${cx + 11} ${cy - 5} Z`} fill={url(p, 'flesh')} />
      <path d={`M ${cx - 11} ${cy - 4} L ${cx - 12} ${cy + 4} C ${cx - 14} ${cy + 2} ${cx - 14} ${cy - 2} ${cx - 11} ${cy - 4} Z`} fill={url(p, 'flesh')} />
      {/* Scale rows */}
      <path d={`M ${cx - 9} ${cy - 2} q 4 -1.6 8 0 t 8 0 M ${cx - 8} ${cy + 2} q 4 -1.6 8 0 t 8 0`} fill="none" stroke="#5c6c7a" strokeWidth={0.5} opacity={0.7} />
    </g>
  )
}

/** A piece of peeled shrimp threaded on a hook, around (x, y). */
function ShrimpPiece({ x, y }: { x: number; y: number }) {
  return (
    <g data-part="bait">
      <path d={`M ${x - 6} ${y - 6} c 4 -6 14 -5 15 3 c 1 6 -6 10 -11 8 c 4 -1 6 -4 5 -7 c -1 -3 -6 -4 -9 -4 Z`} fill="#f1c9b4" stroke="#c07e63" strokeWidth={0.6} />
      <path d={`M ${x - 1} ${y - 9} q 1.5 3 0 6 M ${x + 4} ${y - 8} q 1.5 3 0 6`} fill="none" stroke="#c07e63" strokeWidth={0.5} />
    </g>
  )
}

/** A sand flea (mole crab), the classic pompano bait, around (x, y). */
function SandFlea({ x, y }: { x: number; y: number }) {
  return (
    <g data-part="bait">
      <ellipse cx={x} cy={y} rx={7} ry={4.8} fill="#b5ab97" stroke="#776d5a" strokeWidth={0.6} />
      <path d={`M ${x - 4} ${y - 4} q 1 4 0 8 M ${x} ${y - 4.6} q 1 4.6 0 9.2 M ${x + 4} ${y - 4} q 1 4 0 8`} fill="none" stroke="#776d5a" strokeWidth={0.5} />
      <path d={`M ${x - 5} ${y + 4} l -2 3 M ${x - 1} ${y + 4.5} l -1 3 M ${x + 3} ${y + 4.3} l 0 3`} stroke="#776d5a" strokeWidth={0.7} strokeLinecap="round" />
    </g>
  )
}

/** A live shrimp hooked under the horn, head at (x, y), facing right. */
function LiveShrimp({ p, x, y }: P & { x: number; y: number }) {
  return (
    <g data-part="bait">
      {/* Antennae */}
      <path d={`M ${x + 6} ${y - 1} c 10 -8 20 -9 30 -6 M ${x + 6} ${y} c 12 -3 22 0 30 4`} fill="none" stroke="#a89a80" strokeWidth={0.6} />
      {/* Body: head, then segments curling down to the tail fan */}
      <path
        d={`M ${x + 7} ${y} c -2 -5 -9 -7 -15 -5 c -7 2 -12 7 -13 14 c -1 5 2 9 6 9 c 0 -5 3 -9 8 -11 c 5 -2 11 -2 14 -7 Z`}
        fill={url(p, 'shrimp')}
        stroke="#7c6e57"
        strokeWidth={0.6}
        strokeLinejoin="round"
      />
      <path d={`M ${x - 21} ${y + 18} l -6 4 l 7 1 l 2 -3 l 1 7 l 3 -6 Z`} fill="#b8a88b" stroke="#7c6e57" strokeWidth={0.5} strokeLinejoin="round" />
      <path d={`M ${x - 8} ${y - 4.5} q 1 5 -3 8 M ${x - 13} ${y - 2} q 1 5 -3 8 M ${x - 17} ${y + 2} q 1 4 -3 7`} fill="none" stroke="#7c6e57" strokeWidth={0.5} />
      <circle cx={x + 2.5} cy={y - 2} r={1.3} fill="#111" />
      {/* Legs */}
      <path d={`M ${x - 4} ${y + 1} l -1 5 M ${x - 7} ${y + 2} l -2 5 M ${x - 10} ${y + 4} l -2 4`} stroke="#8f8064" strokeWidth={0.6} strokeLinecap="round" />
    </g>
  )
}

/** A finger mullet hooked through the back, nose at (x, y), facing left. */
function Baitfish({ p, x, y }: P & { x: number; y: number }) {
  return (
    <g data-part="bait">
      <path
        d={`M ${x} ${y} c 6 -7 22 -9 36 -5 c 6 2 10 4 12 6 l 9 -6 l -2 9 l 2 9 l -9 -6 c -2 2 -6 4 -12 5 c -14 3 -30 2 -36 -4 c -1.5 -2 -1.5 -6 0 -8 Z`}
        fill={url(p, 'mullet')}
        stroke="#34424e"
        strokeWidth={0.7}
        strokeLinejoin="round"
      />
      {/* Stripes, gill, eye and fins */}
      <path d={`M ${x + 10} ${y - 1} q 18 -3 36 2 M ${x + 10} ${y + 3} q 18 -2 36 2`} fill="none" stroke="#5a6b78" strokeWidth={0.5} opacity={0.8} />
      <path d={`M ${x + 10} ${y - 5} q 3 5 0 10`} fill="none" stroke="#34424e" strokeWidth={0.6} />
      <circle cx={x + 5.5} cy={y - 1.4} r={2} fill="#f3f1e6" stroke="#222" strokeWidth={0.4} />
      <circle cx={x + 5.8} cy={y - 1.4} r={1} fill="#111" />
      <path d={`M ${x + 22} ${y - 6} l 4 -5 l 4 4.5 Z`} fill="#6d7c88" />
      <path d={`M ${x + 16} ${y + 6} l 5 5 l 2 -5 Z`} fill="#c6d0d7" opacity={0.9} />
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
            <g>
              <ellipse cx={146} cy={y + 6.5} rx={7} ry={5} fill={url(p, 'chartreuse')} stroke="#5a6f0e" strokeWidth={0.5} />
              <ellipse cx={143.5} cy={y + 4.5} rx={2.2} ry={1.2} fill="#ffffff" opacity={0.7} />
            </g>
          )}
          {floats ? <SandFlea x={170} y={y + 40} /> : <ShrimpPiece x={170} y={y + 41} />}
          <Hook x={160} y={y + 10} />
        </g>
      ))}
      {/* Snap at the bottom: the sinker clips on and off */}
      <Wire d="M 110 124 c -3.5 0 -4 3 -4 6 V 134 c 0 3 4 3 4 0 V 128" width={1} />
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
      <path d="M 236 90 L 248 110" fill="none" strokeWidth={1.4} className="stroke-text-muted" />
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
      <Wire d="M 110 16 V 88" width={1.1} />
      <path d="M 99 22 Q 110 30 121 22 L 118 40 Q 110 44 102 40 Z" fill={url(p, 'orange')} stroke="#8a3a05" strokeWidth={0.6} strokeLinejoin="round" />
      <ellipse cx={110} cy={22} rx={11} ry={3} fill="#7a3206" />
      <path d="M 102 40 Q 110 44 118 40 L 113.5 62 Q 110 64 106.5 62 Z" fill={url(p, 'white')} stroke="#7d868c" strokeWidth={0.6} strokeLinejoin="round" />
      <path d="M 104 25 L 104.5 58" stroke="#ffffff" strokeWidth={1.4} opacity={0.6} strokeLinecap="round" />
      </g>
      {/* Clacker beads on the wire */}
      <Bead p={p} cx={110} cy={70} r={3.6} />
      <circle cx={110} cy={77.5} r={3.4} fill={url(p, 'brass')} stroke={BRASS.dark} strokeWidth={0.5} />
      <Bead p={p} cx={110} cy={85} r={3.6} />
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
      {/* Bobber stop: a little thread knot, tags trimmed */}
      <path d="M 106 12 h 8" strokeWidth={3} strokeLinecap="round" stroke="#e9862e" />
      <path d="M 106 12 l -3 -2 M 114 12 l 3 -2" strokeWidth={0.8} stroke="#e9862e" />
      <Bead p={p} cx={110} cy={20} r={3.6} />
      {/* Slip float riding at the surface: red top, white bottom */}
      <g data-part="float">
      <path d="M 98 48 C 98 34 104 28 110 28 C 116 28 122 34 122 48 Z" fill={url(p, 'red')} stroke="#6a0f09" strokeWidth={0.6} />
      <path d="M 98 48 C 98 60 104 70 110 70 C 116 70 122 60 122 48 Z" fill={url(p, 'white')} stroke="#7d868c" strokeWidth={0.6} />
      <path d="M 103 36 Q 101 46 103 58" fill="none" stroke="#ffffff" strokeWidth={1.6} opacity={0.6} strokeLinecap="round" />
      </g>
      <path d="M 110 22 V 28 M 110 70 V 76" stroke="#d9dde0" strokeWidth={1.6} />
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
      {/* Soft plastic paddle tail: ribbed body, thin wrist, paddle */}
      <path
        d="M 156 57 C 190 47 228 50 250 60 C 256 64 258 72 252 76 C 230 88 190 90 156 82 Z"
        fill={url(p, 'plastic')}
        stroke="#4a2f16"
        strokeWidth={0.7}
      />
      {[176, 186, 196, 206, 216, 226].map((rx) => (
        <path key={rx} d={`M ${rx} ${52 + (rx - 156) * 0.03} q -3 17 0 34`} fill="none" stroke="#4a2f16" strokeWidth={0.6} opacity={0.45} />
      ))}
      <path d="M 252 64 C 262 60 268 62 270 66 L 270 74 C 268 78 262 80 252 76 Z" fill={url(p, 'plastic')} stroke="#4a2f16" strokeWidth={0.6} />
      <ellipse cx={276} cy={70} rx={7} ry={17} fill={url(p, 'plastic')} stroke="#4a2f16" strokeWidth={0.7} />
      <path d="M 166 60 C 195 53 225 55 245 63" fill="none" stroke="#ffffff" strokeWidth={1.2} opacity={0.35} strokeLinecap="round" />
      {/* Hook bend and point, coming out the top of the plastic */}
      <Wire d="M 168 70 H 238 Q 247 70 247 58 Q 247 47 239 47" width={2.2} />
      <path d="M 240.5 45.5 L 232 47 L 240.5 48.6 Z" fill={STEEL.mid} stroke={STEEL.dark} strokeWidth={0.6} strokeLinejoin="round" />
      {/* Round jig head, painted, with an eye */}
      <circle cx={150} cy={70} r={17} fill={url(p, 'lead')} />
      <circle cx={150} cy={70} r={17} fill="#f0f0ea" opacity={0.85} />
      <circle cx={150} cy={70} r={17} fill="none" stroke="#6b6f6a" strokeWidth={0.7} />
      <path d="M 165 61 a 17 17 0 0 1 0 18" fill="none" stroke="#c94a2a" strokeWidth={3} />
      <circle cx={147} cy={67} r={3.8} fill="#f4d23a" stroke="#6b5a10" strokeWidth={0.5} />
      <circle cx={146.6} cy={67} r={1.9} fill="#111" />
      <circle cx={145.9} cy={66.1} r={0.7} fill="#ffffff" />
      <ellipse cx={142} cy={60} rx={5} ry={2.2} fill="#ffffff" opacity={0.6} />
      {/* Line tie at the top of the head */}
      <Wire d="M 138 56 a 3.4 3.4 0 1 1 0.01 0" width={1.3} />
      {/* How it's fished */}
      <path
        d="M 30 140 q 35 -40 70 0 q 35 -40 70 0 q 35 -40 70 0"
        fill="none"
        strokeWidth={1.6}
        strokeDasharray="3 5"
        strokeLinecap="round"
        className="stroke-text-muted"
      />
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
function BankSinker({ p, cx, y, size = 1 }: P & { cx: number; y: number; size?: number }) {
  const k = size
  return (
    <g data-part="sinker">
      <Wire d={`M ${cx} ${y + 3} a 3 3 0 1 1 0.01 0`} width={1.2} />
      <path
        d={`M ${cx} ${y + 5} C ${cx + 5 * k} ${y + 9 * k} ${cx + 10 * k} ${y + 20 * k} ${cx + 6 * k} ${y + 27 * k} C ${cx + 3 * k} ${y + 31 * k} ${cx - 3 * k} ${y + 31 * k} ${cx - 6 * k} ${y + 27 * k} C ${cx - 10 * k} ${y + 20 * k} ${cx - 5 * k} ${y + 9 * k} ${cx} ${y + 5} Z`}
        fill={url(p, 'lead')}
        stroke="#2f3439"
        strokeWidth={0.7}
      />
    </g>
  )
}

/** Brass three-way swivel centered at (cx, cy): eyes up-left, down and right. */
function ThreeWay({ p, cx, cy }: P & { cx: number; cy: number }) {
  return (
    <g data-part="swivel">
      <Wire d={`M ${cx - 9} ${cy - 7} a 2.8 2.8 0 1 0 0.01 0`} width={1.2} color={BRASS} />
      <Wire d={`M ${cx} ${cy + 9} a 2.8 2.8 0 1 0 0.01 0`} width={1.2} color={BRASS} />
      <Wire d={`M ${cx + 10} ${cy} a 2.8 2.8 0 1 0 0.01 0`} width={1.2} color={BRASS} />
      <circle cx={cx} cy={cy} r={5.4} fill={url(p, 'brass')} stroke={BRASS.dark} strokeWidth={0.6} />
      <circle cx={cx - 1.6} cy={cy - 1.8} r={1.6} fill="#ffffff" opacity={0.55} />
    </g>
  )
}

/** Inline trolling sinker: a torpedo of lead with an eye at each end,
 * from (x1, y1) to (x2, y2). */
function TrollingSinker({ p, x1, y1, x2, y2 }: P & { x1: number; y1: number; x2: number; y2: number }) {
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI
  const length = Math.hypot(x2 - x1, y2 - y1)
  return (
    <g data-part="sinker" transform={`translate(${x1} ${y1}) rotate(${angle.toFixed(1)})`}>
      <Wire d="M 0 0 h 4" width={1.2} />
      <Wire d={`M ${length - 4} 0 h 4`} width={1.2} />
      <path d={`M 4 0 C 8 -6 ${length * 0.6} -6.5 ${length - 4} 0 C ${length * 0.6} 6.5 8 6 4 0 Z`} fill={url(p, 'lead')} stroke="#2f3439" strokeWidth={0.7} />
      <path d={`M 10 -3 C ${length * 0.35} -4.6 ${length * 0.6} -4.4 ${length * 0.75} -3`} fill="none" stroke="#ffffff" strokeWidth={0.9} opacity={0.4} strokeLinecap="round" />
    </g>
  )
}

/** A chrome trolling spoon, nose at (x, y), trailing a J hook. */
function Spoon({ p, x, y }: P & { x: number; y: number }) {
  return (
    <g data-part="bait">
      <Wire d={`M ${x - 3} ${y} a 2.6 2.6 0 1 0 5.2 0 a 2.6 2.6 0 1 0 -5.2 0`} width={1} />
      <path
        d={`M ${x + 2} ${y} C ${x + 10} ${y - 8} ${x + 34} ${y - 10} ${x + 42} ${y - 2} C ${x + 44} ${y + 2} ${x + 40} ${y + 7} ${x + 32} ${y + 8} C ${x + 20} ${y + 9} ${x + 8} ${y + 5} ${x + 2} ${y} Z`}
        fill={url(p, 'chrome')}
        stroke="#4b565e"
        strokeWidth={0.7}
      />
      <path d={`M ${x + 8} ${y - 1} C ${x + 18} ${y - 6} ${x + 30} ${y - 6} ${x + 38} ${y - 2}`} fill="none" stroke="#ffffff" strokeWidth={1.4} opacity={0.75} strokeLinecap="round" />
      {/* Split ring at the tail, and a single hook trailing from it */}
      <Wire d={`M ${x + 41} ${y - 1} a 2.4 2.4 0 1 0 4.8 0 a 2.4 2.4 0 1 0 -4.8 0`} width={0.9} />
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
      fill="#f4e3dc"
      stroke="#b38f84"
      strokeWidth={0.6}
      strokeLinejoin="round"
    />
  )
}

/** A sabiki fly: a tiny gold hook dressed with pink and white fish skin,
 * hanging from its dropper at (x, y). */
function SabikiFly({ x, y }: { x: number; y: number }) {
  return (
    <g data-part="bait">
      <path d={`M ${x - 1} ${y + 4} C ${x - 4} ${y + 9} ${x - 3} ${y + 15} ${x + 1} ${y + 17} C ${x + 2} ${y + 12} ${x + 2} ${y + 8} ${x - 1} ${y + 4} Z`} fill="#ffc8dc" stroke="#c77b98" strokeWidth={0.4} />
      <path d={`M ${x + 1} ${y + 4} C ${x + 4} ${y + 9} ${x + 4} ${y + 13} ${x + 2} ${y + 16}`} fill="none" stroke="#ffffff" strokeWidth={1.2} opacity={0.8} />
      <Wire d={`M ${x} ${y} V ${y + 12} a 3 3 0 0 0 6 0 V ${y + 9}`} width={0.9} color={BRASS} />
      <circle cx={x} cy={y + 3} r={1.4} fill="#e5483a" />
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
      <Wire d="M 222 116 L 246 118" width={1.1} />
      <Spoon p={p} x={248} y={118} />
      <path d="M 196 16 H 150" fill="none" strokeWidth={1.4} className="stroke-text-muted" />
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
      <path d="M 196 20 H 246" fill="none" strokeWidth={1.4} className="stroke-text-muted" />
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
      <Wire d="M 110 150 c -3.5 0 -4 3 -4 6 V 160 c 0 3 4 3 4 0 V 154" width={1} />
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
      <rect x={x - 4.5} y={y - 2.6} width={9} height={5.2} rx={1.2} fill={STEEL.mid} stroke={STEEL.dark} strokeWidth={0.6} />
      <path d={`M ${x - 1.5} ${y - 2.4} V ${y + 2.4} M ${x + 1.5} ${y - 2.4} V ${y + 2.4}`} stroke={STEEL.dark} strokeWidth={0.5} />
      <rect x={x - 3.6} y={y - 1.9} width={7.2} height={1.1} rx={0.5} fill="#ffffff" opacity={0.55} />
    </g>
  )
}

/** A deep-drop light: a battery strobe that clips on above the hooks. */
function DropLight({ x, y }: { x: number; y: number }) {
  return (
    <g data-part="light">
      <circle cx={x} cy={y + 11} r={11} fill="#7dffb0" opacity={0.14} />
      <circle cx={x} cy={y + 11} r={6.5} fill="#7dffb0" opacity={0.22} />
      <rect x={x - 4.2} y={y} width={8.4} height={22} rx={4} fill="#1d2a24" stroke="#0c120f" strokeWidth={0.6} />
      <rect x={x - 3} y={y + 7} width={6} height={9} rx={2.5} fill="#8dffb9" />
      <rect x={x - 2.2} y={y + 1.5} width={1.4} height={18} rx={0.7} fill="#ffffff" opacity={0.25} />
    </g>
  )
}

function DeepDrop({ p, box }: P & { box: Box }) {
  const droppers = [70, 98, 126]
  return (
    <>
      <Bottom p={p} box={box} floor={172} />
      <Wire d="M 110 0 V 8" width={1.3} color={{ dark: '#2c5a3f', mid: '#4f8f68', light: '#a7dcb9' }} />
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
      <Wire d="M 110 140 c -3.5 0 -4 3 -4 6 V 150 c 0 3 4 3 4 0 V 144" width={1.1} />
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
      <path d="M 124 122 C 150 124 172 127 188 128" fill="none" strokeWidth={2.4} strokeLinecap="round" className="stroke-primary" opacity={0.85} />
      <Crimp x={192} y={128} />
      <Wire d="M 196 128 C 214 127 232 120 246 113" width={1.8} />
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
        <path d={line} strokeWidth={3.6} stroke="#e8a33a" />
        <path d={line} strokeWidth={1} stroke="#ffffff" opacity={0.4} />
      </g>
      {/* Loop to loop */}
      <ellipse cx={100} cy={73} rx={5} ry={3.2} fill="none" stroke="#e8a33a" strokeWidth={2.2} transform="rotate(35 100 73)" />
      <ellipse cx={106} cy={77} rx={5} ry={3} fill="none" strokeWidth={1.6} className="stroke-primary" transform="rotate(35 106 77)" />
      {/* Tapered leader: heavy butt to a fine end */}
      <g data-part="leader" fill="none" strokeLinecap="round">
        <path d="M 110 80 C 135 90 165 96 196 100" strokeWidth={10} stroke="transparent" pointerEvents="stroke" />
        <path d="M 110 80 C 122 85 134 89 148 92" strokeWidth={2.4} className="stroke-primary" />
        <path d="M 148 92 C 165 96 180 98 196 100" strokeWidth={1.4} className="stroke-primary" />
      </g>
      {/* Double uni joining leader and tippet, then the fine tippet */}
      <g data-part="tippet">
        <rect x={194} y={97} width={9} height={6} rx={2} fill="#d9dde0" stroke="#7d868c" strokeWidth={0.6} />
        <path d="M 203 100 C 212 100 220 101 230 102" fill="none" strokeWidth={10} stroke="transparent" pointerEvents="stroke" />
        <path d="M 203 100 C 212 100 220 101 230 102" fill="none" strokeWidth={0.9} className="stroke-text-muted" />
      </g>
      {/* Clouser-style streamer: dumbbell eyes behind the hook eye, a
          white bucktail belly and chartreuse back over the point-up hook */}
      <g data-part="bait">
        <path d="M 236 100 C 262 84 292 84 316 96 C 292 104 264 108 236 108 Z" fill="#f4f4ea" stroke="#9aa09a" strokeWidth={0.6} />
        <path d="M 238 99 C 264 86 292 86 314 95 C 292 93 264 95 238 103 Z" fill="#9ccf3a" opacity={0.95} />
        <path d="M 250 94 C 270 88 292 88 308 93" fill="none" stroke="#ffffff" strokeWidth={0.9} opacity={0.6} />
        {[0, 1, 2].map((i) => (
          <path key={i} d={`M ${262 + i * 14} ${97 + i * 0.5} q 18 -2 34 ${2 - i}`} fill="none" stroke="#c9ccbf" strokeWidth={0.5} opacity={0.8} />
        ))}
        <circle cx={240} cy={104} r={5} fill="#c94a2a" stroke="#6b1d10" strokeWidth={0.6} />
        <circle cx={240} cy={104} r={2.2} fill="#111" />
        <circle cx={239} cy={103} r={0.8} fill="#ffffff" />
      </g>
      <g data-part="hook">
        <Wire d="M 230 102 a 2.6 2.6 0 1 1 0.01 0" width={1.2} />
        <Wire d="M 233 104 H 278 Q 290 104 290 92 Q 290 83 282 83" width={1.8} />
        <path d="M 283 81.4 L 275 83 L 283 84.8 Z" fill={STEEL.mid} stroke={STEEL.dark} strokeWidth={0.5} />
      </g>
      {/* How it's fished: stripped back in short pulls */}
      {[150, 190, 230].map((x) => (
        <path key={x} d={`M ${x + 24} 140 H ${x}`} fill="none" strokeWidth={1.6} strokeDasharray="3 4" strokeLinecap="round" className="stroke-text-muted" />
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
      <Defs p={p} />
      {DRAWINGS[id]({ p, box })}
    </svg>
  )
}
