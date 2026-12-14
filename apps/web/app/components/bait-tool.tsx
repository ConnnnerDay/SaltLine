import { useId } from 'react'
import type { BaitMethodId } from '@/lib/bait-catching'
import { Label, Wire } from './rig-diagram'

/**
 * Drawings of the tools for catching bait (bait-catching.ts), in the same
 * style as the rig pictures (rig-diagram.tsx): shaded metal, wood and
 * mesh, in the water or on the sand where they're used, with the parts
 * labeled. Water and labels follow the theme; the gear keeps its own
 * colors. Decorative next to the written steps, but labeled for screen
 * readers too.
 */
export type BaitTool =
  | 'rake'
  | 'cast_net'
  | 'minnow_trap'
  | 'crab_trap'
  | 'rock_crab_trap'
  | 'pinfish_trap'
  | 'bait_pump'
  | 'dip_net'
  | 'seine'
  | 'fork'
  | 'scraper'
  | 'squid_jig'
  | 'fiddler_bucket'
  | 'eel_pot'
  | 'grunion'
  | 'ohiki'
  | 'tiny_hook'

export const TOOL_FOR: Partial<Record<BaitMethodId, BaitTool>> = {
  sand_fleas: 'rake',
  fiddler_crabs: 'fiddler_bucket',
  cast_net_shrimp: 'cast_net',
  cast_net_baitfish: 'cast_net',
  mud_minnows: 'minnow_trap',
  grass_shrimp: 'dip_net',
  blue_crabs: 'crab_trap',
  rock_crabs: 'rock_crab_trap',
  worms: 'fork',
  sand_eels: 'seine',
  shellfish: 'scraper',
  pinfish_trap: 'pinfish_trap',
  silversides: 'seine',
  bait_pump: 'bait_pump',
  opae: 'dip_net',
  squid: 'squid_jig',
  eels: 'eel_pot',
  grunion: 'grunion',
  ohiki: 'ohiki',
  oama: 'tiny_hook',
  shiner_perch: 'tiny_hook',
}

const DESCRIPTIONS: Record<BaitTool, string> = {
  rake: 'A sand flea rake: a long handle and a wire-mesh basket dragged up through the backwash, with sand fleas caught in the mesh.',
  cast_net:
    'A cast net spread open in the air above the water: the hand line to the horn, the brail lines, the mesh and the weighted lead line around the edge.',
  minnow_trap:
    'A wire minnow trap resting in a marsh creek: a mesh cylinder with a funnel at each end, bait inside, and minnows that swam in.',
  crab_trap: 'A wire crab trap on the bottom on a rope, with bait hung inside and a crab in it.',
  rock_crab_trap: 'A wire crab trap on the bottom on a rope, with bait hung inside and a green crab in it.',
  pinfish_trap: 'A square wire pinfish trap with funnel openings, sitting on grass with pinfish inside.',
  bait_pump:
    'A bait pump held upright over a hole in the sand flat, with the handle pulled up and a ghost shrimp pumped out beside small burrow holes.',
  dip_net: 'A fine-mesh dip net swept through submerged grass or along rocks, with small shrimp in it.',
  seine: 'A small seine net held between two poles in the shallows: floats along the top, weights along the bottom, baitfish inside.',
  fork: 'A digging fork turning over mud on a low-tide flat, with worms in the turned mud.',
  scraper: 'A putty knife scraping mussels and barnacles off a piling at the low-tide line.',
  squid_jig: 'A squid jig sinking at the edge of a light at night: a shrimp-shaped body with a crown of fine barbless pins at the tail.',
  eel_pot:
    'A cylinder eel pot on the bottom of a creek on a rope to a float, with a funnel at the end, bait inside and an eel going in.',
  grunion:
    'Grunion spawning on wet sand at night after a high tide: silver fish half-buried tail first, with a wave sliding back, caught by hand.',
  ohiki:
    'A flashlight beam on a sandy beach at night with pale ghost crabs running toward their holes and a bucket beside it.',
  tiny_hook:
    'A light rod tip over the water with a small float and a tiny hook baited with a pinch of bread, small fish nosing it.',
  fiddler_bucket:
    'A bucket sunk level with the mud on a low-tide marsh bank, with fiddler crabs (one big claw each) walking toward it from their burrows.',
}

const STEEL = { dark: '#3d464e', mid: '#8c99a4', light: '#eef2f5' }
const ROPE = { dark: '#6e5a34', mid: '#b99b5f', light: '#efe0b8' }

export function BaitToolDrawing({ tool, className }: { tool: BaitTool; className?: string }) {
  const p = `tool${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const url = (name: string) => `url(#${p}-${name})`
  return (
    <svg viewBox="0 0 240 120" role="img" aria-label={DESCRIPTIONS[tool]} className={className}>
      <defs>
        <linearGradient id={`${p}-water`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--color-primary)' }} stopOpacity="0.03" />
          <stop offset="1" style={{ stopColor: 'var(--color-primary)' }} stopOpacity="0.16" />
        </linearGradient>
        <linearGradient id={`${p}-sand`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d9c497" stopOpacity="0.6" />
          <stop offset="1" stopColor="#a98f5c" stopOpacity="0.4" />
        </linearGradient>
        <linearGradient id={`${p}-mud`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7a6447" stopOpacity="0.85" />
          <stop offset="1" stopColor="#4a3b29" stopOpacity="0.8" />
        </linearGradient>
        <linearGradient id={`${p}-galv`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f2f5f7" stopOpacity="0.35" />
          <stop offset="0.5" stopColor="#9aa6ae" stopOpacity="0.15" />
          <stop offset="1" stopColor="#3d464e" stopOpacity="0.3" />
        </linearGradient>
        <linearGradient id={`${p}-wood`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#5b3d22" />
          <stop offset="0.45" stopColor="#9a6b3d" />
          <stop offset="1" stopColor="#5b3d22" />
        </linearGradient>
        <linearGradient id={`${p}-pvc`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8f9aa3" />
          <stop offset="0.35" stopColor="#f4f6f8" />
          <stop offset="1" stopColor="#7c8790" />
        </linearGradient>
        <linearGradient id={`${p}-bucket`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#b8481f" />
          <stop offset="0.4" stopColor="#f08a4b" />
          <stop offset="1" stopColor="#a63f1a" />
        </linearGradient>
        <radialGradient id={`${p}-light`} cx="0.5" cy="0" r="1">
          <stop offset="0" stopColor="#fff3b0" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fff3b0" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${p}-jig`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffb36b" />
          <stop offset="0.5" stopColor="#f2762e" />
          <stop offset="1" stopColor="#a8461a" />
        </linearGradient>
        {/* Net mesh: fine diamonds in light line. */}
        <pattern id={`${p}-mesh`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M 0 0 H 5 M 0 0 V 5" stroke="#dfe6ea" strokeWidth="0.45" opacity="0.75" />
        </pattern>
        <pattern id={`${p}-wire`} width="6" height="6" patternUnits="userSpaceOnUse">
          <path d="M 0 0 H 6 M 0 0 V 6" stroke="#b7c2ca" strokeWidth="0.6" opacity="0.9" />
        </pattern>
      </defs>
      {DRAW[tool]({ p, url })}
    </svg>
  )
}

type Ctx = { p: string; url: (name: string) => string }

function Water({ url, top = 0, floor }: Ctx & { top?: number; floor: number }) {
  return (
    <g aria-hidden="true">
      <rect x={0} y={top} width={240} height={floor - top} fill={url('water')} />
      <path d={`M 0 ${floor} q 30 -3 60 0 t 60 0 t 60 0 t 60 0 V 120 H 0 Z`} fill={url('sand')} />
    </g>
  )
}

function Mud({ url, floor }: Ctx & { floor: number }) {
  return <path d={`M 0 ${floor} q 40 -4 80 0 t 80 0 t 80 0 V 120 H 0 Z`} fill={url('mud')} aria-hidden="true" />
}

/** A sand flea: an egg-shaped shell, tan, with a hint of orange eggs. */
function Flea({ x, y, eggs = false }: { x: number; y: number; eggs?: boolean }) {
  return (
    <g>
      <ellipse cx={x} cy={y} rx={4.2} ry={2.8} fill="#d8c3a0" stroke="#8a7350" strokeWidth={0.5} />
      <path d={`M ${x - 2.6} ${y - 1} q 2.6 -1.4 5.2 0`} fill="none" stroke="#fff" strokeWidth={0.5} opacity={0.6} />
      {eggs && <ellipse cx={x + 1} cy={y + 1.2} rx={1.8} ry={1} fill="#f08a3c" />}
    </g>
  )
}

function Minnow({ x, y, flip = false, scale = 1 }: { x: number; y: number; flip?: boolean; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -scale : scale} ${scale})`}>
      <path d="M -9 0 C -5 -3.2 3 -3.2 7 -0.6 L 11 -3 L 10 0 L 11 3 L 7 0.6 C 3 3.2 -5 3.2 -9 0 Z" fill="#b9c8d2" stroke="#56646e" strokeWidth={0.5} />
      <path d="M -6 -1 C -2 -2.4 3 -2.2 6 -0.6" fill="none" stroke="#6f8796" strokeWidth={1} opacity={0.7} />
      <circle cx={-6} cy={-0.4} r={0.8} fill="#1c1917" />
    </g>
  )
}

function Shrimp({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <path d="M -8 -1 C -4 -4 4 -4 7 -1 C 8 1 6 3 4 2 L 7 4 L 3 3.4 C -1 3 -5 2 -8 -1 Z" fill="#f5d6c6" stroke="#c98b74" strokeWidth={0.5} opacity={0.9} />
      <path d="M -8 -1 L -12 -4 M -8 -1 L -12 0" stroke="#c98b74" strokeWidth={0.4} />
    </g>
  )
}

function Crab({ x, y, color = '#6f93b5', scale = 1 }: { x: number; y: number; color?: string; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      {[-1, 1].map((side) => (
        <g key={side} stroke="#3d4f60" strokeWidth={0.9} fill="none" strokeLinecap="round">
          <path d={`M ${side * 6} 1 l ${side * 5} 2 l ${side * 2} 3`} />
          <path d={`M ${side * 5} 2.5 l ${side * 4} 3.5 l ${side * 1} 3`} />
          <path d={`M ${side * 4} 3.5 l ${side * 2} 4.5`} />
          <path d={`M ${side * 6} -1 l ${side * 4} -4`} />
        </g>
      ))}
      {[-1, 1].map((side) => (
        <ellipse key={side} cx={side * 11} cy={-6} rx={3} ry={1.8} fill={color} stroke="#2f3f4e" strokeWidth={0.5} transform={`rotate(${side * -30} ${side * 11} -6)`} />
      ))}
      <path d="M -11 0 C -8 -4 8 -4 11 0 C 8 3.5 -8 3.5 -11 0 Z" fill={color} stroke="#2f3f4e" strokeWidth={0.6} />
      <path d="M -7 -1.4 C -3 -2.8 3 -2.8 7 -1.4" fill="none" stroke="#fff" strokeWidth={0.6} opacity={0.45} />
    </g>
  )
}

function Fiddler({ x, y, flip = false }: { x: number; y: number; flip?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -1 : 1} 1)`}>
      <g stroke="#6b4a2c" strokeWidth={0.7} fill="none" strokeLinecap="round">
        <path d="M -3 1 l -3 2 l -1 2 M -2 1.5 l -2 3 M 3 1 l 3 2 l 1 2 M 2 1.5 l 2 3" />
      </g>
      <ellipse cx={0} cy={0} rx={4.2} ry={2.6} fill="#c79a6b" stroke="#6b4a2c" strokeWidth={0.5} />
      {/* The male's one big claw */}
      <path d="M 3 -1 C 6 -4 10 -5 12 -3 C 11 -1.4 8 -1 5 0 Z" fill="#f2e2c4" stroke="#8c6a45" strokeWidth={0.5} />
      <circle cx={-1.4} cy={-2.6} r={0.6} fill="#1c1917" />
      <circle cx={1.2} cy={-2.6} r={0.6} fill="#1c1917" />
    </g>
  )
}

function Rope({ d }: { d: string }) {
  return <Wire d={d} width={1.3} color={ROPE} />
}

/** A wire box trap with bait hung inside and a crab (its color) in it. */
function crabTrap(ctx: Ctx, crab: string) {
  return (
    <>
      <Water {...ctx} floor={102} />
      {/* A wire box trap seen at an angle: back face, then the front. */}
      <path d="M 98 34 H 168 V 82 H 98 Z" fill={ctx.url('wire')} opacity={0.7} />
      <path d="M 70 50 L 98 34 M 140 50 L 168 34 M 140 104 L 168 82 M 70 104 L 98 82" stroke={STEEL.mid} strokeWidth={1.2} />
      <path d="M 70 50 L 98 34 H 168 L 140 50 Z" fill={ctx.url('wire')} />
      <path d="M 140 50 L 168 34 V 82 L 140 104 Z" fill={ctx.url('wire')} />
      <path d="M 140 50 L 168 34 V 82 L 140 104 Z" fill={ctx.url('galv')} />
      {/* Bait hung inside, and a crab on it */}
      <path d="M 116 50 V 66" stroke={ROPE.mid} strokeWidth={0.8} />
      <path d="M 110 66 c 2 -3 10 -3 12 0 l -1 10 c -3 2 -7 2 -10 0 Z" fill="#f2b6a8" stroke="#b5655a" strokeWidth={0.5} />
      <Crab x={104} y={94} color={crab} />
      <rect x={70} y={50} width={70} height={54} fill={ctx.url('wire')} />
      <rect x={70} y={50} width={70} height={54} fill={ctx.url('galv')} />
      <rect x={70} y={50} width={70} height={54} fill="none" stroke={STEEL.dark} strokeWidth={1.4} />
      <path d="M 70 50 L 98 34 H 168 V 82 L 140 104 M 140 50 L 168 34" fill="none" stroke={STEEL.dark} strokeWidth={1.4} strokeLinejoin="round" />
      <Rope d="M 119 42 C 122 22 150 8 236 4" />
      <Label x={6} y={14}>Rope to the pier or a float</Label>
      <Label x={176} y={64}>Bait hung</Label>
      <Label x={176} y={78}>inside</Label>
    </>
  )
}

/** A label on a night scene: light text with a dark halo in either theme,
 * since the sky behind it is dark in both. */
function NightLabel({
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
      strokeWidth={2.4}
      strokeLinejoin="round"
      stroke="#0f1c2b"
      strokeOpacity={0.7}
      paintOrder="stroke"
      fill="#e6ecef"
      className="text-[11.5px] font-medium"
    >
      {children}
    </text>
  )
}

function Eel({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path
        d="M 0 0 C 8 -6 16 6 24 0 C 30 -4 36 2 40 0"
        fill="none"
        stroke="#4a4a2a"
        strokeWidth={3.4}
        strokeLinecap="round"
      />
      <path d="M 0 0 C 8 -6 16 6 24 0 C 30 -4 36 2 40 0" fill="none" stroke="#a7a26a" strokeWidth={1} opacity={0.6} />
      <circle cx={1.4} cy={-0.6} r={0.6} fill="#1c1917" />
    </g>
  )
}

function Grunion({ x, y, angle = -60 }: { x: number; y: number; angle?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle})`}>
      <path d="M -10 0 C -6 -3 4 -3 8 -0.6 L 12 -3 L 11 0 L 12 3 L 8 0.6 C 4 3 -6 3 -10 0 Z" fill="#dfe7ec" stroke="#5d6b75" strokeWidth={0.5} />
      <path d="M -8 0 H 7" stroke="#6d8fb0" strokeWidth={1} opacity={0.8} />
      <circle cx={-7} cy={-0.6} r={0.8} fill="#1c1917" />
    </g>
  )
}

function GhostCrab({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g stroke="#bdb49b" strokeWidth={0.8} fill="none" strokeLinecap="round">
        <path d="M -4 1 l -4 3 M -3 2 l -3 4 M 4 1 l 4 3 M 3 2 l 3 4" />
      </g>
      <path d="M -5 0 C -4 -3.4 4 -3.4 5 0 C 3 2.4 -3 2.4 -5 0 Z" fill="#efe7d2" stroke="#9c9277" strokeWidth={0.5} />
      <path d="M -2 -2.6 V -5 M 2 -2.6 V -5" stroke="#9c9277" strokeWidth={0.6} />
      <circle cx={-2} cy={-5.2} r={0.8} fill="#1c1917" />
      <circle cx={2} cy={-5.2} r={0.8} fill="#1c1917" />
    </g>
  )
}

const DRAW: Record<BaitTool, (ctx: Ctx) => React.ReactNode> = {
  rake: (ctx) => (
    <>
      {/* The wash on a sloping beach: thin water over sand, foam at the edge. */}
      <rect x={0} y={0} width={240} height={120} fill={ctx.url('sand')} />
      <path d="M 0 0 H 240 V 46 C 200 54 150 50 100 60 C 60 68 30 64 0 70 Z" fill={ctx.url('water')} />
      <path d="M 0 70 C 30 64 60 68 100 60 C 150 50 200 54 240 46" fill="none" stroke="#ffffff" strokeWidth={1.6} opacity={0.6} strokeDasharray="3 2" />
      {[
        [150, 70],
        [170, 66],
        [186, 74],
      ].map(([vx, vy]) => (
        <path key={vx} d={`M ${vx - 3} ${vy - 2} l 3 3 l 3 -3`} fill="none" stroke="#7a6644" strokeWidth={0.7} opacity={0.6} />
      ))}
      <Wire d="M 22 6 L 120 70" width={3.2} color={STEEL} />
      {/* The basket: wire mesh on a steel frame, open toward the water. */}
      <path d="M 112 66 L 176 58 L 192 96 L 124 104 Z" fill={ctx.url('wire')} />
      <path d="M 112 66 L 176 58 L 192 96 L 124 104 Z" fill={ctx.url('galv')} />
      <path d="M 112 66 L 176 58 L 192 96 L 124 104 Z" fill="none" stroke={STEEL.dark} strokeWidth={1.8} strokeLinejoin="round" />
      <path d="M 113 66 L 176 58" fill="none" stroke={STEEL.light} strokeWidth={0.6} />
      <Flea x={140} y={92} eggs />
      <Flea x={156} y={86} />
      <Flea x={170} y={94} eggs />
      <Flea x={150} y={98} />
      <Label x={70} y={18}>Long handle</Label>
      <Label x={198} y={112} anchor="end">Wire-mesh basket</Label>
      <Label x={236} y={40} anchor="end">Backwash</Label>
    </>
  ),
  cast_net: (ctx) => {
    const cx = 128
    const cy = 74
    const rx = 92
    const ry = 22
    const leads = Array.from({ length: 30 }, (_, i) => {
      const a = (i / 30) * Math.PI * 2
      return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)] as const
    })
    return (
      <>
        <rect x={0} y={100} width={240} height={20} fill={ctx.url('water')} />
        <path d="M 0 100 q 10 -2 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0" fill="none" className="stroke-primary" strokeWidth={1} opacity={0.55} />
        {/* Hand line from the thrower, off to the left, to the horn. */}
        <Rope d={`M 0 8 C 40 2 90 4 ${cx} 16`} />
        {/* Brail lines from the horn down to the lead line. */}
        {leads
          .filter((_, i) => i % 3 === 0)
          .map(([lx, ly], i) => (
            <path key={i} d={`M ${cx} 18 L ${lx} ${ly}`} stroke="#e6ecef" strokeWidth={0.4} opacity={0.55} />
          ))}
        {/* The spread net: a cone of mesh opening to the lead line. */}
        <path d={`M ${cx - 6} 20 L ${cx - rx} ${cy} A ${rx} ${ry} 0 0 0 ${cx + rx} ${cy} L ${cx + 6} 20 Z`} fill={ctx.url('mesh')} opacity={0.9} />
        <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={ctx.url('mesh')} opacity={0.6} />
        <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="#3b3f44" strokeWidth={1.4} />
        {leads.map(([lx, ly], i) => (
          <ellipse key={i} cx={lx} cy={ly} rx={2.2} ry={1.5} fill="#5e666d" stroke="#2c3135" strokeWidth={0.4} />
        ))}
        {/* The horn: a plastic ring at the top. */}
        <ellipse cx={cx} cy={18} rx={6} ry={2.6} fill="#e9eef1" stroke="#7a8590" strokeWidth={0.8} />
        <Label x={8} y={24}>Hand line</Label>
        <Label x={cx + 12} y={16}>Horn</Label>
        <Label x={236} y={112} anchor="end">Lead line</Label>
      </>
    )
  },
  minnow_trap: (ctx) => (
    <>
      <rect x={0} y={0} width={240} height={96} fill={ctx.url('water')} />
      <Mud {...ctx} floor={96} />
      {/* Marsh grass on the creek bank */}
      {[8, 16, 22, 216, 224, 232].map((gx, i) => (
        <path key={gx} d={`M ${gx} 98 q ${i % 2 ? 3 : -3} -30 ${i % 2 ? 6 : -2} -${48 + (i % 3) * 8}`} fill="none" stroke="#6a8f4e" strokeWidth={1.6} strokeLinecap="round" />
      ))}
      {/* The cylinder of galvanized mesh with a cone funnel at each end */}
      <rect x={60} y={58} width={120} height={38} rx={4} fill={ctx.url('wire')} />
      <rect x={60} y={58} width={120} height={38} rx={4} fill={ctx.url('galv')} />
      <path d="M 60 58 C 74 66 74 88 60 96 M 180 58 C 166 66 166 88 180 96" fill="none" stroke="#7c8790" strokeWidth={1} />
      <path d="M 60 58 L 84 74 L 84 80 L 60 96 M 180 58 L 156 74 L 156 80 L 180 96" fill={ctx.url('wire')} stroke="#7c8790" strokeWidth={0.8} />
      <ellipse cx={84} cy={77} rx={1.8} ry={3} fill="#1f2a30" />
      <ellipse cx={156} cy={77} rx={1.8} ry={3} fill="#1f2a30" />
      <rect x={60} y={58} width={120} height={38} rx={4} fill="none" stroke={STEEL.dark} strokeWidth={1.4} />
      <path d="M 118 58 V 96" stroke={STEEL.dark} strokeWidth={0.8} opacity={0.6} />
      {/* Bait inside and minnows that found it */}
      <path d="M 112 90 c 4 -4 10 -4 14 0 c -4 3 -10 3 -14 0 Z" fill="#e9a08f" stroke="#b5655a" strokeWidth={0.5} />
      <Minnow x={102} y={72} scale={0.8} />
      <Minnow x={136} y={80} flip scale={0.8} />
      <Minnow x={124} y={68} scale={0.7} />
      <Rope d="M 118 58 C 118 36 140 20 230 12" />
      <Label x={6} y={14}>Set in a creek at high tide</Label>
      <Label x={60} y={52}>Funnel</Label>
      <Label x={160} y={110} anchor="middle">Bait inside</Label>
    </>
  ),
  crab_trap: (ctx) => crabTrap(ctx, '#6f93b5'),
  rock_crab_trap: (ctx) => crabTrap(ctx, '#7d8a4a'),
  pinfish_trap: (ctx) => (
    <>
      <Water {...ctx} floor={104} />
      {[20, 30, 40, 196, 206, 218, 228].map((gx, i) => (
        <path key={gx} d={`M ${gx} 106 q ${i % 2 ? 4 : -4} -14 ${i % 2 ? 2 : -1} -${24 + (i % 3) * 6}`} fill="none" stroke="#5f8a4a" strokeWidth={2} strokeLinecap="round" />
      ))}
      <rect x={76} y={42} width={88} height={62} fill={ctx.url('wire')} />
      <rect x={76} y={42} width={88} height={62} fill={ctx.url('galv')} />
      {/* A funnel opening on the side, narrowing into the trap */}
      <path d="M 76 60 L 98 70 L 98 78 L 76 88" fill={ctx.url('wire')} stroke="#7c8790" strokeWidth={0.9} />
      <ellipse cx={98} cy={74} rx={1.6} ry={4} fill="#1f2a30" />
      <rect x={76} y={42} width={88} height={62} fill="none" stroke={STEEL.dark} strokeWidth={1.6} />
      <g transform="translate(126 66) scale(1.1)">
        <path d="M -9 0 C -5 -5 4 -5 8 -1 L 12 -4 L 11 0 L 12 4 L 8 1 C 4 5 -5 5 -9 0 Z" fill="#c9cfd2" stroke="#56646e" strokeWidth={0.5} />
        {[-4, -1, 2, 5].map((bx) => (
          <path key={bx} d={`M ${bx} -3.6 V 3.6`} stroke="#5d6970" strokeWidth={0.7} opacity={0.7} />
        ))}
        <path d="M -9 0 l 1 -0.5" stroke="#e8c84a" strokeWidth={1.2} />
        <circle cx={-6} cy={-0.6} r={0.9} fill="#1c1917" />
      </g>
      <g transform="translate(140 88) scale(-0.9 0.9)">
        <path d="M -9 0 C -5 -5 4 -5 8 -1 L 12 -4 L 11 0 L 12 4 L 8 1 C 4 5 -5 5 -9 0 Z" fill="#c9cfd2" stroke="#56646e" strokeWidth={0.5} />
        {[-4, -1, 2, 5].map((bx) => (
          <path key={bx} d={`M ${bx} -3.6 V 3.6`} stroke="#5d6970" strokeWidth={0.7} opacity={0.7} />
        ))}
        <circle cx={-6} cy={-0.6} r={0.9} fill="#1c1917" />
      </g>
      <Rope d="M 120 42 C 122 22 160 10 236 6" />
      <Label x={6} y={14}>On a rope beside a piling or dock</Label>
      <Label x={70} y={116} anchor="end">Funnel in</Label>
    </>
  ),
  bait_pump: (ctx) => (
    <>
      <rect x={0} y={0} width={240} height={86} fill={ctx.url('water')} opacity={0.5} />
      <path d="M 0 86 q 30 -3 60 0 t 60 0 t 60 0 t 60 0 V 120 H 0 Z" fill={ctx.url('sand')} />
      {/* Burrow holes with little mounds beside them */}
      {[
        [24, 104],
        [126, 102],
        [186, 98],
        [212, 108],
      ].map(([hx, hy]) => (
        <g key={hx}>
          <path d={`M ${hx + 3} ${hy} q 5 -6 10 0 Z`} fill="#c7ad78" opacity={0.9} />
          <ellipse cx={hx} cy={hy} rx={2.4} ry={1.2} fill="#3e3222" />
        </g>
      ))}
      {/* The pump: a tube over the hole, the handle pulled up on its rod */}
      <rect x={62} y={30} width={18} height={66} rx={2} fill={ctx.url('pvc')} stroke="#5d6870" strokeWidth={0.8} />
      <Wire d="M 71 8 V 32" width={2.4} color={STEEL} />
      <rect x={48} y={4} width={46} height={7} rx={3.5} fill={ctx.url('pvc')} stroke="#5d6870" strokeWidth={0.8} />
      <rect x={60} y={28} width={22} height={5} rx={1.5} fill="#5d6870" />
      <ellipse cx={71} cy={96} rx={10} ry={2.4} fill="#3e3222" opacity={0.6} />
      <path d="M 54 92 q 17 6 34 0" fill={ctx.url('sand')} />
      {/* A ghost shrimp pumped out onto the sand */}
      <g transform="translate(104 100) rotate(-8)">
        <path d="M -12 0 C -8 -4 6 -4 10 -1 C 12 1 10 4 7 3 C 2 4 -8 4 -12 0 Z" fill="#f6dfe6" stroke="#d29aac" strokeWidth={0.6} />
        {[-6, -2, 2, 6].map((sx) => (
          <path key={sx} d={`M ${sx} -2.6 V 2.8`} stroke="#d29aac" strokeWidth={0.5} />
        ))}
        <path d="M 8 -2 C 14 -8 20 -6 18 -1 C 15 0 11 0 8 -1 Z" fill="#fbeef2" stroke="#d29aac" strokeWidth={0.5} />
      </g>
      <Label x={98} y={20}>Push the tube down</Label>
      <Label x={98} y={34}>and pull the handle up</Label>
      <Label x={236} y={82} anchor="end">Holes with mounds</Label>
      <Label x={126} y={115}>Ghost shrimp</Label>
    </>
  ),
  dip_net: (ctx) => (
    <>
      <rect x={0} y={20} width={240} height={100} fill={ctx.url('water')} />
      <path d="M 0 20 q 10 -2 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0" fill="none" className="stroke-primary" strokeWidth={1} opacity={0.55} />
      {/* Submerged grass */}
      {Array.from({ length: 16 }, (_, i) => 8 + i * 15).map((gx, i) => (
        <path key={gx} d={`M ${gx} 120 q ${i % 2 ? 6 : -6} -20 ${i % 2 ? 3 : -2} -${34 + (i % 4) * 8}`} fill="none" stroke="#5f8a4a" strokeWidth={2.2} strokeLinecap="round" opacity={0.85} />
      ))}
      <Wire d="M 230 0 L 150 62" width={2.8} color={STEEL} />
      {/* The hoop and its fine-mesh bag */}
      <path d="M 96 66 C 96 104 168 108 168 70" fill={ctx.url('mesh')} stroke="#c9d2d8" strokeWidth={0.6} />
      <ellipse cx={132} cy={66} rx={36} ry={9} fill="none" stroke={STEEL.dark} strokeWidth={2.2} />
      <ellipse cx={132} cy={66} rx={36} ry={9} fill="none" stroke={STEEL.light} strokeWidth={0.6} transform="translate(-0.4 -0.6)" />
      <Shrimp x={122} y={86} scale={0.6} />
      <Shrimp x={140} y={92} scale={0.55} />
      <Shrimp x={132} y={80} scale={0.5} />
      <Label x={6} y={12}>Sweep it through grass or along rocks</Label>
      <Label x={176} y={96}>Fine mesh</Label>
    </>
  ),
  seine: (ctx) => (
    <>
      <rect x={0} y={28} width={240} height={92} fill={ctx.url('water')} />
      <path d="M 0 108 q 30 -3 60 0 t 60 0 t 60 0 t 60 0 V 120 H 0 Z" fill={ctx.url('sand')} />
      <path d="M 0 28 q 10 -2 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0" fill="none" className="stroke-primary" strokeWidth={1} opacity={0.55} />
      {/* The net between two poles, bellied back as it's swept */}
      <path d="M 28 30 C 80 44 160 44 212 30 L 212 104 C 160 116 80 116 28 104 Z" fill={ctx.url('mesh')} />
      <path d="M 28 30 C 80 44 160 44 212 30" fill="none" stroke="#e8edf0" strokeWidth={1} />
      <path d="M 28 104 C 80 116 160 116 212 104" fill="none" stroke="#3b3f44" strokeWidth={1.2} />
      {[50, 80, 110, 140, 170, 196].map((fx) => {
        const t = (fx - 28) / 184
        const fy = 30 + 4 * 14 * t * (1 - t) * 1.05
        return <ellipse key={fx} cx={fx} cy={fy} rx={4} ry={2.4} fill="#f2c94c" stroke="#9c7b1c" strokeWidth={0.5} />
      })}
      {[44, 64, 84, 104, 124, 144, 164, 184, 204].map((lx) => {
        const t = (lx - 28) / 184
        const ly = 104 + 4 * 12 * t * (1 - t)
        return <ellipse key={lx} cx={lx} cy={ly} rx={1.8} ry={1.4} fill="#5e666d" />
      })}
      <rect x={24} y={8} width={6} height={104} rx={2} fill={ctx.url('wood')} />
      <rect x={210} y={8} width={6} height={104} rx={2} fill={ctx.url('wood')} />
      <Minnow x={100} y={70} scale={0.7} />
      <Minnow x={124} y={80} scale={0.7} />
      <Minnow x={144} y={66} flip scale={0.7} />
      <Minnow x={116} y={94} flip scale={0.6} />
      <Label x={36} y={20}>Floats</Label>
      <Label x={204} y={20} anchor="end">A pole at each end</Label>
    </>
  ),
  fork: (ctx) => (
    <>
      <rect x={0} y={0} width={240} height={70} fill={ctx.url('water')} opacity={0.35} />
      <Mud {...ctx} floor={70} />
      {/* Turned clods of mud */}
      {[
        [108, 76, 14],
        [132, 80, 11],
        [154, 74, 12],
      ].map(([mx, my, r]) => (
        <path key={mx} d={`M ${mx - r} ${my} q ${r} -${r * 0.9} ${r * 2} 0 Z`} fill="#6b5639" stroke="#3e3020" strokeWidth={0.6} />
      ))}
      {/* Worms in the turned mud */}
      <path d="M 104 92 c 6 -6 12 4 18 -2 s 10 4 14 -1" fill="none" stroke="#b5463f" strokeWidth={3} strokeLinecap="round" />
      <path d="M 104 92 c 6 -6 12 4 18 -2 s 10 4 14 -1" fill="none" stroke="#f08c80" strokeWidth={0.9} strokeLinecap="round" opacity={0.7} />
      <path d="M 150 100 c 4 4 10 -4 16 0 s 8 4 12 0" fill="none" stroke="#7d3f2e" strokeWidth={2.6} strokeLinecap="round" />
      {/* The fork, tines in the mud */}
      <Wire d="M 40 4 L 160 66" width={3.6} color={{ dark: '#3d2a17', mid: '#9a6b3d', light: '#e2b985' }} />
      {[0, 1, 2, 3].map((i) => (
        <Wire key={i} d={`M ${156 + i * 3} ${64 - i * 4} l ${12} ${16}`} width={1.6} color={STEEL} />
      ))}
      <path d="M 152 70 L 168 54" stroke={STEEL.dark} strokeWidth={2.4} strokeLinecap="round" />
      <Label x={236} y={20} anchor="end">Low tide, mud flat</Label>
      <Label x={236} y={116} anchor="end">Bloodworms and sandworms</Label>
    </>
  ),
  scraper: (ctx) => (
    <>
      <rect x={0} y={0} width={240} height={120} fill={ctx.url('water')} opacity={0.25} />
      <rect x={0} y={84} width={240} height={36} fill={ctx.url('water')} />
      <path d="M 0 84 q 10 -2 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0" fill="none" className="stroke-primary" strokeWidth={1} opacity={0.55} />
      {/* A wooden piling with mussels and barnacles down to the low-tide line */}
      <rect x={86} y={0} width={42} height={120} fill={ctx.url('wood')} />
      <path d="M 92 0 V 120 M 104 0 V 120 M 118 0 V 120" stroke="#3d2a17" strokeWidth={0.6} opacity={0.5} />
      {[
        [92, 70, -20],
        [102, 76, 15],
        [114, 68, -10],
        [122, 78, 25],
        [96, 82, 5],
        [112, 84, -25],
      ].map(([mx, my, rot]) => (
        <g key={`${mx}-${my}`} transform={`rotate(${rot} ${mx} ${my})`}>
          <ellipse cx={mx} cy={my} rx={3.4} ry={7} fill="#1f2c48" stroke="#0e1424" strokeWidth={0.5} />
          <path d={`M ${mx - 1} ${my - 5} q -1 5 0 10`} fill="none" stroke="#7d93c4" strokeWidth={0.6} opacity={0.7} />
        </g>
      ))}
      {[
        [94, 52],
        [104, 58],
        [116, 50],
        [124, 60],
        [100, 44],
        [120, 40],
        [110, 64],
      ].map(([bx, by]) => (
        <g key={`${bx}-${by}`}>
          <path d={`M ${bx - 3.4} ${by + 2} L ${bx - 1.6} ${by - 3} H ${bx + 1.6} L ${bx + 3.4} ${by + 2} Z`} fill="#e9e4d6" stroke="#9e9682" strokeWidth={0.5} />
          <path d={`M ${bx - 1.2} ${by - 2.4} H ${bx + 1.2}`} stroke="#6b6555" strokeWidth={0.7} />
        </g>
      ))}
      {/* The putty knife, blade under a cluster */}
      <g transform="rotate(-24 150 76)">
        <rect x={140} y={72} width={28} height={9} rx={2} fill="#c9d1d7" stroke="#5d6870" strokeWidth={0.6} />
        <rect x={168} y={72.5} width={10} height={8} fill="#8c99a4" />
        <rect x={178} y={71} width={40} height={11} rx={4} fill={ctx.url('wood')} stroke="#3d2a17" strokeWidth={0.6} />
      </g>
      <Label x={6} y={16}>Barnacles</Label>
      <Label x={6} y={30}>and mussels,</Label>
      <Label x={6} y={44}>low-tide line</Label>
      <Label x={236} y={40} anchor="end">Putty knife</Label>
    </>
  ),
  squid_jig: (ctx) => (
    <>
      <rect x={0} y={0} width={240} height={120} fill="#0d1a24" opacity={0.55} />
      <path d="M 70 0 L 0 120 H 200 L 130 0 Z" fill={ctx.url('light')} />
      <Label x={6} y={14}>Edge of the light</Label>
      <path d="M 150 0 L 147.4 43.5" fill="none" stroke="#dfe6ea" strokeWidth={0.6} opacity={0.8} />
      <g transform="rotate(-32 120 60)">
        {/* Shrimp-shaped body in cloth, with eyes and a lead keel */}
        <path d="M 96 60 C 100 52 132 50 146 56 C 150 58 150 62 146 64 C 132 70 100 68 96 60 Z" fill={ctx.url('jig')} stroke="#7a3412" strokeWidth={0.7} />
        {[106, 114, 122, 130].map((sx) => (
          <path key={sx} d={`M ${sx} 54.5 q 1.6 5.5 0 11`} fill="none" stroke="#7a3412" strokeWidth={0.5} opacity={0.6} />
        ))}
        <path d="M 120 66 q 10 6 22 -2" fill="#606a72" stroke="#2c3135" strokeWidth={0.5} />
        <circle cx={140} cy={58} r={2.4} fill="#1a1a1a" stroke="#f2f2f2" strokeWidth={0.6} />
        <path d="M 146 58 L 156 50 M 146 62 L 156 66" stroke="#d98b52" strokeWidth={0.6} />
        {/* The crown of barbless pins at the tail */}
        {Array.from({ length: 9 }, (_, i) => -40 + i * 10).map((deg) => {
          const r = (deg * Math.PI) / 180
          const x2 = 92 - 10 * Math.cos(r)
          const y2 = 60 + 10 * Math.sin(r)
          return (
            <g key={deg}>
              <path d={`M 96 60 L ${x2} ${y2}`} stroke="#d3dae0" strokeWidth={0.6} />
              <circle cx={x2} cy={y2} r={0.7} fill="#d3dae0" />
            </g>
          )
        })}
      </g>
      <Label x={236} y={110} anchor="end">Crown of barbless pins</Label>
    </>
  ),
  eel_pot: (ctx) => (
    <>
      <Water {...ctx} floor={100} />
      {/* A cylinder pot lying on the bottom, funnel toward the current. */}
      <ellipse cx={170} cy={82} rx={12} ry={18} fill={ctx.url('wire')} stroke={STEEL.dark} strokeWidth={1.2} />
      <path d="M 70 64 H 170 M 70 100 H 170" stroke={STEEL.dark} strokeWidth={1.2} />
      <rect x={70} y={64} width={100} height={36} fill={ctx.url('wire')} />
      <rect x={70} y={64} width={100} height={36} fill={ctx.url('galv')} />
      <ellipse cx={70} cy={82} rx={12} ry={18} fill={ctx.url('wire')} stroke={STEEL.dark} strokeWidth={1.2} />
      {/* The funnel: wide at the mouth, a small hole inside. */}
      <path d="M 60 66 L 86 79 M 60 98 L 86 85" stroke={STEEL.mid} strokeWidth={1} />
      <ellipse cx={87} cy={82} rx={2.4} ry={3.6} fill="#2c3135" opacity={0.6} />
      {/* Bait inside, and an eel nosing in. */}
      <path d="M 128 76 c 3 -3 12 -3 14 0 l -1 9 c -4 2 -9 2 -12 0 Z" fill="#f2b6a8" stroke="#b5655a" strokeWidth={0.5} />
      <Eel x={14} y={84} />
      <Rope d="M 170 64 C 178 40 196 22 214 10" />
      <ellipse cx={218} cy={8} rx={8} ry={4} fill="#f08a4b" stroke="#a63f1a" strokeWidth={0.6} />
      <Label x={6} y={14}>Set overnight on the bottom</Label>
      <Label x={6} y={58}>Funnel in</Label>
      <Label x={236} y={30} anchor="end">Float</Label>
      <Label x={128} y={114} anchor="middle">Bait inside</Label>
    </>
  ),
  grunion: (ctx) => (
    <>
      {/* Night: the wet slope after a high tide, a wave sliding back. */}
      <rect x={0} y={0} width={240} height={120} fill="#0f1c2b" opacity={0.85} />
      <circle cx={210} cy={18} r={7} fill="#f3eccf" opacity={0.9} />
      <path d="M 0 40 C 60 44 140 52 240 60 V 120 H 0 Z" fill={ctx.url('sand')} />
      <path d="M 0 40 C 60 44 140 52 240 60 V 34 C 140 30 60 26 0 22 Z" fill={ctx.url('water')} />
      <path d="M 0 40 C 60 44 140 52 240 60" fill="none" stroke="#ffffff" strokeWidth={1.6} opacity={0.55} strokeDasharray="4 3" />
      <path d="M 0 52 C 60 56 140 64 240 72" fill="none" stroke="#ffffff" strokeWidth={0.6} opacity={0.25} />
      {/* Females dug in tail first, males curled beside them. */}
      <Grunion x={70} y={70} angle={-70} />
      <Grunion x={84} y={74} angle={-20} />
      <Grunion x={132} y={78} angle={-75} />
      <Grunion x={146} y={84} angle={10} />
      <Grunion x={180} y={88} angle={-65} />
      <NightLabel x={6} y={14}>Night, after the high tide</NightLabel>
      <NightLabel x={236} y={112} anchor="end">By hand only, on open run nights</NightLabel>
    </>
  ),
  ohiki: (ctx) => (
    <>
      <rect x={0} y={0} width={240} height={120} fill="#0f1c2b" opacity={0.85} />
      <path d="M 0 30 C 80 26 160 34 240 30 V 0 H 0 Z" fill={ctx.url('water')} />
      <rect x={0} y={30} width={240} height={90} fill={ctx.url('sand')} />
      {/* The flashlight's beam fanning across the sand. */}
      <path d="M 26 104 L 230 48 L 230 112 Z" fill={ctx.url('light')} />
      <rect x={10} y={100} width={22} height={8} rx={2} transform="rotate(-14 21 104)" fill="#3d464e" stroke="#1c2125" strokeWidth={0.6} />
      {[
        [96, 92],
        [150, 70],
        [198, 86],
      ].map(([hx, hy]) => (
        <ellipse key={hx} cx={hx + 18} cy={hy + 6} rx={3} ry={1.4} fill="#3e3222" />
      ))}
      <GhostCrab x={96} y={92} />
      <GhostCrab x={150} y={70} />
      <GhostCrab x={198} y={86} />
      <rect x={40} y={56} width={20} height={22} rx={2} fill={ctx.url('bucket')} />
      <ellipse cx={50} cy={56} rx={10} ry={2.6} fill="#7a2f12" />
      <NightLabel x={6} y={14}>Night, on the dry sand</NightLabel>
      <NightLabel x={236} y={42} anchor="end">Run to their holes</NightLabel>
    </>
  ),
  tiny_hook: (ctx) => (
    <>
      <Water {...ctx} top={36} floor={104} />
      <path d="M 0 36 q 15 -2 30 0 t 30 0 t 30 0 t 30 0 t 30 0 t 30 0 t 30 0 t 30 0" fill="none" className="stroke-primary" strokeWidth={1} opacity={0.55} />
      {/* A light rod tip and line down to a small float. */}
      <Wire d="M 0 6 L 96 14" width={2.2} color={STEEL} />
      <path d="M 96 14 L 120 32" stroke="#8c99a4" strokeWidth={0.6} />
      <ellipse cx={120} cy={34} rx={3} ry={5} fill="#f2762e" stroke="#a8461a" strokeWidth={0.5} />
      <path d="M 120 39 V 70" stroke="#8c99a4" strokeWidth={0.6} />
      {/* The tiny hook with a pinch of bread. */}
      <path d="M 120 70 v 5 a 3 3 0 0 1 -6 0" fill="none" stroke="#3d464e" strokeWidth={0.9} />
      <circle cx={117} cy={77} r={2.6} fill="#f4ecd8" stroke="#c9b893" strokeWidth={0.4} />
      <Minnow x={98} y={80} scale={0.7} />
      <Minnow x={138} y={74} flip scale={0.6} />
      <Minnow x={130} y={90} flip scale={0.7} />
      <Label x={6} y={30}>Light rod</Label>
      <Label x={128} y={32}>Small float</Label>
      <Label x={236} y={114} anchor="end">Tiny hook, a pinch of bait</Label>
    </>
  ),
  fiddler_bucket: (ctx) => (
    <>
      <rect x={0} y={0} width={240} height={40} fill={ctx.url('water')} opacity={0.3} />
      {[6, 14, 20, 28, 210, 220, 230].map((gx, i) => (
        <path key={gx} d={`M ${gx} 46 q ${i % 2 ? 3 : -3} -18 ${i % 2 ? 5 : -2} -${28 + (i % 3) * 6}`} fill="none" stroke="#7a9a52" strokeWidth={1.6} strokeLinecap="round" />
      ))}
      <path d="M 0 44 q 40 -4 80 0 t 80 0 t 80 0 V 120 H 0 Z" fill={ctx.url('mud')} />
      {/* Burrow holes */}
      {[
        [40, 70],
        [64, 96],
        [196, 64],
        [214, 92],
        [176, 106],
      ].map(([hx, hy]) => (
        <ellipse key={hx} cx={hx} cy={hy} rx={3} ry={1.4} fill="#1f170e" />
      ))}
      {/* A bucket sunk so its rim is level with the mud */}
      <ellipse cx={120} cy={80} rx={24} ry={7} fill="#2a1f14" />
      <ellipse cx={120} cy={80} rx={24} ry={7} fill="none" stroke={ctx.url('bucket')} strokeWidth={3.4} />
      <path d="M 99 78 q 21 -6 42 0" fill="none" stroke="#ffd0b0" strokeWidth={0.8} opacity={0.6} />
      <Fiddler x={84} y={76} />
      <Fiddler x={74} y={90} />
      <Fiddler x={160} y={74} flip />
      <Fiddler x={154} y={92} flip />
      <Fiddler x={176} y={84} flip />
      <path d="M 62 104 C 74 100 86 94 94 88" fill="none" stroke="#ffffff" strokeWidth={0.8} opacity={0.5} strokeDasharray="2 2" />
      <Label x={6} y={14}>Low tide, marsh edge</Label>
      <Label x={120} y={108} anchor="middle">Bucket sunk level with the mud</Label>
    </>
  ),
}
