import type { Metadata } from 'next'
import { RigExplorer } from '@/app/components/rig-explorer'
import Link from 'next/link'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { Container } from '@/app/components/ui'
import { KnotDiagram } from '@/app/components/knot-diagram'
import { RigDiagram } from '@/app/components/rig-diagram'
import { auth } from '@/lib/auth'
import type { Preferences } from '@/app/api/preferences/route'
import { internalApiFetch } from '@/lib/internal-api-client'
import { KNOT_LEVEL, PLACE_LABEL, PLACE_PHRASE, knotsFor, placesFor, rigFit, tipsFor } from '@/lib/rig-fit'
import { KNOTS } from '@/lib/knots'
import { requestUnits } from '@/lib/request-units'
import { RIGS, rigFromSlug, rigHref } from '@/lib/rigs'
import { KnotLevelBadge } from '@/app/components/knot-level-badge'
import { localizeText } from '@/lib/units'

type Props = { params: Promise<{ rigId: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = rigFromSlug((await params).rigId)
  return { title: id ? RIGS[id].name : 'Rigs & knots' }
}

/**
 * One rig, start to finish: what it is, the line to use, how to tie it,
 * how to fish it from each kind of water, and every knot it needs with
 * steps. Linked from the forecast's Biting tab (Rigs & tips) and the Rigs & knots list.
 */
export default async function RigPage({ params }: Props) {
  const session = await auth.api.getSession({ headers: await headers() })
  const slug = (await params).rigId
  if (!session) redirect(`/login?next=/fish/rigs/${encodeURIComponent(slug)}`)
  const id = rigFromSlug(slug)
  if (!id) notFound()
  const rig = RIGS[id]
  const units = requestUnits()
  const t = (text: string) => localizeText(text, units)
  // Their profile: which places and ways of fishing this rig suits for
  // them, their places' tips first, and the knots easiest first for a
  // beginner (rig-fit.ts).
  const prefs = await internalApiFetch<Preferences>('/v1/me/preferences', { userId: session.user.id }).catch(() => null)
  const fit = rigFit(prefs)
  const suits = placesFor(id)
  const tips = tipsFor(id, fit.places)
  const knots = knotsFor([id], prefs?.experience)
  // An experienced angler gets the specs and how to fish it up front;
  // the step-by-step tying is folded away until they open it.
  const folded = prefs?.experience === 'experienced'
  const others = [...fit.yours, ...fit.others].filter((other) => other !== id)

  return (
    <main>
      <Container>
        <div className="flex flex-col gap-8 py-8 pb-16 sm:py-12">
          <Link href="/fish/rigs" className="w-fit text-sm font-semibold text-primary">
            ← All rigs &amp; knots
          </Link>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,26rem)_1fr] lg:gap-10">
            <div className="rounded-lg border border-border bg-surface p-3 shadow-card lg:sticky lg:top-32 lg:self-start">
              <RigExplorer>
                <RigDiagram id={id} className="h-auto w-full" />
              </RigExplorer>
            </div>
            <div className="flex min-w-0 flex-col gap-6">
              <header className="flex flex-col gap-3">
                <h1 className="page-title">{rig.name}</h1>
                <p className="max-w-2xl leading-relaxed text-text-muted">{t(rig.summary)}</p>
                {(fit.why[id] || fit.leftOut[id]) && (
                  <p className="w-fit rounded-md bg-go-bg px-3 py-1.5 text-sm font-semibold text-go-text">
                    {fit.why[id] ? `Suits how you fish: ${fit.why[id]}` : `Not in your rigs: ${fit.leftOut[id]?.toLowerCase()}`}
                  </p>
                )}
                {suits.length > 0 && (
                  <p className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-text-muted">Used from:</span>
                    {suits.map((place) => (
                      <span
                        key={place}
                        className={
                          fit.places.includes(place)
                            ? 'rounded-full bg-primary px-2.5 py-0.5 font-semibold text-primary-contrast'
                            : 'rounded-full bg-primary-tint px-2.5 py-0.5 font-semibold text-primary'
                        }
                      >
                        {PLACE_LABEL[place]}
                      </span>
                    ))}
                  </p>
                )}
                <dl className="grid max-w-2xl grid-cols-1 gap-2 rounded-md border border-border bg-surface p-4 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs font-semibold text-text-muted">Main line</dt>
                    <dd className="text-text">{t(rig.line.main)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold text-text-muted">Leader</dt>
                    <dd className="text-text">{t(rig.line.leader)}</dd>
                  </div>
                </dl>
              </header>

              <details open={!folded} className="group/tie flex flex-col gap-3">
                <summary className="flex w-fit cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
                  <h2 className="font-serif text-2xl font-normal text-text">How to tie it</h2>
                  <span className="text-sm font-semibold text-primary group-open/tie:hidden">Show steps</span>
                </summary>
                <ol className="mt-3 flex max-w-2xl flex-col gap-2.5 text-text">
                  {rig.tie.map((step, index) => (
                    <li key={step} className="flex gap-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold tabular-nums text-primary-contrast">
                        {index + 1}
                      </span>
                      <span className="leading-relaxed">{t(step)}</span>
                    </li>
                  ))}
                </ol>
              </details>

              <section className="flex flex-col gap-3">
                <h2 className="font-serif text-2xl font-normal text-text">Fishing it</h2>
                <ul className="flex max-w-2xl flex-col gap-2 text-text">
                  {rig.tips.map((tip) => (
                    <li key={tip} className="flex gap-3">
                      <span aria-hidden="true" className="mt-[0.6rem] h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                      <span className="leading-relaxed">{t(tip)}</span>
                    </li>
                  ))}
                </ul>
                {tips.map(({ place, tip, yours }) => (
                  <p
                    key={place}
                    className={`max-w-2xl rounded-md border-l-4 px-3 py-2 text-sm text-text ${yours ? 'border-l-go-text bg-go-bg' : 'border-l-primary bg-primary-tint'}`}
                  >
                    <span className="font-semibold">{PLACE_PHRASE[place]}{yours ? ' (you)' : ''}: </span>
                    {t(tip)}
                  </p>
                ))}
              </section>

              <section className="flex flex-col gap-3">
                <h2 className="font-serif text-2xl font-normal text-text">Knots</h2>
                <ul className="grid max-w-3xl grid-cols-1 gap-3 md:grid-cols-2">
                  {knots.map((knotId) => {
                    const knot = KNOTS[knotId]
                    return (
                      <li key={knotId} className="flex flex-col gap-2 rounded-md border border-border bg-surface p-4">
                        <div className="rounded-md border border-border bg-bg/60 p-1.5">
                          <KnotDiagram id={knotId} className="h-auto w-full" />
                        </div>
                        <h3 className="flex flex-wrap items-center gap-2 font-bold text-text">
                          {knot.name}
                          <KnotLevelBadge level={KNOT_LEVEL[knotId]} />
                        </h3>
                        <p className="text-xs text-text-muted">
                          {knot.use} · {knot.strength}
                        </p>
                        <details open={!folded} className="group/knot">
                        <summary className="w-fit cursor-pointer text-xs font-semibold text-primary group-open/knot:hidden">Show steps</summary>
                        <ol className="flex flex-col gap-1.5 text-sm text-text">
                          {knot.steps.map((step, index) => (
                            <li key={step} className="flex gap-2.5">
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-border text-[0.6875rem] font-bold tabular-nums">
                                {index + 1}
                              </span>
                              <span className="leading-relaxed">{t(step)}</span>
                            </li>
                          ))}
                        </ol>
                        </details>
                      </li>
                    )
                  })}
                </ul>
              </section>

              <nav aria-label="Other rigs" className="flex flex-col gap-2 border-t border-border pt-5">
                <h2 className="section-label">Other rigs</h2>
                <ul className="flex flex-wrap gap-2">
                  {others.map((other) => (
                    <li key={other}>
                      <Link
                        href={rigHref(other)}
                        className="block rounded-full border border-border bg-surface px-3 py-1 text-sm font-semibold text-text no-underline hover:border-primary"
                      >
                        {RIGS[other].name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>
          </div>
        </div>
      </Container>
    </main>
  )
}
