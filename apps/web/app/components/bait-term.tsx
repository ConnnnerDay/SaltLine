'use client'

import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { baitInfoFor, splitBaitLine, type BaitInfo } from '@/lib/bait-info'
import { BaitPhotoFigure, BaitPortrait } from './bait-portrait'

/**
 * Tap a bait's name to learn what it is: a pop-up with a photo of it,
 * a plain description, and by kind (lib/bait-info.ts):
 * - natural baits (sand fleas, worms, crabs...): how to catch or gather
 *   your own, then where to buy;
 * - shop baits (cut bait, frozen squid...): where to buy;
 * - lures: just what they are.
 *
 * "Where to buy" opens a map search for bait and tackle shops around the
 * spot being viewed (`BaitSpotProvider`), or around the user when no spot
 * is known. Shops change too often to list ourselves, and the map search
 * is always current. Only the spot's public coordinates go in the link,
 * and nothing is sent until the user taps it.
 */
export type BaitSpot = { name: string; lat: number; lng: number }

const BaitSpotContext = createContext<BaitSpot | null>(null)

export function BaitSpotProvider({ spot, children }: { spot: BaitSpot | null; children: React.ReactNode }) {
  return <BaitSpotContext.Provider value={spot}>{children}</BaitSpotContext.Provider>
}

function shopSearchUrl(spot: BaitSpot | null): string {
  const query = encodeURIComponent('bait and tackle shop')
  if (!spot || !Number.isFinite(spot.lat) || !Number.isFinite(spot.lng)) {
    return `https://www.google.com/maps/search/${query}+near+me`
  }
  return `https://www.google.com/maps/search/${query}/@${spot.lat.toFixed(4)},${spot.lng.toFixed(4)},12z`
}

const TERM =
  'cursor-pointer rounded-sm font-semibold text-text underline decoration-dotted decoration-text-muted underline-offset-[3px] ' +
  'hover:decoration-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring'

/** One bait name as a button that opens its pop-up (plain text when the
 * name isn't a bait we know). */
export function BaitTerm({ name, className }: { name: string; className?: string }) {
  const info = baitInfoFor(name)
  const [open, setOpen] = useState(false)
  if (!info) return <span className={className}>{name}</span>
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={`${TERM} ${className ?? ''}`}>
        {name}
      </button>
      {/* Rendered into <body> only while open: a <dialog> can't sit inside
          the paragraph or label the name is in. */}
      {open && createPortal(<BaitDialog info={info} onClosed={() => setOpen(false)} />, document.body)}
    </>
  )
}

function BaitDialog({ info, onClosed }: { info: BaitInfo; onClosed: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-label={info.name}
      onClose={onClosed}
      // A tap on the backdrop (the dialog element itself) closes it.
      onClick={(event) => {
        if (event.target === event.currentTarget) dialog.current?.close()
      }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] max-h-[85vh] overflow-y-auto overscroll-contain rounded-lg border border-border bg-surface p-0 text-left font-normal text-text shadow-card backdrop:bg-black/60"
    >
      <BaitSheet info={info} onClose={() => dialog.current?.close()} />
    </dialog>
  )
}

export function BaitText({ text, termClassName = 'font-normal' }: { text: string; termClassName?: string }) {
  const parts = splitBaitLine(text)
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 || !baitInfoFor(part) ? (
          <span key={index}>{part}</span>
        ) : (
          <BaitTerm key={index} name={part} className={termClassName} />
        ),
      )}
    </>
  )
}

function BaitSheet({ info, onClose }: { info: BaitInfo; onClose: () => void }) {
  const spot = useContext(BaitSpotContext)
  const kindLabel = {
    natural: 'Catch, gather or buy',
    shop: 'Bait shop',
    lure: 'Lure',
    pantry: 'From the kitchen',
  }[info.kind]
  return (
    <div className="flex flex-col gap-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="section-label text-xs">{kindLabel}</p>
          <h2 className="mt-1 text-xl font-bold text-text">{info.name}</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="rounded-md p-1.5 text-text-muted hover:bg-surface-raised hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      {info.art &&
        (info.art === 'cut' || info.art === 'lure' ? (
          <BaitPortrait art={info.art} className="h-20 w-full" />
        ) : (
          <BaitPhotoFigure art={info.art} name={info.name} className="w-full max-w-sm self-center" />
        ))}
      <p className="text-sm leading-relaxed text-text">{info.what}</p>

      {info.getYourOwn && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-bold text-go-text">Get your own</h3>
          <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm leading-relaxed text-text">
            {info.getYourOwn.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>
      )}
      {info.keep && (
        <p className="text-sm leading-relaxed text-text">
          <span className="font-bold text-text">Keeping it: </span>
          {info.keep}
        </p>
      )}
      {info.rules && (
        <p className="rounded-md border border-marginal-border bg-marginal-bg px-3 py-2 text-sm leading-relaxed text-marginal-text">
          {info.rules}
        </p>
      )}

      {(info.kind === 'natural' || info.kind === 'shop') && (
        <section className="flex flex-col gap-2 border-t border-border pt-4">
          <h3 className="text-sm font-bold text-text">Where to buy</h3>
          <p className="text-sm text-text-muted">
            {info.kind === 'natural'
              ? 'Most bait and tackle shops near the water sell it, live or frozen. Call ahead for live bait.'
              : 'Bait and tackle shops sell it, usually frozen. Many marinas and pier shops do too.'}
          </p>
          <a
            href={shopSearchUrl(spot)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-fit items-center gap-2 rounded-md bg-primary px-3.5 py-2 text-sm font-bold text-primary-contrast no-underline hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" />
              <circle cx="12" cy="9.5" r="2.5" />
            </svg>
            {spot ? `Bait shops near ${spot.name}` : 'Bait shops near you'}
          </a>
        </section>
      )}
    </div>
  )
}
