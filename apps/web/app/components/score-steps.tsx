'use client'

import { useState, type ReactNode } from 'react'
import { localizeText, type Units } from '@/lib/units'
import { cx } from './ui/cx'

/**
 * "Why this score" as steps: each factor's push drawn on a 0–100 bar,
 * from where the score stood before it to where it stood after, starting
 * at the 50 every day starts at and ending at the score itself (which is
 * held between 0 and 100, so the last step can stop short of the sum).
 * Tap a line to leave it out and see what the score would be without it
 * ("what's holding today back"); tap again to put it back.
 */
export function ScoreSteps({
  factors,
  final,
  units,
}: {
  factors: { description: string; impact: number }[]
  final: number | null
  units: Units
}) {
  const [left, setLeft] = useState<Set<string>>(() => new Set())
  const clamp = (value: number) => Math.min(100, Math.max(0, value))
  // Where the score stood before and after each line, skipping left-out ones.
  const totals = factors.reduce<number[]>(
    (sums, factor) => [...sums, sums[sums.length - 1] + (left.has(factor.description) ? 0 : factor.impact)],
    [50],
  )
  const steps = factors.map((factor, index) => ({
    ...factor,
    out: left.has(factor.description),
    before: clamp(totals[index]),
    after: clamp(totals[index + 1]),
  }))
  const whatIf = left.size > 0 ? Math.round(clamp(totals[totals.length - 1])) : null
  const toggle = (description: string) =>
    setLeft((current) => {
      const next = new Set(current)
      if (next.has(description)) next.delete(description)
      else next.add(description)
      return next
    })
  const track = (children: ReactNode) => (
    <span aria-hidden="true" className="relative h-2 w-24 shrink-0 self-center rounded-full bg-border sm:w-36">
      <span className="absolute inset-y-0 left-1/2 w-px bg-text-muted/40" />
      {children}
    </span>
  )
  return (
    <ul className="mt-2 flex flex-col gap-1.5 text-sm">
      <li className="flex items-baseline gap-2.5 px-1">
        <span className="w-9 shrink-0 text-right font-bold tabular-nums text-text-muted">50</span>
        {track(<span className="absolute top-1/2 h-3 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-text-muted" style={{ left: '50%' }} />)}
        <span className="text-text-muted">Where every day starts</span>
      </li>
      {steps.map((step) => {
        const up = step.impact > 0
        const lo = Math.min(step.before, step.after)
        const width = Math.abs(step.after - step.before)
        return (
          <li key={step.description}>
            <button
              type="button"
              aria-pressed={!step.out}
              title={step.out ? 'Put this back' : 'See the score without this'}
              onClick={() => toggle(step.description)}
              className={cx(
                'flex w-full items-baseline gap-2.5 rounded-md px-1 py-0.5 text-left hover:bg-surface-raised',
                step.out && 'opacity-45',
              )}
            >
            <span
              className={cx(
                'w-9 shrink-0 text-right font-bold tabular-nums',
                up ? 'text-go-text' : step.impact < 0 ? 'text-danger-text' : 'text-text-muted',
              )}
            >
              {up ? '+' : step.impact < 0 ? '−' : ''}
              {Math.abs(Math.round(step.impact))}
            </span>
            {step.out ? track(null) : track(
              <>
                <span
                  className={cx('absolute inset-y-0 rounded-full', up ? 'bg-go-text' : 'bg-danger-text')}
                  style={{ left: `${lo}%`, width: `${Math.max(width, 1)}%` }}
                />
                <span
                  className="absolute top-1/2 h-3 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-text"
                  style={{ left: `${step.after}%` }}
                />
              </>,
            )}
            <span className={cx('text-text', step.out && 'line-through')}>{localizeText(step.description, units)}</span>
            </button>
          </li>
        )
      })}
      {final !== null && (
        <li className="flex items-baseline gap-2.5 border-t border-border px-1 pt-1.5">
          <span className="w-9 shrink-0 text-right font-bold tabular-nums text-text">{final}</span>
          {track(
            <span className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${clamp(final)}%` }} />,
          )}
          <span className="font-semibold text-text">Today&apos;s score</span>
        </li>
      )}
      {whatIf !== null && (
        <li className="flex items-baseline gap-2.5 rounded-md bg-primary-tint px-1 py-1">
          <span className="w-9 shrink-0 text-right font-bold tabular-nums text-primary">{whatIf}</span>
          {track(<span className="absolute inset-y-0 left-0 rounded-full bg-primary/60" style={{ width: `${whatIf}%` }} />)}
          <span className="text-text">
            Without {left.size === 1 ? 'that line' : `those ${left.size} lines`}{' '}
            <button type="button" onClick={() => setLeft(new Set())} className="ml-1 text-xs font-semibold text-primary underline">
              Put back
            </button>
          </span>
        </li>
      )}
    </ul>
  )
}

