import { MONTH_NAMES, seasonOf, type AreaSeason } from '@/lib/fish'
import { cx } from './ui/cx'

type Seasons = { peak_months: number[]; good_months: number[]; season_by_region?: Record<string, AreaSeason> }

/** A fish's year at a glance: one small bar per month, tall and bright
 * at its peak, shorter in its good months, a stub when it's off; this
 * month is underlined. The full calendar is on the fish's own page. */
export function SeasonStrip({
  fish,
  month,
  region,
  zone,
}: {
  fish: Seasons
  month: number
  region?: string | null
  zone?: string | null
}) {
  const levels = MONTH_NAMES.map((_, index) => seasonOf(fish, index + 1, region, zone))
  return (
    <span className="flex items-end gap-[2px]" aria-hidden="true" title="Season, Jan to Dec">
      {levels.map((level, index) => (
        <span key={index} className="flex w-2.5 flex-col items-center gap-[2px]">
          <span
            className={cx(
              'w-full rounded-[1px]',
              level === 'peak' && 'h-3 bg-tier-prime',
              level === 'good' && 'h-2 bg-tier-high',
              level === 'off' && 'h-1 bg-tier-low',
            )}
          />
          <span className={cx('h-[2px] w-full rounded-full', index + 1 === month ? 'bg-text' : 'bg-transparent')} />
        </span>
      ))}
    </span>
  )
}
