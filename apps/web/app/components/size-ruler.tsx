import { length, type Units } from '@/lib/units'
import { parseSizeRule, type SizeLimit } from '@/lib/size-rule'
import { cx } from './ui/cx'

type RuleText = Parameters<typeof parseSizeRule>[0]

/** One measuring board: too small, keep, and (for a slot) too big. */
function Board({ limit, units, label }: { limit: SizeLimit; units: Units; label?: string }) {
  // "One over 26 in" above a 14-20 in slot: 20-26 is too big, and only
  // past 26 may one be kept. When the allowance starts at the slot's top,
  // everything past the slot is amber.
  const overFrom = limit.over && limit.max !== null ? Math.max(limit.over.size, limit.max) : null
  const top = overFrom ?? limit.max ?? limit.min
  const end = Math.max(10, Math.ceil((top * 1.3) / 5) * 5)
  const pct = (inches: number) => (Math.min(inches, end) / end) * 100
  const ticks = Array.from({ length: end + 1 }, (_, i) => i)
  const gap = overFrom !== null && limit.max !== null && overFrom > limit.max
  return (
    <div className="flex flex-col gap-1">
      {label && <span className="text-xs font-semibold text-text-muted">{label}</span>}
      <div className="relative h-7 max-w-md overflow-hidden rounded-md border border-border bg-surface-raised">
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
