import { Fish } from 'lucide-react'
import { cx } from './ui/cx'
import { Bobber, Ripples, Sea } from './water'

/**
 * The picture for empty states (no catches logged, no saved spots,
 * nothing in My fish): a float waiting on the swell, a fish cruising
 * underneath. Palette tokens only, so it follows the theme; still under
 * reduced motion. Decorative: the message beside it says what to do.
 */
export function EmptyScene({ className = 'h-24 w-48' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cx(
        'relative overflow-hidden rounded-md [mask-image:linear-gradient(to_right,transparent,black_18%,black_82%,transparent)]',
        className,
      )}
    >
      <Sea height={58} className="absolute inset-x-0 bottom-0" />
      <svg viewBox="0 0 192 96" className="absolute inset-0 h-full w-full" fill="none">
        <Ripples cx={96} cy={46} rx={22} />
        <g className="float-bob">
          <g transform="translate(96 44)">
            <Bobber />
          </g>
        </g>
        <g className="fish-cruise">
          <Fish x={0} y={64} width={20} height={20} className="text-primary/80" />
        </g>
      </svg>
    </div>
  )
}
