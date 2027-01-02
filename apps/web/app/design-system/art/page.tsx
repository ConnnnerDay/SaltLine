import type { Metadata } from 'next'
import { BAIT_ART_STEPS, BaitArt } from '@/app/components/bait-art'
import { HandleArt, MeasureArt, SinkerIcon } from '@/app/components/how-art'
import { KnotDiagram } from '@/app/components/knot-diagram'
import { RigDiagram } from '@/app/components/rig-diagram'
import { WeatherIcon } from '@/app/components/weather-icon'
import { KNOTS, type KnotId } from '@/lib/knots'
import { RIGS, type RigId } from '@/lib/rigs'

export const metadata: Metadata = { title: 'Art gallery', robots: { index: false } }

const SKIES = ['clear', 'partly', 'cloudy', 'rain', 'storm', 'fog', 'snow', 'wind', 'unknown']

/** Every drawing the site makes itself, in one place, to check them
 * side by side in each theme. */
export default function ArtGallery() {
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-10 px-6 py-10">
      <section id="weather" className="flex flex-col gap-4">
        <h2 className="font-serif text-2xl text-text">Weather</h2>
        <div className="flex flex-wrap gap-6 rounded-lg border border-border bg-surface p-6">
          {SKIES.map((sky) => (
            <figure key={sky} className="flex flex-col items-center gap-2 text-xs text-text-muted">
              <WeatherIcon sky={sky} className="h-24 w-24" />
              <WeatherIcon sky={sky} className="h-10 w-10" />
              {sky}
            </figure>
          ))}
          <figure className="flex flex-col items-center gap-2 text-xs text-text-muted">
            <WeatherIcon sky="clear" night className="h-24 w-24" />
            <WeatherIcon sky="clear" night className="h-10 w-10" />
            clear night
          </figure>
        </div>
      </section>
      <section id="rigs" className="flex flex-col gap-4">
        <h2 className="font-serif text-2xl text-text">Rigs</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(Object.keys(RIGS) as RigId[]).map((id) => (
            <figure key={id} className="rounded-lg border border-border bg-surface p-3 text-xs text-text-muted">
              <RigDiagram id={id} className="h-auto w-full" />
              {id}
            </figure>
          ))}
        </div>
      </section>
      <section id="knots" className="flex flex-col gap-4">
        <h2 className="font-serif text-2xl text-text">Knots</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(Object.keys(KNOTS) as KnotId[]).map((id) => (
            <figure key={id} className="rounded-lg border border-border bg-surface p-3 text-xs text-text-muted">
              <KnotDiagram id={id} className="h-auto w-full" />
              {id}
            </figure>
          ))}
        </div>
      </section>
      <section id="hookit" className="flex flex-col gap-4">
        <h2 className="font-serif text-2xl text-text">How to hook it</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {BAIT_ART_STEPS.flatMap(([id, steps]) =>
            Array.from({ length: steps }, (_, step) => (
              <figure key={`${id}-${step}`} className="overflow-hidden rounded-lg border border-border bg-surface-raised text-xs text-text-muted">
                <BaitArt id={id} step={step} label={`${id} step ${step + 1}`} />
                <figcaption className="px-2 py-1">
                  {id} {step + 1}
                </figcaption>
              </figure>
            )),
          )}
        </div>
      </section>
      <section id="howart" className="flex flex-col gap-4">
        <h2 className="font-serif text-2xl text-text">Measuring, handling, sinkers</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {(['TL', 'FL', 'LJFL', 'CFL', 'CL', 'CW', 'mantle'] as const).map((measure) => (
            <figure key={measure} className="overflow-hidden rounded-lg border border-border bg-surface-raised text-xs text-text-muted">
              <MeasureArt measure={measure} />
              <figcaption className="px-2 py-1">{measure}</figcaption>
            </figure>
          ))}
          {(['shuffle', 'descend', 'towel', 'snip', 'pliers'] as const).map((id) => (
            <figure key={id} className="overflow-hidden rounded-lg border border-border bg-surface-raised text-xs text-text-muted">
              <HandleArt id={id} />
              <figcaption className="px-2 py-1">{id}</figcaption>
            </figure>
          ))}
          <div className="flex gap-2">
            {['pyramid', 'sputnik', 'bank', 'egg', 'split shot'].map((kind) => (
              <SinkerIcon key={kind} kind={kind} className="h-12 w-12" />
            ))}
          </div>
        </div>
      </section>
    </main>
  )
}
