'use client'

import { useId, useState } from 'react'
import { cx } from './ui/cx'
import type { SeasonStatus } from '@/lib/regulations'
import { MeasureArt } from './how-art'
import { Board } from './size-ruler'
import type { Preferences } from '@/app/api/preferences/route'
import { accessesFor, type Access } from '@/lib/regulation-fit'
import { MEASURE_HOW, parseSizeRule, type SizeLimit } from '@/lib/size-rule'
import { length as showLength, localizeText, unitLabel, type Units } from '@/lib/units'
import { useUnitInput } from '@/lib/use-unit-input'

export type KeepOption = {
  key: string
  /** What the picker shows: a fish name (forecast) or a state (fish page). */
  label: string
  state: string
  min_size: string | null
  bag_limit: string | null
  season: string | null
  notes: string | null
  source_url: string | null
  /** apps/api's read of `season` for this month. */
  season_status?: SeasonStatus | null
  season_note?: string | null
  /** How the size is measured, from the agency's own definition. */
  measure?: string | null
  measure_how?: string | null
  verified?: boolean
}

const TONE = {
  keep: 'border-go-border bg-go-bg text-go-text',
  short: 'border-nogo-border bg-nogo-bg text-nogo-text',
  long: 'border-nogo-border bg-nogo-bg text-nogo-text',
  release: 'border-nogo-border bg-nogo-bg text-nogo-text',
  check: 'border-marginal-border bg-marginal-bg text-marginal-text',
} as const

/**
 * "Can I keep it?": pick the fish (or state), type the length you
 * measured, and get keep / too short / over the slot / can't keep, read
 * from the state's size rule in the regulations snapshot, with how to
 * measure for that rule. Anything the rule text doesn't make clear says to
 * check the official rules rather than guess.
 */
export function KeepCheck({
  options,
  initialKey,
  units,
  asOf,
  profile,
}: {
  options: KeepOption[]
  initialKey?: string
  units: Units
  asOf?: string
  /** The angler's profile: picks shore or boat sizes when a state sets both. */
  profile?: Preferences | null
}) {
  const [key, setKey] = useState(initialKey ?? options[0]?.key)
  const [inches, setInches] = useState<number | null>(null)
  const accesses = accessesFor(profile)
  const [access, setAccess] = useState<Access>(accesses[0] ?? 'shore')
  const input = useUnitInput(inches, 'length', units, setInches)
  const ids = useId()
  const option = options.find((entry) => entry.key === key) ?? options[0]
  if (!option) return null
  const parsed = parseSizeRule(option)
  // Shore and boat sizes: the angler's own, with a switch when they fish both.
  const choice = parsed.kind === 'choice' ? parsed : null
  const rule: Exclude<typeof parsed, { kind: 'choice' }> =
    parsed.kind === 'choice' ? (parsed.options.find((entry) => entry.access === access) ?? parsed.options[0]).rule : parsed
  const how = option.measure_how ?? (rule.kind === 'size' ? MEASURE_HOW[rule.measure] : null)
  const say = (text: string) => localizeText(text, units)
  const size = (value: number) => showLength(value, units)
  // "18–27 in" / "46–69 cm": one unit for the pair.
  const span = (low: number, high: number) => {
    const [a, unit] = size(low).split(' ')
    return `${a}–${size(high).split(' ')[0]} ${unit}`
  }

  let verdict: { tone: keyof typeof TONE; title: string; detail?: string } | null = null
  if (rule.kind === 'prohibited') {
    verdict = { tone: 'release', title: `Release it: can’t be kept in ${option.state}`, detail: say(option.notes || option.bag_limit || '') || undefined }
  } else if (rule.kind === 'unknown') {
    verdict = { tone: 'check', title: `Check ${option.state}’s rules`, detail: option.min_size ? say(option.min_size) : undefined }
  } else if (rule.kind === 'none') {
    verdict = {
      tone: 'keep',
      title: `No minimum size in ${option.state}`,
      detail: option.bag_limit ? `Bag limit: ${say(option.bag_limit)}` : undefined,
    }
  } else if (inches !== null && inches > 0) {
    const limit: SizeLimit = rule
    const slot = limit.max !== null ? `${span(limit.min, limit.max)}${limit.maxExclusive ? ' (under the top size)' : ''}` : null
    const close = Math.abs(inches - limit.min) < 0.5 || (limit.max !== null && Math.abs(inches - limit.max) < 0.5)
    const over = limit.max !== null && (limit.maxExclusive ? inches >= limit.max : inches > limit.max)
    if (inches < limit.min) {
      verdict = { tone: 'short', title: 'Too short, release it', detail: `${option.state} needs ${size(limit.min)}${slot ? ` (slot ${slot})` : ''}. Yours is ${size(inches)}.` }
    } else if (over && limit.over && inches > limit.over.size) {
      verdict = {
        tone: 'check',
        title: limit.over.count === 1 ? 'Only as your one fish over the slot' : `Only as one of your ${limit.over.count} fish over ${size(limit.over.size)}`,
        detail: `${option.state} allows ${limit.over.count === 1 ? 'one fish' : `${limit.over.count} fish`} over ${size(limit.over.size)} within the bag (${say(option.min_size ?? '')}). Otherwise release it.`,
      }
    } else if (over) {
      verdict = { tone: 'long', title: 'Over the slot, release it', detail: `${option.state}’s slot is ${slot}. Yours is ${size(inches)}.` }
    } else {
      verdict = {
        tone: 'keep',
        title: slot ? 'In the slot' : 'Legal size',
        detail: `${size(inches)} ${slot ? `is inside ${option.state}’s ${slot} slot` : `meets ${option.state}’s ${size(limit.min)} minimum`}${limit.period ? ` (${limit.period})` : ''}.${option.bag_limit ? ` Bag limit: ${say(option.bag_limit)}.` : ''}`,
      }
    }
    if (close) verdict.detail = `${verdict.detail} That’s within half ${units === 'metric' ? 'a centimetre or so' : 'an inch'} of the limit, so measure again.`
  }
  // A legal-size fish still can't be kept out of season: the season
  // status (this month) outranks the size rule.
  const status = option.season_status
  if (status === 'no_fishing') {
    verdict = {
      tone: 'release',
      title: `Closed to fishing for it in ${option.state} now`,
      detail: 'Don’t target it; if you hook one by accident, release it right away.',
    }
  } else if (rule.kind !== 'prohibited' && (status === 'prohibited' || status === 'release_only')) {
    verdict = {
      tone: 'release',
      title: status === 'prohibited' ? `Release it: can’t be kept in ${option.state}` : `Release it: catch-and-release only in ${option.state}`,
      detail: option.season ? say(option.season) : undefined,
    }
  } else if (status === 'closed' && (verdict === null || verdict.tone === 'keep')) {
    const federal = /federal/i.test(option.season_note ?? '')
    verdict = {
      tone: federal ? 'check' : 'release',
      title: federal ? 'Federal-waters season is closed now' : 'Season is closed now: release it',
      detail: federal
        ? 'State waters can differ, so check the official rules before keeping it.'
        : option.season_note?.replace(/^.*opens in/i, `${option.state}’s season opens in`).concat('.'),
    }
  } else if (status === 'check' && verdict?.tone === 'keep') {
    verdict.detail = `${verdict.detail ?? ''} ${option.season_note ?? ''}`.trim()
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-surface-raised p-3 sm:p-4">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-sm font-bold text-text">Can I keep it?</h3>
        <p className="text-xs text-text-muted">Type your fish’s length or drag it out on the board.</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {options.length > 1 && (
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-text-muted" htmlFor={`${ids}-pick`}>
            {options[0].label === options[0].state ? 'State' : 'Fish'}
            <select
              id={`${ids}-pick`}
              value={option.key}
              onChange={(event) => setKey(event.target.value)}
              className="min-h-10 max-w-full rounded-md border border-border bg-surface px-2.5 text-sm text-text"
            >
              {options.map((entry) => (
                <option key={entry.key} value={entry.key}>
                  {entry.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {rule.kind === 'size' && (
          <label className="flex flex-col gap-1 text-xs font-semibold text-text-muted" htmlFor={`${ids}-len`}>
            Length ({unitLabel('length', units)})
            <input
              id={`${ids}-len`}
              type="number"
              inputMode="decimal"
              min="0"
              step="0.25"
              placeholder={String(units === 'metric' ? Math.round(rule.min * 2.54) : rule.min)}
              {...input}
              className="min-h-10 w-28 rounded-md border border-border bg-surface px-2.5 text-sm tabular-nums text-text"
            />
          </label>
        )}
      </div>

      {choice && (
        <div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="Where you fish from">
          <span className="font-semibold text-text-muted">{option.state} sets different sizes:</span>
          {choice.options.map((entry) => (
            <button
              key={entry.access}
              type="button"
              aria-pressed={access === entry.access}
              onClick={() => setAccess(entry.access)}
              className={cx(
                'min-h-8 rounded-md border px-2.5 font-semibold',
                access === entry.access ? 'border-primary bg-primary-tint text-text' : 'border-border text-text-muted',
              )}
            >
              {entry.label} ({size(entry.rule.min)})
            </button>
          ))}
        </div>
      )}
      {rule.kind === 'size' && rule.min > 0 && <Board limit={rule} units={units} value={inches} onChange={setInches} />}
      {rule.kind === 'size' && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
          <div className="w-full max-w-56 shrink-0 empty:hidden">
            <MeasureArt measure={rule.measure} />
          </div>
          <p className="text-xs leading-relaxed text-text-muted">
            <span className="font-semibold text-text">
              {option.state}: {rule.max !== null ? `${span(rule.min, rule.max)} slot${rule.maxExclusive ? ' (under the top size)' : ''}` : rule.min > 0 ? `${size(rule.min)} minimum` : 'no minimum'}
              {rule.period ? ` (${rule.period})` : ''}.
            </span>{' '}
            {how}
          </p>
        </div>
      )}

      {verdict && (
        <div role="status" className={cx('flex flex-col gap-0.5 rounded-md border px-3 py-2', TONE[verdict.tone])}>
          <span className="text-sm font-bold">{verdict.title}</span>
          {verdict.detail && <span className="text-xs">{verdict.detail}</span>}
        </div>
      )}

      {rule.kind === 'size' && rule.varies && (
        <p className="text-xs text-marginal-text">Limits differ by area or may have changed in {option.state}. Confirm with the official rules.</p>
      )}
      {option.season && !/year.round|^open$/i.test(option.season) && (
        <p className="text-xs text-text-muted">
          <span className="font-semibold text-text">Season: </span>
          {say(option.season)}
        </p>
      )}
      <p className="text-[0.6875rem] text-text-muted">
        {option.verified ? 'Checked against the official rules. ' : asOf ? `From the ${asOf} regulations snapshot. ` : ''}A guide, not legal advice.
        {option.source_url && (
          <>
            {' '}
            <a href={option.source_url} target="_blank" rel="noopener noreferrer" className="font-semibold">
              Official {option.state} rules
            </a>
          </>
        )}
      </p>
    </div>
  )
}
