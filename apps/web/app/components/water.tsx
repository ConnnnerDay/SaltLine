import { useId } from 'react'
import { cx } from './ui/cx'

/**
 * The site's water: layered swells that roll past, drawn from a formula
 * (one wave per pattern tile) so they loop without a seam at any width.
 * Palette tokens only, so every theme gets its own sea; still under
 * reduced motion. Decorative.
 */

/** One wavelength, filled below the curve, and its crest line. */
function tile(period: number, amp: number, y: number, depth: number) {
  const q = period / 4
  const crest = `M0 ${y} q ${q} ${-2 * amp} ${period / 2} 0 t ${period / 2} 0`
  return { crest, fill: `${crest} V${depth} H0 Z` }
}

type Layer = {
  period: number
  amp: number
  y: number
  /** Seconds for one wavelength to pass. */
  speed: number
  fill: string
  line?: string
  reverse?: boolean
}

export const SEA_LAYERS: Layer[] = [
  { period: 150, amp: 3, y: 8, speed: 16, fill: 'fill-water/45', reverse: true },
  { period: 110, amp: 4, y: 15, speed: 11, fill: 'fill-water/70' },
  { period: 84, amp: 4.5, y: 23, speed: 7, fill: 'fill-primary/15', line: 'stroke-primary/60' },
]

/** Swells filling the bottom of a box of any width: put it in a relatively
 * positioned parent. `height` is the band's height in px. */
export function Sea({
  height = 56,
  layers = SEA_LAYERS,
  className,
}: {
  height?: number
  layers?: Layer[]
  className?: string
}) {
  const id = useId()
  return (
    <svg aria-hidden="true" width="100%" height={height} className={cx('block overflow-hidden', className)}>
      <defs>
        {layers.map((layer, index) => {
          const { crest, fill } = tile(layer.period, layer.amp, layer.y, height)
          return (
            <pattern key={index} id={`${id}-${index}`} width={layer.period} height={height} patternUnits="userSpaceOnUse">
              <path d={fill} className={layer.fill} />
              {layer.line && <path d={crest} fill="none" strokeWidth="1.5" className={layer.line} />}
            </pattern>
          )
        })}
      </defs>
      {layers.map((layer, index) => (
        <rect
          key={index}
          x={-layer.period}
          width="300%"
          height={height}
          fill={`url(#${id}-${index})`}
          className="sea-drift"
          style={
            {
              '--sea-shift': `${layer.reverse ? -layer.period : layer.period}px`,
              '--sea-speed': `${layer.speed}s`,
            } as React.CSSProperties
          }
        />
      ))}
    </svg>
  )
}

/** A red-and-white float, upright, drawn about (0,0) at its waterline:
 * place it with a `transform` on a parent group. */
export function Bobber({ scale = 1 }: { scale?: number }) {
  return (
    <g transform={`scale(${scale})`}>
      <line x1="0" y1="-19" x2="0" y2="-11" className="stroke-text-muted" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="0" cy="-2" r="9" className="fill-[#f4f1ea]" />
      <path d="M-9 -2a9 9 0 0 1 18 0z" className="fill-accent" />
      <circle cx="0" cy="-2" r="9" fill="none" className="stroke-bg/40" strokeWidth="1" />
      <line x1="0" y1="7" x2="0" y2="11" className="stroke-text-muted" strokeWidth="1.5" strokeLinecap="round" />
    </g>
  )
}

/** Rings spreading on the surface around something floating at (cx, cy). */
export function Ripples({ cx: x, cy: y, rx = 16 }: { cx: number; cy: number; rx?: number }) {
  return (
    <>
      <ellipse cx={x} cy={y} rx={rx} ry={rx / 5} fill="none" strokeWidth="1.25" className="ripple-ring stroke-primary/70" />
      <ellipse
        cx={x}
        cy={y}
        rx={rx}
        ry={rx / 5}
        fill="none"
        strokeWidth="1.25"
        className="ripple-ring stroke-primary/70"
        style={{ animationDelay: '1.3s' }}
      />
    </>
  )
}
