'use client'

import { visibility, type Units } from '@/lib/units'
import { cx } from './ui/cx'

/**
 * The comfort limits past wind and surf: the rain chance that rules a day
 * out, and the coldest daytime high someone will fish in. A day over
 * either is flagged and rated a step lower, like wind and surf (apps/api
 * personalize.comfort_breaches, from each day's NWS forecast). Stored in
 * % and °F; the cold choices are shown in the reader's units.
 */
const RAIN: { value: number | null; label: string }[] = [
  { value: null, label: 'Rain doesn’t stop me' },
  { value: 70, label: 'Over 70%' },
  { value: 50, label: 'Over 50%' },
  { value: 30, label: 'Over 30%' },
]

const COLD_F = [60, 50, 40] as const

/** Fog: visibility (nm) under which an hour is left out of their best
 * window and named. Hour by hour, never the whole day. */
const FOG_NM = [3, 1, 0.5] as const

const toC = (f: number) => Math.round(((f - 32) * 5) / 9)

const CHIP =
  'min-h-10 rounded-md border px-3 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring'
const ON = 'border-primary bg-primary-tint text-primary'
const OFF = 'border-border bg-transparent text-text-muted hover:border-primary hover:text-text'

function Choices<T extends number | null>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold text-text">{label}</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            onClick={() => onChange(option.value)}
            className={cx(CHIP, value === option.value ? ON : OFF)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function WeatherLimits({
  rainPct,
  minHighF,
  units,
  onRainChange,
  onMinHighChange,
  fogNm = null,
  onFogChange,
}: {
  rainPct: number | null
  minHighF: number | null
  units: Units
  onRainChange: (value: number | null) => void
  onMinHighChange: (value: number | null) => void
  fogNm?: number | null
  onFogChange?: (value: number | null) => void
}) {
  const fogBase = [
    { value: null as number | null, label: 'Fog doesn’t stop me' },
    ...FOG_NM.map((nm) => ({ value: nm as number | null, label: `Under ${visibility(nm, units)}` })),
  ]
  const fogOptions = fogNm !== null && !FOG_NM.includes(fogNm as (typeof FOG_NM)[number])
    ? [...fogBase, { value: fogNm, label: `Under ${visibility(fogNm, units)}` }]
    : fogBase
  const cold = [
    { value: null as number | null, label: 'Cold doesn’t stop me' },
    ...COLD_F.map((f) => ({ value: f as number | null, label: `High under ${units === 'metric' ? `${toC(f)}°C` : `${f}°F`}` })),
  ]
  // A value saved some other way (not one of the chips) still shows as chosen.
  const coldOptions = minHighF !== null && !COLD_F.includes(minHighF as (typeof COLD_F)[number])
    ? [...cold, { value: minHighF, label: `High under ${units === 'metric' ? `${toC(minHighF)}°C` : `${Math.round(minHighF)}°F`}` }]
    : cold
  const rainOptions = rainPct !== null && !RAIN.some((option) => option.value === rainPct)
    ? [...RAIN, { value: rainPct, label: `Over ${rainPct}%` }]
    : RAIN
  return (
    <div className="flex flex-col gap-4">
      <Choices label="Skip days when the chance of rain is" options={rainOptions} value={rainPct} onChange={onRainChange} />
      <Choices label="Skip days that stay cold" options={coldOptions} value={minHighF} onChange={onMinHighChange} />
      {onFogChange && (
        <div className="flex flex-col gap-1.5">
          <Choices label="Steer around fog, when visibility is" options={fogOptions} value={fogNm} onChange={onFogChange} />
          <p className="text-xs text-text-muted">
            Hour by hour, not the whole day: your best window skips the foggy hours and each day says when fog is possible. Fog can roll in and lift faster than any forecast.
          </p>
        </div>
      )}
      <p className="text-xs text-text-muted">
        Both come from the National Weather Service forecast for each day. Thunderstorms always count against a day, whatever you pick here.
      </p>
    </div>
  )
}
