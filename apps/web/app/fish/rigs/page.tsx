import type { Metadata } from 'next'
import Link from 'next/link'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { Container } from '@/app/components/ui'
import { KnotDiagram } from '@/app/components/knot-diagram'
import { RigDiagram } from '@/app/components/rig-diagram'
import { auth } from '@/lib/auth'
import { KNOTS, RIG_KNOTS, knotAnchor, type KnotId } from '@/lib/knots'
import { requestUnits } from '@/lib/request-units'
import { RIG_ORDER, RIGS, rigHref, type RigId } from '@/lib/rigs'
import type { Preferences } from '@/app/api/preferences/route'
import { KnotLevelBadge } from '@/app/components/knot-level-badge'
import { internalApiFetch } from '@/lib/internal-api-client'
import { KNOT_LEVEL, METHOD_LABEL, PLACE_LABEL, knotsFor, rigFit, type RigFit } from '@/lib/rig-fit'
import { BAIT_METHODS, BAIT_ORDER, COAST_LABEL, baitAnchor } from '@/lib/bait-catching'
import { localizeText } from '@/lib/units'

export const metadata: Metadata = { title: 'Rigs & knots' }

/**
 * Rigs & knots: every rig the forecast recommends, grouped by how it
 * fishes (bottom, float, lures and trolling, heavy tackle, bait catching), each
 * opening its own page with how to tie it and fish it; then every knot,
 * drawn tied, with its steps and the rigs it ties (each rig card's knots
 * link down to them). The forecast's Biting tab (Rigs & tips) shows
 * today's rigs briefly and links here for the how-to.
 *
 * With a fishing profile, the rigs for where and how they fish come
 * first ("Your rigs", rig-fit.ts) and the rest follow under "More rigs";
 * likewise the knots those rigs need, easiest first for a beginner.
 * Nothing is hidden: a kayak troller can still read up on a surf rig.
 */
const GROUPS: { title: string; blurb: string; rigs: RigId[] }[] = [
  { title: 'On the bottom', blurb: 'A sinker holds the bait down where most surf and pier fish feed.', rigs: ['fish_finder', 'hi_lo', 'pompano', 'knocker', 'drift'] },
  { title: 'Under a float', blurb: 'The bait hangs at a set depth and drifts, for fish feeding up in the water.', rigs: ['float', 'popping_cork'] },
  { title: 'Lures & trolling', blurb: 'No bait: you make it move, by hand or behind a moving boat or kayak.', rigs: ['jig', 'trolling'] },
  { title: 'Heavy tackle', blurb: 'For deep water and big fish: tied heavy, often crimped instead of knotted.', rigs: ['deep_drop', 'shark'] },
  { title: 'Catching bait', blurb: 'The one rig for catching bait; the other ways (rakes, nets, traps, by hand) are under Catch your own bait.', rigs: ['sabiki'] },
]

/** Knots in the order the guide teaches them: the everyday hook knots,
 * then line-to-line joins, loops, and wire. */
const KNOT_ORDER: KnotId[] = [
  'improved_clinch',
  'palomar',
  'uni_knot',
  'snell_knot',
  'uni_to_uni',
  'fg_knot',
  'dropper_loop',
  'surgeons_loop',
  'non_slip_loop',
  'haywire_twist',
  'albright_knot',
]

export default async function RigsPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect('/login?next=/fish/rigs')
  const units = requestUnits()
  const t = (text: string) => localizeText(text, units)
  const usedIn = (knot: KnotId) => RIG_ORDER.filter((rig) => RIG_KNOTS[rig].includes(knot))
  const prefs = await internalApiFetch<Preferences>('/v1/me/preferences', { userId: session.user.id }).catch(() => null)
  const fit = rigFit(prefs)
  const beginner = prefs?.experience === 'beginner'
  const yourKnots = knotsFor(fit.yours, prefs?.experience)
  const otherKnots = KNOT_ORDER.filter((knot) => !yourKnots.includes(knot))
  // Without a profile, every rig sits in its group; with one, the groups
  // hold the rest ("More rigs").
  const groups = GROUPS.map((group) => ({ ...group, rigs: group.rigs.filter((rig) => !fit.yours.includes(rig)) })).filter(
    (group) => group.rigs.length > 0,
  )
  const profileSays = [
    fit.places.map((place) => PLACE_LABEL[place]).join(', '),
    fit.methods.map((method) => METHOD_LABEL[method].toLowerCase()).join(', '),
  ]
    .filter(Boolean)
    .join(' · ')
  const chips = [
    ...(fit.yours.length ? ['Your rigs'] : []),
    ...groups.map((group) => group.title),
    'Catch your own bait',
    ...(yourKnots.length ? ['Your knots'] : []),
    'Knots',
  ]
  // Bait you can catch where you fish first.
  const baitMethods = [...BAIT_ORDER].sort(
    (a, b) =>
      Number(BAIT_METHODS[b].places.some((place) => fit.places.includes(place))) -
      Number(BAIT_METHODS[a].places.some((place) => fit.places.includes(place))),
  )

  return (
    <main>
      <Container>
        <div className="flex flex-col gap-10 py-10 pb-16 sm:py-14">
          <header>
            <h1 className="page-title">Rigs &amp; knots</h1>
            <p className="mt-3 max-w-2xl text-text-muted">
              Twelve rigs cover nearly everything from the beach, the pier, the kayak and the boat, out to the deep ledges, and a handful of knots
              ties all of them.
            </p>
            {!fit.yours.length && (
              <p className="mt-2 max-w-2xl text-sm text-text-muted">
                <Link href="/preferences" className="font-semibold text-primary">
                  Tell us where and how you fish
                </Link>{' '}
                and the rigs and knots for you will come first.
              </p>
            )}
            <nav aria-label="On this page" className="mt-4 flex flex-wrap gap-2 text-sm">
              {chips.map((title) => (
                <a
                  key={title}
                  href={`#${slug(title)}`}
                  className="rounded-full border border-border bg-surface px-3 py-1 font-semibold text-text no-underline hover:border-primary"
                >
                  {title}
                </a>
              ))}
            </nav>
          </header>

          {fit.yours.length > 0 && (
            <section aria-labelledby="your-rigs" className="flex flex-col gap-4">
              <div>
                <h2 id="your-rigs" className="scroll-mt-32 font-serif text-3xl font-normal text-text">
                  Your rigs
                </h2>
                <p className="mt-1 max-w-2xl text-sm text-text-muted">
                  For how you fish: {profileSays}.{' '}
                  <Link href="/preferences" className="font-semibold text-primary">
                    Change
                  </Link>
                </p>
              </div>
              <RigList rigs={fit.yours} fit={fit} t={t} />
            </section>
          )}

          {fit.yours.length > 0 && groups.length > 0 && (
            <h2 className="-mb-6 border-t border-border pt-8 section-label">More rigs</h2>
          )}

          {groups.map((group) => (
            <section key={group.title} aria-labelledby={slug(group.title)} className="flex scroll-mt-32 flex-col gap-4">
              <div>
                <h2 id={slug(group.title)} className="scroll-mt-32 font-serif text-3xl font-normal text-text">
                  {group.title}
                </h2>
                <p className="mt-1 text-sm text-text-muted">{group.blurb}</p>
              </div>
              <RigList rigs={group.rigs} fit={fit} t={t} />
            </section>
          ))}

          <section aria-labelledby="catch-your-own-bait" className="flex flex-col gap-4">
            <div>
              <h2 id="catch-your-own-bait" className="scroll-mt-32 font-serif text-3xl font-normal text-text">
                Catch your own bait
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-text-muted">
                Fresh bait you catch yourself beats anything from the shop. What&apos;s around depends on the coast and
                the season{fit.places.length ? ', so the ones where you fish come first' : ''}. Bait collecting rules
                (licenses, cast-net size, limits, closed shellfish areas) vary by state: check yours before you go.
              </p>
            </div>
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {baitMethods.map((id) => {
                const method = BAIT_METHODS[id]
                const yours = method.places.filter((place) => fit.places.includes(place))
                return (
                  <li
                    key={id}
                    id={baitAnchor(id)}
                    className="flex scroll-mt-32 flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-card target:border-primary target:ring-2 target:ring-primary/40"
                  >
                    <div className="flex flex-col gap-1">
                      <h3 className="font-bold text-text">{method.name}</h3>
                      <p className="text-xs font-semibold text-text-muted">{method.tool}</p>
                      {yours.length > 0 && (
                        <p className="text-xs font-semibold text-go-text">
                          Where you fish: {yours.map((place) => PLACE_LABEL[place]).join(', ')}
                        </p>
                      )}
                    </div>
                    <p className="text-sm leading-relaxed text-text-muted">{t(method.summary)}</p>
                    <p className="flex flex-wrap gap-1.5 text-xs">
                      {method.coasts.map((coast) => (
                        <span key={coast} className="rounded-full bg-primary-tint px-2 py-0.5 font-semibold text-primary">
                          {COAST_LABEL[coast]}
                        </span>
                      ))}
                      <span className="rounded-full border border-border px-2 py-0.5 font-semibold text-text">
                        {method.season}
                      </span>
                    </p>
                    <ol className="flex flex-col gap-1.5 text-sm text-text">
                      {method.how.map((step, index) => (
                        <li key={step} className="flex gap-2.5">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-border text-[0.6875rem] font-bold tabular-nums">
                            {index + 1}
                          </span>
                          <span className="leading-relaxed">{t(step)}</span>
                        </li>
                      ))}
                    </ol>
                    <p className="mt-auto border-t border-border pt-3 text-xs text-text-muted">
                      <span className="font-semibold text-text">Keeping it: </span>
                      {t(method.keep)}
                      {method.rig && (
                        <>
                          {' '}
                          <Link href={rigHref(method.rig)} className="font-semibold text-primary">
                            How to tie the {RIGS[method.rig].name.toLowerCase()}
                          </Link>
                        </>
                      )}
                    </p>
                  </li>
                )
              })}
            </ul>
          </section>

          {yourKnots.length > 0 && (
            <section aria-labelledby="your-knots" className="flex flex-col gap-4">
              <div>
                <h2 id="your-knots" className="scroll-mt-32 font-serif text-3xl font-normal text-text">
                  Your knots
                </h2>
                <p className="mt-1 max-w-2xl text-sm text-text-muted">
                  {beginner
                    ? 'The knots your rigs need, easiest first. Learn the first one until you can tie it without looking, then move on.'
                    : 'The knots your rigs need, in the order your rigs use them.'}{' '}
                  Wet the line before you cinch it, and leave a short tag.
                </p>
              </div>
              <KnotList knots={yourKnots} usedIn={usedIn} t={t} startHere={beginner} />
            </section>
          )}

          <section aria-labelledby="knots" className="flex flex-col gap-4">
            <div>
              <h2 id="knots" className="scroll-mt-32 font-serif text-3xl font-normal text-text">
                {yourKnots.length ? 'More knots' : 'Knots'}
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-text-muted">
                Each one drawn as it should look pulled tight. Wet the line before you cinch it, and leave a short
                tag.
              </p>
            </div>
            <KnotList knots={otherKnots} usedIn={usedIn} t={t} />
          </section>
        </div>
      </Container>
    </main>
  )
}

function RigList({ rigs, fit, t }: { rigs: RigId[]; fit: RigFit; t: (text: string) => string }) {
  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {rigs.map((id) => {
        const rig = RIGS[id]
        return (
          <li
            key={id}
            className="group relative flex h-full flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-card transition-colors hover:border-primary has-[a.card-link:focus-visible]:ring-2 has-[a.card-link:focus-visible]:ring-focus-ring"
          >
            <div className="rounded-md border border-border bg-bg/60 p-2">
              <RigDiagram id={id} className="h-auto w-full" />
            </div>
            <div className="flex flex-col gap-1">
              <h3 className="font-serif text-2xl font-normal">
                {/* The whole card opens the rig; the knot links sit above it. */}
                <Link
                  href={rigHref(id)}
                  className="card-link text-text no-underline group-hover:text-primary focus-visible:outline-none after:absolute after:inset-0 after:content-['']"
                >
                  {rig.name}
                </Link>
              </h3>
              {fit.why[id] && <p className="text-xs font-semibold text-go-text">Suits you: {fit.why[id]}</p>}
              {fit.leftOut[id] && <p className="text-xs text-text-muted">{fit.leftOut[id]}</p>}
            </div>
            <p className="text-sm leading-relaxed text-text-muted">{t(rig.summary)}</p>
            <div className="mt-auto flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-text-muted">Knots:</span>
              {RIG_KNOTS[id].map((knot) => (
                <a
                  key={knot}
                  href={`#${knotAnchor(knot)}`}
                  className="relative z-10 rounded-full bg-primary-tint px-2 py-0.5 font-semibold text-primary no-underline hover:underline"
                >
                  {KNOTS[knot].name}
                </a>
              ))}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function KnotList({
  knots,
  usedIn,
  t,
  startHere = false,
}: {
  knots: KnotId[]
  usedIn: (knot: KnotId) => RigId[]
  t: (text: string) => string
  startHere?: boolean
}) {
  return (
    <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {knots.map((id, index) => {
        const knot = KNOTS[id]
        return (
          <li
            key={id}
            id={knotAnchor(id)}
            className="flex scroll-mt-32 flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-card target:border-primary target:ring-2 target:ring-primary/40"
          >
            <div className="rounded-md border border-border bg-bg/60 p-2">
              <KnotDiagram id={id} className="h-auto w-full" />
            </div>
            <div>
              <h3 className="flex flex-wrap items-center gap-2 font-bold text-text">
                {knot.name}
                <KnotLevelBadge level={KNOT_LEVEL[id]} />
                {startHere && index === 0 && (
                  <span className="rounded-full bg-primary px-2 py-0.5 text-[0.6875rem] font-bold text-primary-contrast">
                    Start here
                  </span>
                )}
              </h3>
              <p className="text-xs text-text-muted">
                {knot.use} · {knot.strength}
              </p>
            </div>
            <ol className="flex flex-col gap-1.5 text-sm text-text">
              {knot.steps.map((step, stepIndex) => (
                <li key={step} className="flex gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-border text-[0.6875rem] font-bold tabular-nums">
                    {stepIndex + 1}
                  </span>
                  <span className="leading-relaxed">{t(step)}</span>
                </li>
              ))}
            </ol>
            {usedIn(id).length > 0 && (
              <p className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-border pt-3 text-xs">
                <span className="text-text-muted">Ties the</span>
                {usedIn(id).map((rig) => (
                  <Link
                    key={rig}
                    href={rigHref(rig)}
                    className="rounded-full border border-border px-2 py-0.5 font-semibold text-text no-underline hover:border-primary"
                  >
                    {RIGS[rig].name}
                  </Link>
                ))}
              </p>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function slug(title: string) {
  return title.toLowerCase().replace(/[^a-z]+/g, '-')
}
