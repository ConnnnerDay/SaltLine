/** Small line pictures for the profile choices (lib/profile-options), in
 * the same 32×24 style as FishingTypeIcon. Decorative: each choice's label
 * says what it is. */

const W = 'M1 21c2.5-1.4 4.5-1.4 7 0s4.5 1.4 7 0 4.5-1.4 7 0 4.5 1.4 7 0'

function Line({ children, className }: { children: React.ReactNode; className?: string }) {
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
      {children}
    </svg>
  )
}

const DASH = '1.5 1.5'

const METHODS: Record<string, React.ReactNode> = {
  // Line down to a sinker resting on the bottom, hook on a leader.
  bottom: (
    <>
      <path d="M1 4h30" opacity="0.5" />
      <path d="M12 1v15" strokeDasharray={DASH} />
      <path d="M10 16h4l-1 4h-2z" fill="currentColor" />
      <path d="M12 12h8v3a2 2 0 0 1-4 0" />
      <path d="M1 22c6-2 10 0 15-1s10-1 15 0" />
    </>
  ),
  // A float riding the surface, bait hanging below.
  float: (
    <>
      <path d={'M1 10c2.5-1.4 4.5-1.4 7 0s4.5 1.4 7 0 4.5-1.4 7 0 4.5 1.4 7 0'} opacity="0.6" />
      <path d="M16 1v3" />
      <ellipse cx="16" cy="8" rx="3" ry="4" />
      <path d="M13 8h6" />
      <path d="M16 12v6" strokeDasharray={DASH} />
      <path d="M16 18v2a2 2 0 0 0 3 0" />
    </>
  ),
  // A lure flying out on an arc.
  casting: (
    <>
      <path d="M3 20C8 4 22 2 27 10" strokeDasharray={DASH} />
      <path d="M24 11c2-2 5-2 6 0-1 2-4 2-6 0z" fill="currentColor" />
      <path d="M3 20 1 23" />
    </>
  ),
  // A fly rod's tight loop of line rolling out over the water.
  fly: (
    <>
      <path d="M2 22 12 6" />
      <path d="M12 6C18 2 26 2 29 5c-3 2-10 2-16 3" />
      <path d="M29 5l1 3" />
      <path d="M28 8.5c1-.6 2-.6 2.6 0-.6.9-1.6.9-2.6 0z" fill="currentColor" />
      <path d="M1 22h30" opacity="0.5" />
    </>
  ),
  // A jig straight down with up-and-down arrows.
  jigging: (
    <>
      <path d="M1 4h30" opacity="0.5" />
      <path d="M13 1v11" strokeDasharray={DASH} />
      <path d="M11 12c0-1 4-1 4 0l-1 8h-2z" fill="currentColor" />
      <path d="M22 9v10M19.5 11.5 22 9l2.5 2.5M19.5 16.5 22 19l2.5-2.5" />
    </>
  ),
  // A boat under way with two lines streaming behind it.
  trolling: (
    <>
      <path d="M18 10h12l-2 4H20z" />
      <path d="M20 10l-4-5M22 10l-3-6" />
      <path d="M16 5 4 19M19 4 1 15" strokeDasharray={DASH} />
      <path d={W} opacity="0.6" />
    </>
  ),
  // A boat sliding sideways with the wind, line straight down.
  drifting: (
    <>
      <path d="M12 8h14l-2 4H14z" />
      <path d="M20 12v9" strokeDasharray={DASH} />
      <path d="M2 4h7M6 1.5 9 4 6 6.5" />
      <path d="M1 14c2.5-1.4 4.5-1.4 7 0" opacity="0.6" />
      <path d="M24 14c2.5-1.4 4.5-1.4 7 0" opacity="0.6" />
    </>
  ),
  // A sabiki: a string of little hooks with baitfish on two.
  bait: (
    <>
      <path d="M16 1v21" strokeDasharray={DASH} />
      {[5, 10, 15].map((y) => (
        <path key={y} d={`M16 ${y}h4v2a1.5 1.5 0 0 1-3 0`} />
      ))}
      <path d="M20 12c2-2 6-2 8 0-2 2-6 2-8 0zM28 12l2.5-1.5v3z" fill="currentColor" />
      <path d="M15 22h2" strokeWidth="3" />
    </>
  ),
}

// Fish shapes, each nudging at the group: flat on the bottom, a redfish
// with its tail spot, a forked-tail mackerel, a deep-bodied fish by a
// piling, a shark.
const TARGETS: Record<string, React.ReactNode> = {
  bottom: (
    <>
      <path d="M4 15c5-6 17-6 22-1l4-3v7l-4-2c-5 4-17 4-22-1z" />
      <circle cx="9" cy="13" r="0.8" fill="currentColor" />
      <path d="M1 21h30" opacity="0.6" />
    </>
  ),
  inshore_slam: (
    <>
      <path d="M3 12c5-6 16-7 22-2l5-4v12l-5-4c-6 5-17 4-22-2z" />
      <circle cx="22" cy="11" r="1.4" fill="currentColor" />
      <circle cx="7" cy="11" r="0.8" fill="currentColor" />
      <path d="M8 15l1 2" />
    </>
  ),
  pelagic: (
    <>
      <path d="M2 12c6-4 15-5 22-1l6-6-2 7 2 7-6-6c-7 4-16 3-22-1z" />
      <path d="M12 8.5l2-3 2 2.6M12 15.5l2 2.5 2-2" />
      <circle cx="6" cy="11.5" r="0.8" fill="currentColor" />
    </>
  ),
  structure: (
    <>
      <path d="M27 1v22M30 1v22" />
      <path d="M2 12c3-8 13-9 18-3l4-3v12l-4-3c-5 6-15 5-18-3z" />
      <path d="M8 6v12M12 5.5v13M16 6.5v11" opacity="0.6" />
      <circle cx="5" cy="11" r="0.8" fill="currentColor" />
    </>
  ),
  gamefish: (
    <>
      <path d="M1 14c6-3 14-4 21-2l7-7-2 8 3 6-8-4c-6 2-14 2-21-1z" />
      <path d="M11 12l3-6 3 5.5M12 15.5l2 4 1-4" />
      <path d="M5 13.5h2" />
    </>
  ),
  // A flounder from above: an oval body fringed with fins, both eyes on
  // one side, lying on the sand.
  flatfish: (
    <>
      <path d="M3 12c3-7 16-8 21-2l5-3v10l-5-3c-5 6-18 5-21-2z" />
      <path d="M5 9.5c4-4 13-4 17-1M5 14.5c4 4 13 4 17 1" opacity="0.5" />
      <circle cx="7.5" cy="10" r="0.9" fill="currentColor" />
      <circle cx="9" cy="12.5" r="0.9" fill="currentColor" />
      <path d="M1 21h30" opacity="0.6" />
    </>
  ),
  // A salmon leaping a wave: hooked jaw, small adipose fin.
  salmon: (
    <>
      <path d="M3 13c5-7 15-9 21-5l6-4-1 7 2 6-7-3c-6 4-16 4-21-1z" />
      <path d="M3 13l2 1.5" />
      <path d="M13 6.5l3-2 2 2.6M20 7.5l1-1.5" />
      <circle cx="7" cy="11" r="0.8" fill="currentColor" />
      <path d="M1 21c3-2 6-2 9 0s6 2 9 0 6-2 9 0" opacity="0.6" />
    </>
  ),
  // A rockfish: spiny dorsal, big mouth, beside kelp.
  rockfish: (
    <>
      <path d="M3 13c3-6 13-8 19-4l5-3v12l-5-3c-6 5-16 4-19-2z" />
      <path d="M8 8l1-4 2 3.5 1.5-4 1.5 4 1.5-3.5 1 4" />
      <path d="M3 13h4" />
      <circle cx="7" cy="11" r="0.9" fill="currentColor" />
      <path d="M30 23c-2-4 2-6 0-10s2-6 0-10" opacity="0.6" />
    </>
  ),
}

/** The sun's place in the sky for each time of day; a moon for night. */
const TIMES: Record<string, React.ReactNode> = {
  dawn: (
    <>
      <path d="M1 18h30" />
      <path d="M10 18a6 6 0 0 1 12 0" />
      <path d="M16 8v2M8 12l1.5 1.5M24 12l-1.5 1.5" />
      <path d="M4 22h24" opacity="0.5" />
    </>
  ),
  morning: (
    <>
      <path d="M1 20h30" opacity="0.6" />
      <circle cx="10" cy="11" r="4" />
      <path d="M10 3v2M3 11h2M15 11h2M5 6l1.4 1.4M15 6l-1.4 1.4" />
    </>
  ),
  afternoon: (
    <>
      <path d="M1 20h30" opacity="0.6" />
      <circle cx="16" cy="9" r="4" />
      <path d="M16 1v2M8 9h2M22 9h2M10.5 3.5l1.4 1.4M21.5 3.5l-1.4 1.4M10.5 14.5l1.4-1.4M21.5 14.5l-1.4-1.4" />
    </>
  ),
  evening: (
    <>
      <path d="M1 20h30" opacity="0.6" />
      <circle cx="23" cy="14" r="4" />
      <path d="M23 6v2M16 14h2M28 9.5l-1.4 1.4M18 9.5l1.4 1.4" />
    </>
  ),
  night: (
    <>
      <path d="M1 20h30" opacity="0.6" />
      <path d="M18 4a6 6 0 1 0 6 9 5 5 0 0 1-6-9z" />
      <path d="M7 5v2M6 6h2M26 3v2M25 4h2" />
    </>
  ),
}

const GEAR: Record<string, React.ReactNode> = {
  // A plug with two trebles.
  lures: (
    <>
      <path d="M4 10c4-4 18-4 22 0-4 4-18 4-22 0z" />
      <path d="M26 10l3-1.5M4 10 1 10" />
      <circle cx="22" cy="9.5" r="0.9" fill="currentColor" />
      <path d="M10 13v3m-2 0a2 2 0 0 0 4 0M18 13v3m-2 0a2 2 0 0 0 4 0" />
    </>
  ),
  // A baitfish hooked through the lips.
  live: (
    <>
      <path d="M8 12c4-4 13-4 17 0-4 4-13 4-17 0zM8 12l-5-3v6z" />
      <circle cx="21" cy="11.5" r="0.9" fill="currentColor" />
      <path d="M27 2v8a3 3 0 0 1-6 0" />
    </>
  ),
  // A chunk of cut bait on a circle hook.
  cut: (
    <>
      <path d="M3 9h13l-2 8H5z" />
      <path d="M7 9l-1 8M11 9l-1 8" opacity="0.6" />
      <path d="M27 3v9a5 5 0 1 1-8-4" />
    </>
  ),
}

export function MethodIcon({ method, className }: { method: string; className?: string }) {
  return METHODS[method] ? <Line className={className}>{METHODS[method]}</Line> : null
}
export function TargetIcon({ group, className }: { group: string; className?: string }) {
  return TARGETS[group] ? <Line className={className}>{TARGETS[group]}</Line> : null
}
export function TimeIcon({ time, className }: { time: string; className?: string }) {
  return TIMES[time] ? <Line className={className}>{TIMES[time]}</Line> : null
}
export function GearIcon({ gear, className }: { gear: 'lures' | 'live' | 'cut'; className?: string }) {
  return <Line className={className}>{GEAR[gear]}</Line>
}

/** One to three hooks: the level at a glance. */
export function LevelIcon({ level, className }: { level: number; className?: string }) {
  return (
    <svg viewBox="0 0 36 24" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      {[0, 1, 2].map((i) => {
        const x = 9 + i * 10
        return (
          // An eye, the shank, the bend and a barbed point.
          <g key={i} className={i < level ? '' : 'opacity-25'}>
            <circle cx={x} cy={3.6} r={1.5} />
            <path d={`M${x} 5.1 V15 a3.6 3.6 0 0 1 -7.2 0 V12.2 l1.9 2`} />
          </g>
        )
      })}
    </svg>
  )
}
