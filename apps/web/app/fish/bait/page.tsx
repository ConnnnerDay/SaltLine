import type { Metadata } from 'next'
import Link from 'next/link'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import type { Preferences } from '@/app/api/preferences/route'
import type { SavedLocation } from '@/app/api/saved-locations/route'
import { Container } from '@/app/components/ui'
import { OpenHashTarget } from '@/app/components/open-hash-target'
import { BAIT_PHOTOS, BaitPhotoFigure, BaitPortrait } from '@/app/components/bait-portrait'
import { RigDiagram } from '@/app/components/rig-diagram'
import { auth } from '@/lib/auth'
import {
  BAIT_METHODS,
  COAST_LABEL,
  baitAnchor,
  coastFor,
  foundIn,
  inSeason,
  seasonFor,
  seasonZone,
  localNotes,
  type BaitMethod,
  type BaitMethodId,
  type Coast,
  type Zone,
} from '@/lib/bait-catching'
import { CAST_NET_STEPS, PLACE_KIT, baitFit, baitTipsFor, type BaitFit } from '@/lib/bait-fit'
import { internalApiFetch } from '@/lib/internal-api-client'
import { fetchForecast } from '@/lib/get-forecast'
import { bestTime } from '@/lib/bait-timing'
import { currentTime } from '@/lib/clock'
import type { SkyConditions } from '@/app/components/sky'
import { requestUnits } from '@/lib/request-units'
import { PLACE_LABEL, PLACE_PHRASE } from '@/lib/rig-fit'
import { RIGS, rigHref } from '@/lib/rigs'
import { localizeText } from '@/lib/units'
import type { LegalNow } from '@/app/fish/fish-guide'
import { HeadArt } from '@/app/components/head-art'

export const metadata: Metadata = { title: 'Catch your own bait' }

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/**
 * Catch your own bait: every way to catch or gather bait (lib/bait-catching.ts),
 * fitted to the angler (lib/bait-fit.ts). Their baits come first, with
 * how to catch each from where they fish, what to carry and how to keep
 * it alive there, and whether it's around now at their home spot. A
 * beginner gets how to throw a cast net. The rest follow, folded.
 */
export default async function BaitPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect('/login?next=/fish/bait')
  const userId = session.user.id
  const units = requestUnits()
  const t = (text: string) => localizeText(text, units)

  const [prefs, saved, curated] = await Promise.all([
    internalApiFetch<Preferences>('/v1/me/preferences', { userId }).catch(() => null),
    internalApiFetch<SavedLocation[]>('/v1/me/locations', { userId }).catch(() => [] as SavedLocation[]),
    internalApiFetch<{ id: string; name: string; lat: number; lng: number; timezone: string }[]>('/v1/locations').catch(
      () => [],
    ),
  ])
  // Their home spot (or first saved one): its coast and this month there.
  const homeId = prefs?.default_location_id ?? saved[0]?.location_id ?? null
  const home =
    curated.find((spot) => spot.id === homeId) ??
    (() => {
      const spot = saved.find((entry) => entry.location_id === homeId)
      return spot ? { name: spot.name, lat: spot.lat, lng: spot.lng, timezone: undefined } : null
    })()
  const coast = home ? coastFor(home.lat, home.lng) : null
  const zone = home ? seasonZone(home.lat, home.lng) : null
  const month = Number(
    new Intl.DateTimeFormat('en-US', {
      month: 'numeric',
      timeZone: home?.timezone ?? 'America/New_York',
    }).format(new Date()),
  )
  const fit = baitFit(prefs, coast, zone)
  // Today's tides and sun at the home spot: when to go for each bait.
  const forecast = homeId ? await fetchForecast(homeId, userId).catch(() => null) : null
  const now = currentTime()
  const timeFor = (id: BaitMethodId) =>
    // Not for a bait that isn't on the home spot's coast or in season there.
    forecast && foundIn(BAIT_METHODS[id], coast, zone) && inSeason(BAIT_METHODS[id], month, coast, zone)
      ? bestTime(id, {
          tides: forecast.tides?.predictions ?? [],
          // No real sunrise or sunset to time bait by.
          sun: (forecast.conditions as SkyConditions | null)?.sun_times?.polar
            ? null
            : (forecast.conditions as SkyConditions | null)?.sun_times,
          now,
          timeZone: forecast.location.timezone,
        })
      : null
  // The home spot's state and the fish it closes to keeping today (its
  // verified rules for that water and date): local bait rules only show
  // where they hold, never as a blanket rule.
  const legal = homeId
    ? await internalApiFetch<LegalNow>(`/v1/species/legal-now?spot=${encodeURIComponent(homeId)}`).catch(() => null)
    : null
  const homeState = legal ? (Object.values(legal)[0]?.state ?? null) : null
  const closedHere = new Set(
    Object.entries(legal ?? {})
      .filter(([, rule]) => rule.status === 'prohibited' || rule.status === 'closed' || rule.status === 'no_fishing')
      .map(([id]) => id),
  )
  const notesFor = (id: BaitMethodId) => localNotes(BAIT_METHODS[id], { state: homeState, month, closed: closedHere })
  const said = (prefs?.fishing_types ?? []).length > 0 || (prefs?.fishing_methods ?? []).length > 0

  return (
    <main>
      <OpenHashTarget />
      <Container>
        <div className="flex flex-col gap-10 py-10 pb-16 sm:py-14">
          <header className="flex items-start justify-between gap-6">
            <div className="max-w-2xl">
              <h1 className="page-title">Catch your own bait</h1>
              <p className="mt-3 text-text-muted">
                Fresh bait you catch yourself beats anything from the shop, and it&apos;s what the fish around you are
                already eating.
                {home && coast && (
                  <>
                    {' '}
                    Seasons are for the {COAST_LABEL[coast]} coast around{' '}
                    <strong className="text-text">{home.name}</strong> in {MONTHS[month - 1]}.
                  </>
                )}
              </p>
              <p className="mt-2 text-sm text-text-muted">
                Bait rules (licenses, cast-net size, limits, closed shellfish areas, pier rules) vary by state and place:
                check before you go.
              </p>
            </div>
            <HeadArt kind="bait" />
          </header>

          {!said && (
            <p className="max-w-2xl rounded-md border border-border bg-surface p-4 text-sm text-text">
              <Link href="/preferences" className="font-semibold text-primary">
                Tell us where and how you fish
              </Link>{' '}
              and the bait you can catch there will come first, with how to catch it from where you stand.
            </p>
          )}
          {fit.luresOnly && (
            <p className="max-w-2xl rounded-md border border-border bg-surface p-4 text-sm text-text">
              Your profile says you fish lures, so you don&apos;t need bait. If you&apos;d like to try,{' '}
              <Link href="/preferences" className="font-semibold text-primary">
                add another way you fish
              </Link>{' '}
              and the bait for it will show up here.
            </p>
          )}

          {fit.places.length > 0 && !fit.luresOnly && (
            <section aria-labelledby="your-kit" className="flex flex-col gap-4">
              <h2 id="your-kit" className="font-serif text-3xl font-normal text-text">
                Your bait kit
              </h2>
              <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {fit.places.map((place) => (
                  <li
                    key={place}
                    className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-card"
                  >
                    <h3 className="font-bold text-text">{PLACE_PHRASE[place]}</h3>
                    <p className="text-sm text-text">
                      <span className="font-semibold">Bring: </span>
                      {t(PLACE_KIT[place].carry)}
                    </p>
                    <p className="text-sm text-text-muted">
                      <span className="font-semibold text-text">Keeping it alive: </span>
                      {t(PLACE_KIT[place].keep)}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {fit.yours.length > 0 && (
            <section aria-labelledby="your-bait" className="flex flex-col gap-4">
              <div className="max-w-2xl">
                <h2 id="your-bait" className="font-serif text-3xl font-normal text-text">
                  Your bait
                </h2>
                <p className="mt-1 text-sm text-text-muted">
                  For where and how you fish, in season first.{' '}
                  <Link href="/preferences" className="font-semibold text-primary">
                    Change
                  </Link>
                </p>
              </div>
              <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {[...fit.yours]
                  // In season first, and of those, the ones to go for right now.
                  .sort(
                    (a, b) =>
                      Number(inSeason(BAIT_METHODS[b], month, coast, zone)) - Number(inSeason(BAIT_METHODS[a], month, coast, zone)) ||
                      Number(Boolean(timeFor(b)?.now)) - Number(Boolean(timeFor(a)?.now)),
                  )
                  .map((id) => (
                    <BaitCard
                      key={id}
                      id={id}
                      fit={fit}
                      coast={coast}
                      zone={zone}
                      month={month}
                      t={t}
                      time={timeFor(id)}
                      notes={notesFor(id)}
                      where={home?.name ?? null}
                      folded={!inSeason(BAIT_METHODS[id], month, coast, zone)}
                    />
                  ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="more-bait" className="flex flex-col gap-4">
            <h2 id="more-bait" className="font-serif text-3xl font-normal text-text">
              {fit.yours.length ? 'More ways to catch bait' : 'Ways to catch bait'}
            </h2>
            <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {fit.others.map((id) => (
                <BaitCard
                  key={id}
                  id={id}
                  fit={fit}
                  coast={coast}
                  zone={zone}
                  month={month}
                  t={t}
                  time={timeFor(id)}
                  notes={notesFor(id)}
                  where={home?.name ?? null}
                  folded={fit.yours.length > 0}
                />
              ))}
            </ul>
          </section>
          <details id="photo-credits" className="scroll-mt-32 text-xs text-text-muted">
            <summary className="cursor-pointer font-semibold">Photo credits</summary>
            <ul className="mt-2 columns-1 gap-6 sm:columns-2 lg:columns-3">
              {Object.entries(BAIT_PHOTOS).map(([key, photo]) => (
                <li key={key} className="break-inside-avoid py-0.5">
                  <span className="italic">{photo.species}</span>:{' '}
                  <a href={photo.source_url} target="_blank" rel="noopener noreferrer" className="underline">
                    {photo.credit}
                  </a>
                  ,{' '}
                  <a href={photo.license_url} target="_blank" rel="noopener noreferrer" className="underline">
                    {photo.license}
                  </a>
                </li>
              ))}
            </ul>
          </details>
        </div>
      </Container>
    </main>
  )
}

function BaitCard({
  id,
  fit,
  coast,
  zone,
  month,
  t,
  time = null,
  notes = [],
  where = null,
  folded = false,
}: {
  id: BaitMethodId
  fit: BaitFit
  coast: Coast | null
  zone: Zone | null
  month: number
  t: (text: string) => string
  time?: ReturnType<typeof bestTime>
  /** Rules for this bait that hold at the home spot (`localNotes`). */
  notes?: string[]
  where?: string | null
  folded?: boolean
}) {
  const bait: BaitMethod = BAIT_METHODS[id]
  const tips = baitTipsFor(id, fit.places)
  const now = coast && foundIn(bait, coast, zone) ? inSeason(bait, month, coast, zone) : null
  const body = (
    <>
      {/* Folded, the small photo in the heading is already showing. */}
      {folded && <BaitPhotoFigure art={bait.art} method={id} name={bait.name} />}
      {bait.rig && (
        <div className="rounded-md border border-border bg-bg/60 p-1.5">
          <RigDiagram id={bait.rig} className="mx-auto h-auto w-full max-w-sm" />
        </div>
      )}
      <p className="text-sm leading-relaxed text-text-muted">{t(bait.summary)}</p>
      {tips.map(({ place, tip }) => (
        <p key={place} className="rounded-md border-l-4 border-l-go-text bg-go-bg px-3 py-2 text-sm text-text">
          <span className="font-semibold">{PLACE_PHRASE[place]}: </span>
          {t(tip)}
        </p>
      ))}
      <ol className="flex flex-col gap-1.5 text-sm text-text">
        {bait.how.map((step, index) => (
          <li key={step} className="flex gap-2.5">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-border text-[0.6875rem] font-bold tabular-nums">
              {index + 1}
            </span>
            <span className="leading-relaxed">{t(step)}</span>
          </li>
        ))}
      </ol>
      {notes.map((note) => (
        <p key={note} className="rounded-md border-l-4 border-l-marginal-text bg-marginal-bg px-3 py-2 text-sm font-semibold text-marginal-text">
          {t(note)}
        </p>
      ))}
      {bait.castNet && (
        <details open={fit.beginner && !folded} className="rounded-md border border-border bg-bg/60 px-3 py-2 text-sm">
          <summary className="cursor-pointer font-semibold text-primary">How to throw a cast net</summary>
          <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5 text-text">
            {CAST_NET_STEPS.map((step) => (
              <li key={step} className="leading-relaxed">
                {t(step)}
              </li>
            ))}
          </ol>
        </details>
      )}
      <p className="mt-auto border-t border-border pt-3 text-xs text-text-muted">
        <span className="font-semibold text-text">Keeping it: </span>
        {t(bait.keep)}
        {bait.rig && (
          <>
            {' '}
            <Link href={rigHref(bait.rig)} className="font-semibold text-primary">
              How to tie the {RIGS[bait.rig].name.toLowerCase()}
            </Link>
          </>
        )}
      </p>
    </>
  )
  const head = (
    <div className="flex gap-3">
      {folded && <BaitPortrait art={bait.art} method={id} className="h-14 w-20 shrink-0" />}
      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="flex flex-wrap items-center gap-2 font-bold text-text">
          {bait.name}
          {now === true && (
            <span className="rounded-full bg-go-bg px-2 py-0.5 text-[0.6875rem] font-bold text-go-text">In season</span>
          )}
          {now === false && (
            <span className="rounded-full border border-border px-2 py-0.5 text-[0.6875rem] font-bold text-text-muted">
              Not this month
            </span>
          )}
        </h3>
        <p className="text-xs font-semibold text-text-muted">{bait.tool}</p>
        {fit.why[id] && <p className="text-xs font-semibold text-go-text">Suits you: {fit.why[id]}</p>}
        {time && (
          <p className={time.now ? 'text-xs font-bold text-go-text' : 'text-xs font-semibold text-text'}>
            {where ? `At ${where}: ` : ''}
            {time.when}
            <span className="font-normal text-text-muted"> · {time.why}</span>
          </p>
        )}
        {fit.leftOut[id] && <p className="text-xs text-text-muted">{fit.leftOut[id]}</p>}
        <p className="mt-1 flex flex-wrap gap-1.5 text-xs">
          {bait.coasts.map((entry) => (
            <span
              key={entry}
              className={
                entry === coast
                  ? 'rounded-full bg-primary px-2 py-0.5 font-semibold text-primary-contrast'
                  : 'rounded-full bg-primary-tint px-2 py-0.5 font-semibold text-primary'
              }
            >
              {COAST_LABEL[entry]}
            </span>
          ))}
          <span className="rounded-full border border-border px-2 py-0.5 font-semibold text-text">
            {/* Where it isn't caught at all, the note under the card says so. */}
            {foundIn(bait, coast, zone) ? seasonFor(bait, zone) : bait.season}
          </span>
          {bait.places.length < Object.keys(PLACE_LABEL).length && (
            <span className="text-text-muted">· {bait.places.map((place) => PLACE_LABEL[place]).join(', ')}</span>
          )}
        </p>
      </div>
    </div>
  )
  return (
    <li
      id={baitAnchor(id)}
      className="flex scroll-mt-32 flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-card target:border-primary target:ring-2 target:ring-primary/40"
    >
      {folded ? (
        <details className="group/bait flex flex-col gap-3 [&[open]>summary]:mb-3">
          <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
            {head}
            <span className="mt-2 inline-block text-xs font-semibold text-primary group-open/bait:hidden">
              How to catch it
            </span>
          </summary>
          <div className="flex flex-col gap-3">{body}</div>
        </details>
      ) : (
        <>
          <BaitPhotoFigure art={bait.art} method={id} name={bait.name} />
          {head}
          {body}
        </>
      )}
    </li>
  )
}
