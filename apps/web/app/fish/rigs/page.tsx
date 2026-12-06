import type { Metadata } from 'next'
import Link from 'next/link'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { Container } from '@/app/components/ui'
import { RigDiagram } from '@/app/components/rig-diagram'
import { auth } from '@/lib/auth'
import { KNOTS, RIG_KNOTS } from '@/lib/knots'
import { requestUnits } from '@/lib/request-units'
import { RIG_ORDER, RIGS, rigHref } from '@/lib/rigs'
import { localizeText } from '@/lib/units'

export const metadata: Metadata = { title: 'Rigs & knots' }

/**
 * Rigs & knots: every rig the forecast recommends, each opening its own
 * page with how to tie it, how to fish it and its knots. The forecast's
 * Biting tab (Rigs & tips) shows today's rigs briefly and links here for the how-to,
 * which is the same every day.
 */
export default async function RigsPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect('/login?next=/fish/rigs')
  const units = requestUnits()

  return (
    <main>
      <Container>
        <div className="flex flex-col gap-6 py-10 pb-16 sm:py-14">
          <header>
            <h1 className="page-title">Rigs &amp; knots</h1>
            <p className="mt-3 max-w-2xl text-text-muted">
              Seven rigs cover nearly everything from the beach, the pier and the boat. Tie these and you&apos;re set.
            </p>
          </header>
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {RIG_ORDER.map((id) => {
              const rig = RIGS[id]
              return (
                <li key={id}>
                  <Link
                    href={rigHref(id)}
                    className="group flex h-full flex-col gap-3 rounded-lg border border-border bg-surface p-4 no-underline shadow-card transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                  >
                    <div className="rounded-md border border-border bg-bg/60 p-2">
                      <RigDiagram id={id} className="h-auto w-full" />
                    </div>
                    <h2 className="font-serif text-2xl font-normal text-text group-hover:text-primary">{rig.name}</h2>
                    <p className="text-sm leading-relaxed text-text-muted">{localizeText(rig.summary, units)}</p>
                    <p className="mt-auto text-xs text-text-muted">
                      Knots: {RIG_KNOTS[id].map((knot) => KNOTS[knot].name).join(', ')}
                    </p>
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      </Container>
    </main>
  )
}
