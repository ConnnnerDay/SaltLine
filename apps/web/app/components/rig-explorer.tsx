'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cx } from './ui/cx'

/** What each part of a rig is for, in the order the line runs. */
const PARTS: { key: string; name: string; what: string }[] = [
  { key: 'line', name: 'Main line', what: 'The line off your reel. Everything else ties onto it.' },
  { key: 'flyline', name: 'Fly line', what: 'A thick, heavy line: on a fly rod you cast the line’s weight, which carries the nearly weightless fly out.' },
  { key: 'slide', name: 'Sinker slide', what: 'The main line runs freely through it, so a fish can pick up the bait without dragging the sinker.' },
  { key: 'sinker', name: 'Sinker', what: 'Weight to get the bait down and keep it there. Go heavier as the current, surf or depth picks up.' },
  { key: 'bead', name: 'Bead', what: 'On a sliding-sinker rig it keeps the sinker off the knot; elsewhere it adds a spot of color.' },
  { key: 'float', name: 'Float', what: 'Holds the bait at a set depth and shows a bite when it dips or runs. A popping cork also clacks and splashes when jerked, which can draw fish in.' },
  { key: 'swivel', name: 'Swivel', what: 'Joins the main line to the leader (or to droppers) and lets them turn, so the line doesn’t twist.' },
  { key: 'crimp', name: 'Crimp', what: 'A metal sleeve squeezed onto heavy mono or wire, where a knot wouldn’t hold.' },
  { key: 'leader', name: 'Leader', what: 'A length of tougher or less visible line before the hook, so teeth, gill plates and rough structure meet it instead of the main line.' },
  { key: 'tippet', name: 'Tippet', what: 'The thinnest, last bit of line before the fly. Replace it as it gets short from changing flies.' },
  { key: 'light', name: 'Light', what: 'A small strobe some deep-water anglers clip above the hooks.' },
  { key: 'hook', name: 'Hook', what: 'Match its size to the bait and the fish’s mouth. A circle hook sets as you reel steadily; don’t jerk it.' },
  { key: 'bait', name: 'Bait or lure', what: 'What the fish eats. How it’s put on the hook is in the steps for this rig.' },
]

/**
 * A rig drawing you can take apart: tap a part in the drawing, or its
 * name under it, and the rest fades back while a line says what that
 * part does. Only parts this drawing has are listed (rig-diagram tags
 * each with `data-part`).
 */
export function RigExplorer({ children }: { children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [present, setPresent] = useState<string[]>([])
  const [focus, setFocus] = useState<string | null>(null)
  useEffect(() => {
    const found = new Set(Array.from(boxRef.current?.querySelectorAll('[data-part]') ?? []).map((el) => el.getAttribute('data-part')))
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading the drawing once it's in the page
    setPresent(PARTS.map((part) => part.key).filter((key) => found.has(key)))
  }, [])
  const info = PARTS.find((part) => part.key === focus)
  return (
    <div className="flex flex-col gap-2">
      <div
        ref={boxRef}
        data-focus={focus ?? undefined}
        className="rig-explore cursor-pointer"
        onClick={(event) => {
          // Line and wire are thin: a tap near a part counts as on it.
          let part = (event.target as Element).closest('[data-part]')?.getAttribute('data-part') ?? null
          if (part === null) {
            // Small hardware: the closest within a fingertip, smallest first
            // when two overlap. (Line and leader have their own wide hit area.)
            let best = { d: 16, area: Infinity }
            for (const el of Array.from(boxRef.current?.querySelectorAll('[data-part]') ?? [])) {
              const key = el.getAttribute('data-part')
              if (key === 'line' || key === 'leader') continue
              const r = el.getBoundingClientRect()
              const dx = Math.max(r.left - event.clientX, 0, event.clientX - r.right)
              const dy = Math.max(r.top - event.clientY, 0, event.clientY - r.bottom)
              const d = Math.hypot(dx, dy)
              const area = r.width * r.height
              if (d < best.d || (d === best.d && area < best.area)) {
                best = { d, area }
                part = key
              }
            }
          }
          setFocus((current) => (part === null || part === current ? null : part))
        }}
      >
        {children}
      </div>
      {present.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Parts of this rig">
            {present.map((key) => {
              const part = PARTS.find((entry) => entry.key === key)!
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={focus === key}
                  onClick={() => setFocus((current) => (current === key ? null : key))}
                  className={cx(
                    'rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                    focus === key ? 'border-primary bg-primary-tint text-text' : 'border-border text-text-muted hover:border-primary',
                  )}
                >
                  {part.name}
                </button>
              )
            })}
          </div>
          <p className="min-h-[2.5rem] text-xs leading-relaxed text-text-muted" aria-live="polite">
            {info ? (
              <>
                <span className="font-semibold text-text">{info.name}: </span>
                {info.what}
              </>
            ) : (
              'Tap a part, in the drawing or here, to see what it does.'
            )}
          </p>
        </div>
      )}
    </div>
  )
}
