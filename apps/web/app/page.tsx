import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { auth } from '@/lib/auth'
import { homeLocationId, needsProfileSetup } from '@/lib/home-location'
import { Suspense } from 'react'
import { Button, Container } from './components/ui'
import { LiveSpotPreview } from './components/live-spot-preview'

/**
 * Landing page: a deep-ocean hero asking the one question people come
 * with, in the serif, then what the forecast gives you in plain words. No fabricated
 * verdict badges on the "Popular spots" links below -- showing a
 * plausible-looking Good/Marginal status without a real, current
 * forecast behind it would be exactly the kind of invented data this
 * product's own Integrity rule (docs/product-definition.md) argues
 * against; these are plain links to real curated locations.
 *
 * Signed-in visitors never see this marketing page: like the original
 * app, "/" is their dashboard -- their home spot's forecast
 * (`homeLocationId`), or search when they haven't picked one yet.
 */
/** What the forecast tells you, in plain words (no icon cards). */
const FEATURES = [
  {
    title: 'The score',
    body: 'Out of 100, with every point explained: the wind against your stretch of shore, surf height, water temperature for what’s in season, the moon and the tide.',
  },
  {
    title: 'The window',
    body: 'The couple of hours most likely to produce, worked out from tide turns, low light and feeding times.',
  },
  {
    title: 'The fish',
    body: 'What’s in season at today’s water temperature, the rig and bait for each, and whether you’re allowed to keep one.',
  },
]

const POPULAR_SPOTS = [
  { id: 'wrightsville-beach-nc', label: 'Wrightsville Beach, NC' },
  { id: 'cocoa-beach-fl', label: 'Cocoa Beach / Port Canaveral, FL' },
]

export default async function Home() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (session) {
    if (await needsProfileSetup(session.user.id)) redirect('/onboarding')
    const home = await homeLocationId(session.user.id)
    redirect(home ? `/forecast/${encodeURIComponent(home)}` : '/locations')
  }

  return (
    <main>
      <section className="ocean-hero relative overflow-hidden px-4 pb-24 pt-12 sm:pb-28 sm:pt-20">
        <div className="mx-auto grid max-w-5xl items-center gap-10 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          <h1 className="flex flex-col gap-3">
            <span className="text-sm font-bold uppercase tracking-[0.2em] text-[#ff7d5c]">Saltline</span>
            <span className="max-w-3xl font-serif text-5xl font-normal leading-[0.95] text-white sm:text-7xl">
              Is it worth going <span className="italic text-[#4fd1b9]">today?</span>
            </span>
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-white/75">
            Saltline checks the tide, wind, surf and water temperature at your beach or pier and gives it to you
            straight: how good today is, the best hours to be there, and what&apos;s biting.
          </p>
          <div className="flex w-full max-w-md flex-col gap-3 sm:flex-row">
            {/* Search and forecasts need an account (product-definition.md);
                "Find your spot" used to bounce here straight to a login form. */}
            <Button variant="primary" href="/register?next=/locations" className="sm:flex-1">
              Create free account
            </Button>
            <Button
              variant="secondary"
              href="/login?next=/locations"
              className="border-white/20 bg-white/10 text-white hover:border-white/40 sm:flex-1"
            >
              Log in
            </Button>
          </div>
        </div>
        {/* Today's real forecast for a public spot, streamed in so the
            hero never waits on the API. */}
        <Suspense fallback={null}>
          <LiveSpotPreview locationId={POPULAR_SPOTS[0].id} label={POPULAR_SPOTS[0].label} />
        </Suspense>
        </div>
        {/* A line of surf along the bottom of the hero. */}
        <svg
          aria-hidden="true"
          viewBox="0 0 1200 80"
          preserveAspectRatio="none"
          className="absolute inset-x-0 bottom-0 h-16 w-full text-[#4fd1b9]/30 sm:h-20"
        >
          <path d="M0 50 C 100 20, 200 20, 300 45 S 500 70, 600 45 S 800 15, 900 40 S 1100 70, 1200 42" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M0 64 C 120 44, 240 44, 360 60 S 600 80, 720 60 S 960 40, 1080 58 L1200 56 L1200 80 L0 80 Z" fill="var(--color-bg)" />
        </svg>
      </section>

      <Container>
        <section aria-labelledby="what-you-get" className="mx-auto max-w-5xl py-12">
          <h2 id="what-you-get" className="font-serif text-3xl font-normal tracking-normal text-text sm:text-4xl">What you get for your spot</h2>
          <dl className="mt-6 grid gap-x-10 gap-y-6 border-t border-border pt-6 sm:grid-cols-3">
            {FEATURES.map((feature, index) => (
              <div key={feature.title} className="flex flex-col gap-1.5">
                <dt className="flex items-baseline gap-2 font-bold text-text">
                  <span className="font-serif text-2xl font-normal text-accent">{index + 1}</span>
                  {feature.title}
                </dt>
                <dd className="leading-relaxed text-text-muted">{feature.body}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-8 text-sm text-text-muted">
            Straight from NOAA tide stations, NDBC buoys and the National Weather Service. When a source is down, the
            forecast says so instead of guessing.
          </p>
        </section>
      </Container>

      <Container>
        <section aria-labelledby="popular-spots-heading" className="mx-auto flex max-w-5xl flex-col gap-3 pb-16">
          <h2 id="popular-spots-heading" className="section-label">
            Try it on a real beach first
          </h2>
          <p className="-mt-1 text-sm text-text-muted">Today&apos;s forecast for these is open to everyone.</p>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {POPULAR_SPOTS.map((spot) => (
              <a
                key={spot.id}
                href={`/share/${spot.id}`}
                className="flex items-center justify-between rounded-lg border border-border bg-surface px-4 py-3.5 text-text no-underline shadow-card transition-colors hover:border-primary"
              >
                <span className="flex items-center gap-2 font-semibold">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="text-primary">
                    <circle cx="12" cy="10" r="3" />
                    <path d="M12 2a8 8 0 0 0-8 8c0 5.4 7.1 11.5 7.4 11.8a1 1 0 0 0 1.2 0C12.9 21.5 20 15.4 20 10a8 8 0 0 0-8-8z" />
                  </svg>
                  {spot.label}
                </span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-text-muted" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 6 L15 12 L9 18" />
                </svg>
              </a>
            ))}
          </div>
        </section>
      </Container>
    </main>
  )
}
