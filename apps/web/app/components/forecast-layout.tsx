'use client'

import { createContext, useContext, useState } from 'react'
import { cx } from './ui/cx'
import { WindArrow } from './wind-arrow'
import type { ForecastLayout } from '@/app/api/preferences/route'

/**
 * The signed-in user's forecast arrangement (`forecast_layout` in their
 * profile), shared by the parts of the forecast it shapes: the headline
 * stat tiles (`HeadlineStats`) and the tabbed sections (`ForecastTabs`,
 * which also hosts the Customize editor). Kept in one client context so a
 * change in the editor shows everywhere at once, before it's saved.
 */

export const EMPTY_LAYOUT: ForecastLayout = { tabs: {}, hidden: [] }

/** The headline tiles shown when the user hasn't picked their own. */
export const DEFAULT_STATS = ['water', 'wind', 'waves', 'confidence']
export const MAX_STATS = 4

export type StatTileData = {
  key: string
  label: string
  value: string
  note?: string
  /** The wind tile's direction, drawn as an arrow beside the value. */
  windFrom?: string | null
  /** Border-top color class for the tile. */
  rule: string
}

type LayoutState = {
  layout: ForecastLayout
  setLayout: (layout: ForecastLayout) => void
  editing: boolean
  setEditing: (editing: boolean) => void
  canCustomize: boolean
  /** Every headline stat available for this spot, in default order. */
  statOptions: { key: string; label: string }[]
}

const LayoutContext = createContext<LayoutState | null>(null)

export function useForecastLayout(): LayoutState {
  const state = useContext(LayoutContext)
  if (!state) throw new Error('useForecastLayout must be used inside ForecastLayoutProvider')
  return state
}

export function ForecastLayoutProvider({
  initial,
  canCustomize,
  statOptions,
  children,
}: {
  initial: ForecastLayout | null
  canCustomize: boolean
  statOptions: { key: string; label: string }[]
  children: React.ReactNode
}) {
  const [layout, setLayout] = useState<ForecastLayout>(initial ?? EMPTY_LAYOUT)
  const [editing, setEditing] = useState(false)
  return (
    <LayoutContext.Provider value={{ layout, setLayout, editing, setEditing, canCustomize, statOptions }}>
      {/* `data-density` drives the compact view: Card and the section
          stacks shrink their padding/gaps under it (in-data-[density=compact]). */}
      <div data-density={layout.compact ? 'compact' : 'comfortable'} className="contents">
        {children}
      </div>
    </LayoutContext.Provider>
  )
}

/** The stat keys to show: the user's pick (those available here), else
 * the defaults, topped up from the other options if some are missing. */
export function chosenStats(layout: ForecastLayout, available: string[]): string[] {
  const picked = (layout.stats ?? []).filter((key) => available.includes(key))
  if (picked.length > 0) return picked.slice(0, MAX_STATS)
  const defaults = DEFAULT_STATS.filter((key) => available.includes(key))
  const extra = available.filter((key) => !defaults.includes(key))
  return [...defaults, ...extra].slice(0, MAX_STATS)
}

const GRID_COLS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-2 sm:grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-4',
}

/** The headline card's row of stat tiles, as the user arranged them. */
/** A small line icon per headline number, tinted by what it measures:
 * water things in the rain blue, wind and waves in teal, sun in amber. */
const STAT_ICONS: Record<string, { tone: string; path: React.ReactNode }> = {
  water: {
    tone: 'text-rain',
    path: (
      <>
        <path d="M10 13.5V5a2 2 0 1 1 4 0v8.5a4 4 0 1 1-4 0z" />
        <path d="M12 16.5v-6" />
      </>
    ),
  },
  wind: { tone: 'text-primary', path: <path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8" /> },
  waves: {
    tone: 'text-primary',
    path: <path d="M2 12c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2M2 17c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2" />,
  },
  confidence: { tone: 'text-go-text', path: <path d="M4 20v-4M9 20v-8M14 20v-12M19 20V4" /> },
  air: {
    tone: 'text-amber',
    path: (
      <>
        <path d="M10 13.5V5a2 2 0 1 1 4 0v8.5a4 4 0 1 1-4 0z" />
        <path d="M17 6h3M17 10h2" />
      </>
    ),
  },
  rain: { tone: 'text-rain', path: <path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" /> },
  tide: {
    tone: 'text-rain',
    path: (
      <>
        <path d="M2 17c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2" />
        <path d="M12 12V3M8.5 6.5 12 3l3.5 3.5" />
      </>
    ),
  },
  pressure: {
    tone: 'text-text-muted',
    path: (
      <>
        <path d="M4.5 17a9 9 0 1 1 15 0" />
        <path d="M12 13l4-4" />
      </>
    ),
  },
  sun: {
    tone: 'text-amber',
    path: <path d="M4 18h16M7 18a5 5 0 0 1 10 0M12 4v3M5.6 8.6l2 2M18.4 8.6l-2 2M2 22h20" />,
  },
}

function StatIcon({ stat }: { stat: string }) {
  const icon = STAT_ICONS[stat]
  if (!icon) return null
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cx('shrink-0', icon.tone)}
    >
      {icon.path}
    </svg>
  )
}

export function HeadlineStats({ stats }: { stats: StatTileData[] }) {
  const { layout } = useForecastLayout()
  const byKey = new Map(stats.map((stat) => [stat.key, stat]))
  const keys = chosenStats(layout, stats.map((stat) => stat.key))
  if (keys.length === 0) return null
  return (
    <dl className={cx('grid gap-px border-t border-border bg-border', GRID_COLS[keys.length])}>
      {keys.map((key) => {
        const stat = byKey.get(key)!
        return (
          // One wrapper per dt/dd group: a <dl> allows a single <div>
          // around each group, and screen readers lose the pairing deeper.
          <div key={key} className={cx('flex h-full flex-col gap-1 border-t-2 bg-surface px-5 py-4 sm:px-6', stat.rule)}>
            <dt className="section-label flex items-center gap-1.5">
              <StatIcon stat={key} />
              {stat.label}
            </dt>
            <dd className="flex items-center gap-2 text-2xl font-bold tracking-tight text-text">
              {stat.windFrom && <WindArrow direction={stat.windFrom} className="h-6 w-6" />}
              {stat.value}
            </dd>
            {stat.note && <dd className="text-xs text-text-muted">{stat.note}</dd>}
          </div>
        )
      })}
    </dl>
  )
}

type DisplayOption = 'show_summary' | 'show_weather' | 'biting_photos'

/** Renders its children unless the user turned this display option off
 * in Customize (all default to on). */
export function ShowIf({ option, children }: { option: DisplayOption; children: React.ReactNode }) {
  const { layout } = useForecastLayout()
  return layout[option] === false ? null : <>{children}</>
}

/** Renders the `index`-th "What's biting" pick only within the user's
 * chosen count (all, by default). */
export function WithinBitingCount({ index, children }: { index: number; children: React.ReactNode }) {
  const { layout } = useForecastLayout()
  return layout.biting_count && index >= layout.biting_count ? null : <>{children}</>
}
