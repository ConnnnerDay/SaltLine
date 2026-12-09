import { LocationBar } from './location-bar'
import { Card, Container } from './ui'
import { cx } from './ui/cx'

/**
 * The loading skeleton both forecast surfaces share
 * (app/forecast/[locationId]/loading.tsx and
 * app/share/[locationId]/loading.tsx) -- see
 * app/components/forecast-page-body.tsx's docstring for why there are
 * two pages at all. `backHref`/`backLabel` are the one real difference,
 * same as that component.
 */
export function ForecastLoadingBody({
  backHref,
  backLabel,
}: {
  backHref?: string
  backLabel?: string
}) {
  return (
    <main role="status" aria-live="polite">
      <span className="sr-only">Loading forecast…</span>

      <LocationBar backHref={backHref} backLabel={backLabel} label={null} tabs />

      <Container>
        {/* Mirrors ForecastCard's layout (headline + stat strip, activity
            chart, when-to-fish tiles, species cards) so nothing jumps
            when the real forecast replaces it. */}
        <div aria-hidden="true" className="flex flex-col gap-4 py-5 pb-16 sm:gap-5">
          <Card className="overflow-hidden p-0!">
            {/* A bobber riding the swell, and what's being fetched:
                a fresh spot can take a few seconds. */}
            <div className="flex min-h-[7.75rem] items-center gap-4 px-5 py-5 sm:min-h-[8.5rem] sm:px-6">
              <svg viewBox="0 0 64 48" className="h-14 w-20 shrink-0" aria-hidden="true">
                <path d="M0 6 Q 20 2 34 14" fill="none" className="stroke-text-muted" strokeWidth="1" strokeDasharray="2 2" />
                <g className="bobber-bob">
                  <line x1="34" y1="14" x2="34" y2="22" className="stroke-text-muted" strokeWidth="1" />
                  <ellipse cx="34" cy="28" rx="5.5" ry="6.5" className="fill-accent" />
                  <path d="M28.5 28 h11 a5.5 6.5 0 0 1 -11 0z" className="fill-[#f4f1ea]" />
                  <ellipse cx="34" cy="28" rx="5.5" ry="6.5" fill="none" className="stroke-text" strokeWidth="0.8" />
                </g>
                <ellipse cx="34" cy="34" rx="10" ry="1.6" fill="none" className="bobber-ring stroke-water" strokeWidth="1" />
                <path d="M0 34 Q 8 31 16 34 T 32 34 T 48 34 T 64 34" fill="none" className="stroke-water" strokeWidth="1.5" />
              </svg>
              <div className="flex flex-col gap-1">
                <span className="font-serif text-2xl text-text sm:text-3xl">Checking the water…</span>
                <span className="text-sm text-text-muted">
                  Tide station, buoys and the marine forecast. A new spot can take a few seconds.
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-px border-t border-border bg-border sm:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex flex-col gap-2 bg-surface px-5 py-4 sm:px-6">
                  <Bone className="h-3 w-16" />
                  <Bone className="h-7 w-24" />
                  <Bone className="h-3 w-14" />
                </div>
              ))}
            </div>
          </Card>

          <Card className="flex flex-col gap-4">
            <Bone className="h-3 w-40" />
            <div className="flex h-36 items-end gap-1.5 sm:h-44">
              {Array.from({ length: 24 }, (_, i) => (
                <Bone
                  key={i}
                  className="flex-1 rounded-b-none"
                  style={{ height: `${25 + ((i * 37) % 60)}%` }}
                />
              ))}
            </div>
          </Card>

          <Card className="flex flex-col gap-4">
            <Bone className="h-3 w-24" />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Bone className="h-24" />
              <Bone className="h-24" />
            </div>
          </Card>

          <Card className="flex flex-col gap-4">
            <Bone className="h-3 w-28" />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <Bone key={i} className="h-72" />
              ))}
            </div>
          </Card>
        </div>
      </Container>
    </main>
  )
}

/** One skeleton block: a softly pulsing surface-toned shape. */
function Bone({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={cx('animate-pulse rounded-md bg-border/70', className)} style={style} />
}
