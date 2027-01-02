import { Fish } from 'lucide-react'

/**
 * A fish clearing the water, once, when a catch is logged: the log's
 * "got it". Decorative (the new entry in the list is the confirmation),
 * and gone under reduced motion.
 */
export function CatchSplash() {
  const drops: [number, number, number, number][] = [
    [-16, -16, 0, 2],
    [-7, -22, 60, 1.6],
    [8, -20, 30, 1.8],
    [17, -13, 90, 1.5],
  ]
  return (
    <div aria-hidden="true" className="pointer-events-none relative z-10 h-0 motion-reduce:hidden">
      <svg viewBox="0 0 120 56" className="splash-fade absolute -top-3 left-1/2 h-14 -translate-x-1/2 opacity-0" fill="none">
        <g className="fish-leap">
          <Fish x={46} y={14} width={28} height={28} className="text-primary" />
        </g>
        {/* Where it left the water, and where it went back in. */}
        {[34, 86].map((x, side) => (
          <g key={x}>
            {drops.map(([dx, dy, delay, r], index) => (
              <circle
                key={index}
                cx={x}
                cy={46}
                r={r}
                className="splash-drop fill-primary/70"
                style={{ '--dx': `${dx}px`, '--dy': `${dy}px`, animationDelay: `${side * 620 + delay}ms` } as React.CSSProperties}
              />
            ))}
          </g>
        ))}
        <path d="M8 48c8-4 14-4 22 0s14 4 22 0 14-4 22 0 14 4 22 0 10-3 16-1" className="stroke-primary/50" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </div>
  )
}
