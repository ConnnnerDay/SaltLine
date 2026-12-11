'use client'

import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { length, type Units } from '@/lib/units'
import { parseSizeRule, type SizeLimit } from '@/lib/size-rule'
import { cx } from './ui/cx'

type RuleText = Parameters<typeof parseSizeRule>[0]

/** A fish lying nose-left on the board, stretched to its length. */
const FISH =
  'M0 15C4 6 14 2 30 3C52 4 70 8 82 13L96 3C98 2 100 3 99 6L94 15L99 24C100 27 98 28 96 27L82 17C70 22 52 26 30 27C14 28 4 24 0 15Z'

/** Drag snaps to quarter inches, or half centimetres. */
function snap(inches: number, units: Units): number {
  if (units === 'metric') return Math.round(inches * 2.54 * 2) / 2 / 2.54
  return Math.round(inches * 4) / 4
}

/**
 * One measuring board: too small, keep, and (for a slot) too big. Given
 * `onChange`, it is also how you measure: drag the fish's tail along the
 * board (or use the arrow keys) and `value` follows.
 */
export function Board({
  limit,
  units,
  label,
  value,
  onChange,
}: {
  limit: SizeLimit
  units: Units
  label?: string
  value?: number | null
  onChange?: (inches: number) => void
}) {
  const boardRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  // "One over 26 in" above a 14-20 in slot: 20-26 is too big, and only
  // past 26 may one be kept. When the allowance starts at the slot's top,
  // everything past the slot is amber.
  const overFrom = limit.over && limit.max !== null ? Math.max(limit.over.size, limit.max) : null
  const top = overFrom ?? limit.max ?? limit.min
  const end = Math.max(10, Math.ceil((top * 1.3) / 5) * 5)
  const pct = (inches: number) => (Math.min(inches, end) / end) * 100
  const ticks = Array.from({ length: end + 1 }, (_, i) => i)
  const gap = overFrom !== null && limit.max !== null && overFrom > limit.max
  const fish = value != null && value > 0 ? Math.min(value, end) : null

  const at = (event: PointerEvent) => {
    const box = boardRef.current?.getBoundingClientRect()
    if (!box || !onChange) return
    const inches = ((event.clientX - box.left) / box.width) * end
    onChange(snap(Math.min(end, Math.max(0.25, inches)), units))
  }
  const keys = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 0
    if (!step || !onChange) return
    event.preventDefault()
    const by = units === 'metric' ? 1 / 2.54 : 0.5
    onChange(snap(Math.min(end, Math.max(0.25, (value ?? limit.min) + step * by)), units))
  }
  const interactive = onChange
    ? {
        role: 'slider',
        tabIndex: 0,
        'aria-label': 'Your fish’s length',
        'aria-valuemin': 0,
        'aria-valuemax': end,
        'aria-valuenow': value ?? undefined,
        'aria-valuetext': value != null ? length(value, units) : 'Not measured',
        style: { touchAction: 'pan-y' },
        onPointerDown: (event: PointerEvent) => {
          dragging.current = true
          ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
          at(event)
        },
        onPointerMove: (event: PointerEvent) => dragging.current && at(event),
        onPointerUp: () => (dragging.current = false),
        onPointerCancel: () => (dragging.current = false),
        onKeyDown: keys,
      }
    : {}
  return (
    <div className="flex flex-col gap-1">
      {label && <span className="text-xs font-semibold text-text-muted">{label}</span>}
      <div
        ref={boardRef}
        {...interactive}
        className={cx(
          'relative max-w-md overflow-hidden rounded-md border border-border bg-surface-raised',
          onChange ? 'h-14 cursor-ew-resize select-none outline-none focus-visible:ring-2 focus-visible:ring-accent' : 'h-7',
        )}
      >
        <span className="absolute inset-y-0 left-0 bg-danger-text/15" style={{ width: `${pct(limit.min)}%` }} />
        <span
          className="absolute inset-y-0 bg-go-text/30"
          style={{ left: `${pct(limit.min)}%`, width: `${pct(limit.max ?? end) - pct(limit.min)}%` }}
        />
        {limit.max !== null && (
          <span
            className={cx('absolute inset-y-0 right-0', overFrom !== null && !gap ? 'bg-marginal-text/20' : 'bg-danger-text/15')}
            style={{ left: `${pct(limit.max)}%` }}
          />
        )}
        {gap && <span className="absolute inset-y-0 right-0 bg-marginal-text/20" style={{ left: `${pct(overFrom)}%` }} />}
        {/* Inch marks along the top edge, longer every 5. */}
        {ticks.map((inch) => (
          <span
            key={inch}
            className="absolute top-0 w-px bg-text-muted/50"
            style={{ left: `${pct(inch)}%`, height: inch % 5 === 0 ? '45%' : '22%' }}
          />
        ))}
        <span className="absolute inset-y-0 w-0.5 bg-go-text" style={{ left: `${pct(limit.min)}%` }} />
        {limit.max !== null && <span className="absolute inset-y-0 w-0.5 bg-go-text" style={{ left: `${pct(limit.max)}%` }} />}
        {onChange && fish === null && (
          <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-xs font-semibold text-text-muted">
            Drag along the board to measure
          </span>
        )}
        {fish !== null && (
          <>
            <svg
              viewBox="0 0 100 30"
              preserveAspectRatio="none"
              aria-hidden="true"
              className="absolute left-0 top-[22%] h-[46%] text-text"
              style={{ width: `${pct(fish)}%` }}
            >
              <path d={FISH} className="fill-current" opacity="0.75" />
            </svg>
            <span className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-accent" style={{ left: `${pct(fish)}%` }} />
            {onChange && (
              <span
                className="absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-text bg-accent"
                style={{ left: `${pct(fish)}%` }}
              />
            )}
          </>
        )}
        <span className="absolute bottom-0.5 left-1.5 text-[10px] font-semibold text-danger-text">Too small</span>
        <span
          className="absolute bottom-0.5 -translate-x-1/2 whitespace-nowrap text-[10px] font-semibold text-go-text"
          style={{ left: `${(pct(limit.min) + pct(limit.max ?? end)) / 2}%` }}
        >
          Keep
        </span>
        {overFrom !== null && (
          <span
            className="absolute bottom-0.5 right-1.5 whitespace-nowrap text-[10px] font-semibold text-marginal-text"
          >
            {limit.over!.count === 2 ? 'Two' : 'One'} allowed
          </span>
        )}
      </div>
      <div className="relative h-4 max-w-md text-[11px] tabular-nums text-text-muted">
        <span className="absolute -translate-x-1/2 font-semibold text-text" style={{ left: `${pct(limit.min)}%` }}>
          {length(limit.min, units)}
        </span>
        {limit.max !== null && (
          <span className="absolute -translate-x-1/2 font-semibold text-text" style={{ left: `${pct(limit.max)}%` }}>
            {length(limit.max, units)}
          </span>
        )}
        {gap && (
          <span className="absolute -translate-x-1/2 font-semibold text-marginal-text" style={{ left: `${pct(overFrom)}%` }}>
            {length(overFrom, units)}
          </span>
        )}
      </div>
    </div>
  )
}

/**
 * A state's size limit drawn on a measuring board, so "Min 14 in" or a
 * slot reads at a glance: red where a fish is too small (or too big for
 * a slot; amber when one over the slot may be kept), green where it can
 * be kept. Only drawn for rules `parseSizeRule` reads with confidence;
 * the text beside it stays the authority, with its notes and exceptions.
 */
export function SizeRuler({ rule, units }: { rule: RuleText; units: Units }) {
  const parsed = parseSizeRule(rule)
  if (parsed.kind === 'size') return <Board limit={parsed} units={units} />
  if (parsed.kind === 'choice')
    return (
      <div className="flex flex-col gap-2">
        {parsed.options.map((option) => (
          <Board key={option.label} limit={option.rule} units={units} label={option.label} />
        ))}
      </div>
    )
  return null
}
