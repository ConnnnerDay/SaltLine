import { cx } from './ui/cx'

/**
 * A small line icon for each section heading ("Tides", "Sun & moon",
 * "Size & bag limits"...), tinted by topic: water things in the rain
 * blue, fish and tackle in teal, sun and time in amber, rules and data
 * in the muted text color. Decorative (`aria-hidden`): the heading text
 * is right beside it. Unknown titles get no icon.
 */
type Icon = { tone: string; path: React.ReactNode }

const FISH: Icon = {
  tone: 'text-primary',
  path: (
    <>
      <path d="M3 12c3-4.5 8-6 12.5-3.5L20 5v14l-4.5-3.5C11 18 6 16.5 3 12z" />
      <path d="M8 11.5h.01" />
    </>
  ),
}
const HOOK: Icon = {
  tone: 'text-primary',
  path: <path d="M15 3v10a5 5 0 0 1-10 0v-2l3 2.5M15 3l-2 2" />,
}
const WAVES: Icon = {
  tone: 'text-rain',
  path: <path d="M2 9c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2M2 15c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2" />,
}
const TIDE: Icon = {
  tone: 'text-rain',
  path: (
    <>
      <path d="M2 18c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2" />
      <path d="M12 13V4M8.5 7.5 12 4l3.5 3.5" />
    </>
  ),
}
const CALENDAR: Icon = {
  tone: 'text-amber',
  path: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
}
const PIN: Icon = {
  tone: 'text-accent',
  path: (
    <>
      <path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </>
  ),
}
const CLOCK: Icon = {
  tone: 'text-amber',
  path: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
}
const RULER: Icon = {
  tone: 'text-text-muted',
  path: (
    <>
      <rect x="2.5" y="8" width="19" height="8" rx="1.5" />
      <path d="M6.5 8v3M10.5 8v4M14.5 8v3M18.5 8v4" />
    </>
  ),
}
const NOTE: Icon = {
  tone: 'text-text-muted',
  path: (
    <>
      <path d="M6 3.5h9l3.5 3.5v13.5H6z" />
      <path d="M9 11h6M9 15h6" />
    </>
  ),
}
const ALERT: Icon = {
  tone: 'text-marginal-text',
  path: (
    <>
      <path d="M12 3.5 2.5 20h19z" />
      <path d="M12 10v4M12 17h.01" />
    </>
  ),
}

const ICONS: Record<string, Icon> = {
  "what's biting": FISH,
  'know it when you land it': FISH,
  'fish counts': FISH,
  'fish seen nearby lately': FISH,
  'best of your spots today': FISH,
  "what they're doing": FISH,
  'if you hook one': HOOK,
  'rigs & tips': HOOK,
  'rigs for today': HOOK,
  'how to rig it': HOOK,
  'how to catch it': HOOK,
  'how to catch & rig it': HOOK,
  'quick take': NOTE,
  'pack for today': {
    tone: 'text-primary',
    path: (
      <>
        <rect x="3.5" y="8" width="17" height="12" rx="2" />
        <path d="M9 8V5.5h6V8M3.5 13h17" />
      </>
    ),
  },
  'bait this month': {
    tone: 'text-accent',
    path: <path d="M4 16c2-6 5 2 8-3s5-1 8-6M18 6.5l2 .5-.5 2" />,
  },
  'when to fish': CLOCK,
  'tides': TIDE,
  'tidal current': TIDE,
  'wind & waves': {
    tone: 'text-primary',
    path: <path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8" />,
  },
  'surf zone': WAVES,
  'pressure & water temperature': {
    tone: 'text-rain',
    path: (
      <>
        <path d="M4.5 17a9 9 0 1 1 15 0" />
        <path d="M12 13l4-4" />
      </>
    ),
  },
  'sun & moon': {
    tone: 'text-amber',
    path: (
      <>
        <circle cx="9" cy="10" r="3.5" />
        <path d="M9 3v1.5M3 10h1.5M4.8 5.8l1 1M13.2 5.8l-1 1" />
        <path d="M20 16.5A5 5 0 0 1 14 12a5 5 0 1 0 6 4.5z" />
      </>
    ),
  },
  'next few days': CALENDAR,
  'species calendar': CALENDAR,
  'best bet this week': CALENDAR,
  'runs & migrations': {
    tone: 'text-primary',
    path: <path d="M3 17c4 0 4-10 9-10s5 10 9 10M17 4l4 3-4 3" />,
  },
  'nearby spots today': PIN,
  'where to fish': PIN,
  'where & when': PIN,
  'size & bag limits': RULER,
  'today vs your limits': {
    tone: 'text-text-muted',
    path: <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4" />,
  },
  'live cams': {
    tone: 'text-text-muted',
    path: (
      <>
        <rect x="3" y="7" width="13" height="11" rx="2" />
        <path d="M16 11l5-3v9l-5-3" />
      </>
    ),
  },
  'data sources': {
    tone: 'text-text-muted',
    path: (
      <>
        <ellipse cx="12" cy="6" rx="7.5" ry="2.5" />
        <path d="M4.5 6v12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5V6M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5" />
      </>
    ),
  },
  warnings: ALERT,
  'federal rule changes': NOTE,
  'log a catch': NOTE,
  'your patterns': {
    tone: 'text-primary',
    path: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  },
}

export function SectionIcon({ title, className }: { title: string; className?: string }) {
  const icon = ICONS[title.toLowerCase()]
  if (!icon) return null
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cx('shrink-0', icon.tone, className)}
    >
      {icon.path}
    </svg>
  )
}
