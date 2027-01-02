import { SectionIcon } from '@/app/components/section-icon'
import { BaitText } from '@/app/components/bait-term'
import { SeasonBadge, StaleLimitsWarning } from '@/app/components/season-badge'
import { formatAsOf } from '@/lib/regulations'
import Link from 'next/link'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { Card, Container } from '@/app/components/ui'
import { cx } from '@/app/components/ui/cx'
import { SpeciesPhotoFigure } from '@/app/components/species-photo'
import { auth } from '@/lib/auth'
import { InternalApiError, internalApiFetch } from '@/lib/internal-api-client'
import type { Preferences } from '@/app/api/preferences/route'
import { ACCESS_LABEL, MONTH_NAMES, TABLE_FARE, REGION_LABEL, TARGET_LABEL, ZONE_LABEL, absentIn, monthSpan, monthsFor, seasonKey, seasonOf, spawningIn, type FishDetail } from '@/lib/fish'
import { localizeText, temp, type Units } from '@/lib/units'
import { monthIn } from '@/lib/zoned-time'
import { FavoriteButton } from '../favorite-button'
import { RigDiagram } from '@/app/components/rig-diagram'
import { RIGS, rigsForFish, sinkerText } from '@/lib/rigs'
import { orderForAngler, rigFit } from '@/lib/rig-fit'
import { KNOTS, RIG_KNOTS } from '@/lib/knots'
import { requestUnits, setRequestUnits } from '@/lib/request-units'
import { RegulationExtras } from '@/app/components/regulation-extras'
import { Fragment } from 'react'
import { BestSpots } from './best-spots'
import { Fold } from './fold'
import { Identify } from './identify'
import { HookIt } from '@/app/components/hook-it'
import { hooksFor } from '@/lib/hook-bait'
import { RUNS } from '@/lib/runs'
import { sizeText } from '@/lib/size-rule'
import { KeepCheck } from '@/app/components/keep-check'
import { Suspense, cache } from 'react'
import type { Metadata } from 'next'
import type { SavedLocation } from '@/app/api/saved-locations/route'
import type { UserPermit } from '@/app/api/permits/route'
import { WaterGauge, type TempRange } from '@/app/components/water-gauge'
import { WaterExplorer } from '@/app/components/water-explorer'
import type { LegalNow } from '@/app/fish/fish-guide'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ speciesId: string }> }

// Request-scoped, so the page title and the page body share one fetch.
const getFish = cache((speciesId: string) =>
  internalApiFetch<FishDetail>(`/v1/species/${encodeURIComponent(speciesId)}`),
)

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { speciesId } = await params
  const fish = await getFish(speciesId).catch(() => null)
  return { title: fish ? fish.name : 'Fish guide' }
}

const ACCESS_NOTE: Record<FishDetail['access'], string> = {
  shore: 'Caught from the beach, pier, jetty or bridge.',
  boat: 'Mostly a boat fish: shows up in "What’s biting" if your profile says you fish from a boat.',
  tidal: 'A freshwater fish of coastal rivers and brackish creeks: listed here, never suggested as a pick at a saltwater spot.',
  incidental: 'Bait fish or not a hook-and-line target: listed here, never suggested as a pick.',
  protected:
    'Protected: if you hook one, release it right away. The rules below say where it can’t be kept. Never suggested as a pick.',
}

function Fact({ label, value }: { label: string; value: string }) {
  if (!value) return null
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-semibold text-text-muted">{label}</dt>
      <dd className="text-sm leading-relaxed text-text">{value}</dd>
    </div>
  )
}

/** Size, bag and season rows, one per state, the home state marked. */
function LimitsTable({
  rows,
  homeState,
  say,
  profile = null,
}: {
  rows: FishDetail['regulations']
  homeState: string | null
  say: (text: string) => string
  profile?: Preferences | null
}) {
  if (rows.length === 0) return null
  const sizeOf = (rule: FishDetail['regulations'][number]) =>
    rule.min_size ? say(sizeText(rule) ?? rule.min_size) : '—'
  return (
    <>
    {/* Phones: one card per state, so the rule notes wrap to the screen
        instead of making the reader scroll a wide table sideways. */}
    <ul className="flex flex-col sm:hidden">
      {rows.map((rule) => (
        <li
          key={rule.state}
          className={cx('flex flex-col gap-2 border-t border-border px-2 py-3', rule.state === homeState && 'bg-primary-tint')}
        >
          <div className="flex items-baseline justify-between gap-3">
            <p className="font-bold text-text">
              {rule.state}
              {rule.state === homeState && <span className="ml-1.5 text-xs font-semibold text-primary">your state</span>}
            </p>
            {rule.source_url && (
              <a href={rule.source_url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold">
                Official rules
              </a>
            )}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-xs font-semibold text-text-muted">Size</dt>
            <dd className="text-text">{sizeOf(rule)}</dd>
            <dt className="text-xs font-semibold text-text-muted">Bag</dt>
            <dd className="text-text">{rule.bag_limit ? say(rule.bag_limit) : '—'}</dd>
            <dt className="text-xs font-semibold text-text-muted">Season</dt>
            <dd className="text-text-muted">
              {rule.season ? say(rule.season) : 'Open'}
              {rule.season_status && (rule.season_status !== 'open' || rule.boat_season_status === 'closed') && (
                <span className="mt-1 block">
                  <SeasonBadge status={rule.season_status} note={rule.season_note} boatStatus={rule.boat_season_status} />
                </span>
              )}
            </dd>
          </dl>
          <RegulationExtras regulation={rule} units={requestUnits()} profile={profile} />
        </li>
      ))}
    </ul>
    <div className="relative hidden max-w-full overflow-x-auto sm:block">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="text-xs text-text-muted">
          <tr>
            <th scope="col" className="py-1.5 pr-3 font-semibold">State</th>
            <th scope="col" className="py-1.5 pr-3 font-semibold">Size</th>
            <th scope="col" className="py-1.5 pr-3 font-semibold">Bag</th>
            <th scope="col" className="py-1.5 pr-3 font-semibold">Season</th>
            <th scope="col" className="py-1.5 font-semibold"><span className="sr-only">Source</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((rule) => (
            <Fragment key={rule.state}>
            <tr className={cx('border-t border-border', rule.state === homeState && 'bg-primary-tint')}>
              <th scope="row" className="py-2 pr-3 font-bold text-text">
                {rule.state}
                {rule.state === homeState && <span className="ml-1.5 text-xs font-semibold text-primary">your state</span>}
              </th>
              <td className="py-2 pr-3 text-text">{sizeOf(rule)}</td>
              <td className="py-2 pr-3 text-text">{rule.bag_limit ? say(rule.bag_limit) : '—'}</td>
              <td className="py-2 pr-3 text-text-muted">
                {rule.season ? say(rule.season) : 'Open'}
                {rule.season_status && (rule.season_status !== 'open' || rule.boat_season_status === 'closed') && (
                  <span className="mt-1 block">
                    <SeasonBadge status={rule.season_status} note={rule.season_note} boatStatus={rule.boat_season_status} />
                  </span>
                )}
              </td>
              <td className="py-2 text-right">
                {rule.source_url && (
                  <a href={rule.source_url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold">
                    Official rules
                  </a>
                )}
              </td>
            </tr>
            <tr className={cx(rule.state === homeState && 'bg-primary-tint')}>
              <td colSpan={5} className="pb-3 pr-3">
                <RegulationExtras regulation={rule} units={requestUnits()} profile={profile} />
              </td>
            </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
    </>
  )
}

/** One fish from the Fish guide: photo, seasons, how to catch it, and its
 * size and bag limits in every state the snapshot covers. */
export default async function FishDetailPage({ params }: Props) {
  const { speciesId } = await params
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect(`/login?next=${encodeURIComponent(`/fish/${speciesId}`)}`)
  const userId = session.user.id

  let fish: FishDetail
  try {
    fish = await getFish(speciesId)
  } catch (err) {
    if (err instanceof InternalApiError && err.status === 404) notFound()
    throw err
  }
  const [prefs, locations, saved, catalogue, myPermits] = await Promise.all([
    internalApiFetch<Preferences>('/v1/me/preferences', { userId }).catch(() => null),
    internalApiFetch<{ id: string; state: string; conditions_region: string; season_zone?: string; timezone?: string }[]>('/v1/locations').catch(() => []),
    internalApiFetch<SavedLocation[]>('/v1/me/locations', { userId }).catch(() => [] as SavedLocation[]),
    internalApiFetch<{ id: string; name: string }[]>('/v1/species').catch(() => []),
    internalApiFetch<UserPermit[]>('/v1/me/permits', { userId }).catch(() => null),
  ])
  const names = new Map(catalogue.map((entry) => [entry.id, entry.name]))
  const spotIds = [
    ...new Set([prefs?.default_location_id, ...saved.map((spot) => spot.location_id)].filter(Boolean)),
  ] as string[]
  const units: Units = prefs?.units ?? 'imperial'
  const tempRange: TempRange = {
    min: fish.temp_min,
    idealLow: fish.temp_ideal_low,
    idealHigh: fish.temp_ideal_high,
    max: fish.temp_max,
  }
  setRequestUnits(units)
  // The rigs this fish's setup describes (Rigs & tips' matcher), the one
  // that suits how this angler fishes first (rig-fit.ts), at most 2.
  const fit = rigFit(prefs)
  const rigIds = orderForAngler(rigsForFish(`${fish.rig} ${fish.sinker}`, fish.lures, fit.methods.includes('fly')), fit).slice(0, 2)
  const say = (text: string) => localizeText(text, units)
  const home = locations.find((spot) => spot.id === prefs?.default_location_id)
  // The home spot's state is taken as where the angler lives: resident
  // limits there, nonresident limits in every other state.
  const homeState =
    home?.state ?? saved.find((spot) => spot.location_id === prefs?.default_location_id)?.state ?? null
  // Each state's rules for this angler: resident or nonresident limits,
  // and which permits they hold (ids only: numbers never leave their own
  // permits list).
  const held = myPermits?.filter((permit) => !permit.expired).map((permit) => permit.permit_id)
  // Can one be kept at the home spot today (its local area's rules)?
  const homeLegal = prefs?.default_location_id
    ? await internalApiFetch<LegalNow>(
        `/v1/species/legal-now?spot=${encodeURIComponent(prefs.default_location_id)}${homeState ? `&home=${homeState}` : ''}`,
      )
        .then((all) => all[speciesId] ?? null)
        .catch(() => null)
    : null
  const keepNote =
    homeLegal && homeLegal.status !== 'open'
      ? `${homeLegal.status === 'release_only' ? 'Catch & release only' : homeLegal.status === 'prohibited' ? 'No harvest' : homeLegal.status === 'no_fishing' ? 'Closed to fishing for it' : homeLegal.status === 'closed' ? 'Closed season' : 'No confirmed season'} at your home spot (${homeLegal.state}) now`
      : homeLegal?.boat_status === 'closed'
        ? `Closed from a boat at your home spot (${homeLegal.state}) now; open from shore`
        : null
  const query = new URLSearchParams()
  if (homeState) query.set('home', homeState)
  // Their home spot: its state's rules for the water it's on, today.
  if (prefs?.default_location_id) query.set('spot', prefs.default_location_id)
  if (held) query.set('permits', held.join(','))
  if (query.size > 0) {
    fish = await internalApiFetch<FishDetail>(
      `/v1/species/${encodeURIComponent(speciesId)}?${query}`,
    ).catch(() => fish)
  }
  // The season calendar follows the home spot's local area, else its
  // region, when this fish's timing there differs from the catalogue's
  // (regional_seasons.json).
  const homeZone = home?.season_zone || null
  const seasonFrom = seasonKey(fish, home?.conditions_region, homeZone)
  const seasonLabel = seasonFrom && (ZONE_LABEL[seasonFrom] ?? `the ${REGION_LABEL[seasonFrom] ?? seasonFrom}`)
  const notAtHome = absentIn(fish, homeZone) && homeZone ? ZONE_LABEL[homeZone] : null
  const months = monthsFor(fish, seasonFrom)
  // The month where the angler is, not on the (UTC) server.
  const month = monthIn(home?.timezone)
  const now = seasonOf(fish, month, seasonFrom)
  const regulations = [...fish.regulations].sort(
    (a, b) => Number(b.state === homeState) - Number(a.state === homeState) || a.state.localeCompare(b.state),
  )
  // The home state's limits up front; every other state folded away.
  // With no home state (or no rule for it), every state is shown.
  const homeRules = regulations.filter((rule) => rule.state === homeState)
  const shownRules = homeRules.length > 0 ? homeRules : regulations
  const otherRules = homeRules.length > 0 ? regulations.filter((rule) => rule.state !== homeState) : []
  // Quick take: the home state's limits in a line, the first bait listed,
  // and the rig by name.
  const homeRule = homeRules[0] ?? null
  const homeLimits = homeRule
    ? `${homeRule.state}: ${[
        // The bracketed legal wording stays in the full limits below.
        homeRule.min_size
          ? say(sizeText(homeRule) ?? homeRule.min_size).replace(/\s*\([^)]*\)/g, '')
          : 'no size limit',
        homeRule.bag_limit ? say(homeRule.bag_limit) : null,
      ]
        .filter(Boolean)
        .join(' · ')}`
    : null
  const quickKeep = keepNote ?? homeLimits
  const limitsGist =
    fish.access === 'protected'
      ? 'Protected: no harvest'
      : homeLimits ??
    (regulations.length > 0
      ? `Limits for ${regulations.length} state${regulations.length === 1 ? '' : 's'}`
      : 'No state limits on file')
  const quickBait = fish.bait ? say(fish.bait).split(';')[0].trim() : ''
  const quickRig =
    rigIds.length > 0
      ? [rigIds.map((id) => RIGS[id].name).join(' or '), say(fish.hook_size)].filter(Boolean).join(' · ')
      : say(fish.rig).split(';')[0].trim()

  return (
    <main>
      <Container>
        <div className="flex flex-col gap-5 py-8 pb-16 sm:py-12">
          <Link href="/fish" className="w-fit text-sm font-semibold no-underline">
            ← Fish guide
          </Link>

          <header className="flex flex-col gap-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h1 className="page-title">{fish.name}</h1>
              <FavoriteButton speciesId={fish.id} initial={prefs?.favorite_species ?? []} />
            </div>
            <p className="flex flex-wrap items-center gap-1.5 text-xs">
              <span
                className={cx(
                  'rounded-full px-2.5 py-1 font-bold',
                  now === 'peak' && 'bg-accent-tint text-accent',
                  now === 'good' && 'bg-primary-tint text-primary',
                  now === 'off' && 'bg-border text-text-muted',
                )}
              >
                {now === 'peak' ? `Peak in ${MONTH_NAMES[month - 1]}` : now === 'good' ? `In season in ${MONTH_NAMES[month - 1]}` : `Off season in ${MONTH_NAMES[month - 1]}`}
              </span>
              {keepNote && (
                <span className="rounded-full border border-nogo-border bg-nogo-bg px-2.5 py-1 font-bold text-nogo-text">
                  ⚠ {keepNote}
                </span>
              )}
              <span className="rounded-full border border-border px-2.5 py-1 font-semibold text-text-muted">
                {ACCESS_LABEL[fish.access]}
              </span>
            </p>
          </header>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-[minmax(0,22rem)_1fr] xl:grid-cols-[minmax(0,26rem)_1fr]">
            <SpeciesPhotoFigure id={fish.id} name={fish.name} compact />
            {/* The few answers most people came for; everything else is
                folded below, one tap away. */}
            <Card className="flex flex-col gap-3">
              <h2 className="section-label flex items-center gap-2"><SectionIcon title="Quick take" />Quick take</h2>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 text-sm">
                <dt className="font-semibold text-text-muted">Season</dt>
                <dd className="text-text">
                  {now === 'peak' ? 'Peak right now' : now === 'good' ? 'In season now' : 'Off season now'}
                  {months.peak_months.length > 0 && months.peak_months.length < 12 && (
                    <span className="text-text-muted"> · best {monthSpan(months.peak_months)}</span>
                  )}
                </dd>
                {fish.access === 'protected' ? (
                  <>
                    <dt className="font-semibold text-text-muted">Keep it?</dt>
                    <dd className="font-semibold text-text">No, it&apos;s protected. Release it right away.</dd>
                  </>
                ) : (
                  quickKeep && (
                    <>
                      <dt className="font-semibold text-text-muted">Keep it?</dt>
                      <dd className="text-text">{quickKeep}</dd>
                    </>
                  )
                )}
                {fish.access !== 'protected' && fish.table_fare && (
                  <>
                    <dt className="font-semibold text-text-muted">Eating</dt>
                    <dd className="text-text">
                      {TABLE_FARE[fish.table_fare]}
                      {fish.eating_note && <span className="block text-xs text-marginal-text">{fish.eating_note}</span>}
                    </dd>
                  </>
                )}
                {fish.access !== 'protected' && fish.tackle && (
                  <>
                    <dt className="font-semibold text-text-muted">Tackle</dt>
                    <dd className="text-text">
                      Usually {fish.tackle} rod and line
                      <span className="block text-xs text-text-muted">
                        {fish.tackle === 'light'
                          ? 'About 6–12 lb line'
                          : fish.tackle === 'medium'
                            ? 'About 12–20 lb line'
                            : '20 lb line and up'}
                        ; size up for big fish, heavy current or structure.
                      </span>
                    </dd>
                  </>
                )}
                {fish.access !== 'protected' && quickBait && (
                  <>
                    <dt className="font-semibold text-text-muted">Bait</dt>
                    <dd className="text-text">
                      <BaitText text={quickBait} />
                    </dd>
                  </>
                )}
                {fish.access !== 'protected' && quickRig && (
                  <>
                    <dt className="font-semibold text-text-muted">Rig</dt>
                    <dd className="text-text">{quickRig}</dd>
                  </>
                )}
                <dt className="font-semibold text-text-muted">Water</dt>
                <dd className="flex max-w-md flex-col gap-2 text-text">
                  <span>
                    Best at {temp(fish.temp_ideal_low, units)}–{temp(fish.temp_ideal_high, units)}
                  </span>
                  <WaterGauge range={tempRange} units={units} />
                </dd>
              </dl>
              {/* The year at a glance: taller bars for better months,
                  this month outlined. Words for it are in "Season" above. */}
              <div aria-hidden="true" className="mt-auto pt-2">
                <div className="flex h-10 max-w-md items-end gap-1.5">
                  {MONTH_NAMES.map((name, index) => {
                    const level = seasonOf(fish, index + 1, seasonFrom)
                    return (
                      <span
                        key={name}
                        className={cx(
                          'bar-grow flex-1 rounded-full',
                          level === 'peak' && 'h-full bg-tier-prime',
                          level === 'good' && 'h-3/5 bg-tier-high',
                          level === 'off' && 'h-1/5 bg-tier-low',
                          index + 1 === month && 'ring-2 ring-text ring-offset-2 ring-offset-surface',
                        )}
                        style={{ animationDelay: `${index * 40}ms` }}
                      />
                    )
                  })}
                </div>
                <div className="mt-1.5 flex max-w-md gap-1.5 text-center text-[0.625rem] text-text-muted">
                  {MONTH_NAMES.map((name, index) => (
                    <span key={name} className={cx('flex-1', index + 1 === month && 'font-bold text-text')}>
                      {name[0]}
                    </span>
                  ))}
                </div>
                <p className="mt-2 flex gap-3 text-xs text-text-muted">
                  <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-tier-prime" /> Peak</span>
                  <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-tier-high" /> Good</span>
                  <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-tier-low" /> Off season</span>
                </p>
              </div>
            </Card>
          </div>

          <div className="flex flex-col gap-3">
              {fish.access === 'protected' ? (
                <Card className="flex flex-col gap-3">
                  <h2 className="section-label flex items-center gap-2"><SectionIcon title="If you hook one" />If you hook one</h2>
                  <p className="text-sm leading-relaxed text-text">
                    This fish is protected, so don&apos;t target it. If one takes your bait, keep it in the water,
                    cut the leader close to the hook if you can&apos;t remove it quickly, and let it swim off.
                  </p>
                </Card>
              ) : (
              <Fold
                title="How to catch & rig it"
                gist={[say(fish.rig), say(fish.hook_size)].filter(Boolean).join(' · ')}
              >
                <dl className="flex flex-col gap-3">
                  {fish.bait && (
                    <div className="flex flex-col gap-0.5">
                      <dt className="text-xs font-semibold text-text-muted">Bait</dt>
                      <dd className="text-sm leading-relaxed text-text">
                        <BaitText text={say(fish.bait)} />
                      </dd>
                    </div>
                  )}
                  <HookIt hows={hooksFor(fish.bait)} units={units} label="How to hook these baits" />
                  <Fact label="Rig" value={say(fish.rig)} />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Fact label="Hook" value={say(fish.hook_size)} />
                    <Fact label="Sinker" value={sinkerText(say(fish.sinker))} />
                  </div>
                  <Fact label="Lures" value={say(fish.lures)} />
                </dl>
                  {rigIds.map((rigId) => {
                    const rig = RIGS[rigId]
                    return (
                      <section key={rigId} className="flex flex-col gap-3 border-t border-border pt-4">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,14rem)_1fr]">
                          <div className="rounded-md border border-border bg-bg/60 p-2">
                            <RigDiagram id={rigId} className="h-auto w-full" />
                          </div>
                          <div className="flex flex-col gap-1.5">
                            <h3 className="flex flex-wrap items-center gap-2 font-bold text-text">
                              {rig.name}
                              {fit.why[rigId] && (
                                <span className="rounded-full bg-go-bg px-2 py-0.5 text-xs font-bold text-go-text">
                                  Suits you: {fit.why[rigId]}
                                </span>
                              )}
                            </h3>
                            <p className="text-sm leading-relaxed text-text-muted">{say(rig.summary)}</p>
                            <p className="text-xs text-text-muted">
                              <span className="font-semibold text-text">Line: </span>
                              {say(rig.line.main)}
                              <span className="font-semibold text-text"> · Leader: </span>
                              {say(rig.line.leader)}
                            </p>
                            <p className="text-xs text-text-muted">
                              Knots: {RIG_KNOTS[rigId].map((knot) => KNOTS[knot].name).join(', ')}
                            </p>
                          </div>
                        </div>
                        <details className="group">
                          <summary className="w-fit cursor-pointer text-sm font-semibold text-primary">How to tie it</summary>
                          <ol className="mt-2 flex flex-col gap-1.5 text-sm text-text">
                            {rig.tie.map((step, index) => (
                              <li key={step} className="flex gap-2.5">
                                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-border text-[0.6875rem] font-bold tabular-nums">
                                  {index + 1}
                                </span>
                                <span className="leading-relaxed">{say(step)}</span>
                              </li>
                            ))}
                          </ol>
                        </details>
                      </section>
                    )
                  })}
              </Fold>
              )}

          {fish.access !== 'incidental' && fish.access !== 'tidal' && fish.access !== 'protected' && (
            <Suspense
              fallback={
                <Card className="flex flex-col gap-2">
                  <h2 className="section-label flex items-center gap-2"><SectionIcon title="Best of your spots today" />Best of your spots today</h2>
                  <p className="text-sm text-text-muted">Checking today&apos;s conditions at your spots…</p>
                </Card>
              }
            >
              <BestSpots
                speciesId={fish.id}
                name={fish.name}
                spotIds={spotIds.slice(0, 12)}
                units={units}
                userId={userId}
                tempRange={tempRange}
              />
            </Suspense>
          )}

            <Fold title="Size & bag limits" gist={limitsGist}>
              {regulations[0] && (
                <p className="text-xs text-text-muted">
                  Snapshot from {formatAsOf(regulations[0].as_of)}. Always check the state&apos;s current rules.
                </p>
              )}
            {fish.access === 'protected' && (
              <p className="rounded-md border border-accent/40 bg-accent-tint px-3 py-2 text-sm font-semibold text-text">
                Protected species: no harvest. Keep it in the water and release it right away.
              </p>
            )}
            {regulations.some((rule) => rule.possibly_outdated) && (
              <StaleLimitsWarning asOf={regulations[0].as_of} />
            )}
            {regulations.length > 0 && fish.access !== 'protected' && (
              <KeepCheck
                units={units}
                asOf={formatAsOf(regulations[0].as_of)}
                options={regulations.map((rule) => ({ ...rule, key: rule.state, label: rule.state }))}
                profile={prefs}
              />
            )}
            {regulations.length === 0 ? (
              <p className="text-sm text-text-muted">
                No state limits on file for this fish. Check your state&apos;s fishing regulations.
              </p>
            ) : (
              <>
                <LimitsTable rows={shownRules} homeState={homeState} say={say} profile={prefs} />
                {otherRules.length > 0 && (
                  <details className="group">
                    <summary className="w-fit cursor-pointer text-sm font-semibold text-primary">
                      Other states ({otherRules.length})
                    </summary>
                    <div className="mt-2">
                      <LimitsTable rows={otherRules} homeState={homeState} say={say} profile={prefs} />
                    </div>
                  </details>
                )}
              </>
            )}
            </Fold>

            <Fold title="Where & when" gist={fish.regions.map((key) => REGION_LABEL[key] ?? key).join(' · ')}>
              <p className="text-xs text-text-muted">{ACCESS_NOTE[fish.access]}</p>
              {fish.targets.length > 0 && (
                <p className="flex flex-wrap gap-1.5 text-xs">
                  {fish.targets.map((target) => (
                    <span key={target} className="rounded-full border border-border px-2.5 py-1 font-semibold text-text-muted">
                      {TARGET_LABEL[target] ?? target}
                    </span>
                  ))}
                </p>
              )}
                {RUNS.some((run) => run.fish.includes(fish.id)) && (
                  <ul className="flex flex-col gap-1.5 text-xs">
                    {RUNS.filter((run) => run.fish.includes(fish.id)).map((run) => (
                      <li key={run.id} className="flex flex-col rounded-md border border-border bg-surface-raised px-2.5 py-1.5">
                        <span className="font-semibold text-text">
                          {run.title}
                          {run.months.includes(month) && <span className="ml-1.5 font-bold text-accent">On now</span>}
                        </span>
                        <span className="text-text-muted">
                          {monthSpan(run.months)} · {run.regions.map((key) => REGION_LABEL[key] ?? key).join(', ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <div>
                  <div className="grid grid-cols-12 gap-0.5" aria-hidden="true">
                    {MONTH_NAMES.map((name, index) => {
                      const level = seasonOf(fish, index + 1, seasonFrom)
                      return (
                        <span
                          key={name}
                          className={cx(
                            'h-5 rounded-sm',
                            level === 'peak' && 'bg-tier-prime',
                            level === 'good' && 'bg-tier-high',
                            level === 'off' && 'bg-tier-low',
                            index + 1 === month && 'ring-2 ring-text',
                          )}
                        />
                      )
                    })}
                  </div>
                  <div className="mt-1 grid grid-cols-12 text-center text-[0.625rem] text-text-muted" aria-hidden="true">
                    {MONTH_NAMES.map((name) => (
                      <span key={name}>{name[0]}</span>
                    ))}
                  </div>
                  <p className="sr-only">
                    Peak: {months.peak_months.map((m) => MONTH_NAMES[m - 1]).join(', ') || 'none'}. Good:{' '}
                    {months.good_months.map((m) => MONTH_NAMES[m - 1]).join(', ') || 'none'}.
                  </p>
                  <p className="mt-2 flex gap-3 text-xs text-text-muted">
                    <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-tier-prime" /> Peak</span>
                    <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-tier-high" /> Good</span>
                    {notAtHome ? (
                      <span>
                        Not usually found around {notAtHome}, where your home spot is
                        {seasonLabel && `. Season shown for ${seasonLabel}`}
                      </span>
                    ) : (
                      seasonLabel && <span>Season for {seasonLabel}, where your home spot is</span>
                    )}
                  </p>
                </div>
                <dl className="grid grid-cols-2 gap-3">
                  <Fact label="Best water" value={`${temp(fish.temp_ideal_low, units)}–${temp(fish.temp_ideal_high, units)}`} />
                  <Fact label="Found in" value={`${temp(fish.temp_min, units)}–${temp(fish.temp_max, units)}`} />
                </dl>
                {fish.spawn && (
                  <div className="flex flex-col gap-1 border-t border-border pt-3">
                    <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-text">
                      Spawning
                      <span className="font-normal text-text-muted">
                        {monthSpan(fish.spawn.months)} · {temp(fish.spawn.temp_low, units)}–{temp(fish.spawn.temp_high, units)} water
                      </span>
                      {spawningIn(fish, month) && (
                        <span className="rounded-full bg-marginal-bg px-2 py-0.5 text-xs font-bold text-marginal-text">Spawning now</span>
                      )}
                    </h3>
                    <p className="text-xs leading-relaxed text-text-muted">{say(fish.spawn.note)}</p>
                  </div>
                )}
            </Fold>

            <Fold title="What they're doing" gist="How they act in warm water and in cool water">
              <WaterExplorer range={tempRange} units={units} warm={say(fish.explanation_warm)} cool={say(fish.explanation_cold)} />
            </Fold>

            <Identify id={fish.id} names={names} say={say} beginner={prefs?.experience === 'beginner'} homeState={homeState} />
          </div>
        </div>
      </Container>
    </main>
  )
}
