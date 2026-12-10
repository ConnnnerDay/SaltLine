'use client'

import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

type Side = { src: string; label: string }

/**
 * Two fish in one frame, split by a handle: drag it (or arrow-key it)
 * to wipe between them, so the tell-tale spots, stripes and tails can be
 * checked against each other in the same place. The left fish shows on
 * the left of the handle, the right fish on the right.
 */
export function PhotoCompare({ left, right }: { left: Side; right: Side }) {
  const [split, setSplit] = useState(50)
  const boxRef = useRef<HTMLDivElement>(null)
  const sliding = useRef(false)
  const at = (event: PointerEvent) => {
    const box = boxRef.current?.getBoundingClientRect()
    if (!box) return
    setSplit(Math.min(100, Math.max(0, ((event.clientX - box.left) / box.width) * 100)))
  }
  const keys = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 5 : event.key === 'ArrowLeft' ? -5 : 0
    if (!step) return
    event.preventDefault()
    setSplit((value) => Math.min(100, Math.max(0, value + step)))
  }
  return (
    <div
      ref={boxRef}
      className="relative aspect-[16/9] w-full max-w-md cursor-ew-resize select-none overflow-hidden rounded-md bg-bg"
      style={{ touchAction: 'pan-y' }}
      onPointerDown={(event) => {
        sliding.current = true
        ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
        at(event)
      }}
      onPointerMove={(event) => sliding.current && at(event)}
      onPointerUp={() => (sliding.current = false)}
      onPointerCancel={() => (sliding.current = false)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={right.src} alt={right.label} draggable={false} className="absolute inset-0 h-full w-full object-contain" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={left.src}
        alt={left.label}
        draggable={false}
        className="absolute inset-0 h-full w-full object-contain"
        style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
      />
      <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-xs font-semibold text-white">
        {left.label}
      </span>
      <span className="pointer-events-none absolute right-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-xs font-semibold text-white">
        {right.label}
      </span>
      <span className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow" style={{ left: `${split}%` }} />
      <span
        role="slider"
        tabIndex={0}
        aria-label={`Compare ${left.label} and ${right.label}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(split)}
        aria-valuetext={`${Math.round(split)}% ${left.label}`}
        onKeyDown={keys}
        className="absolute top-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-black/60 text-white outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        style={{ left: `${split}%` }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 6l-6 6 6 6M15 6l6 6-6 6" />
        </svg>
      </span>
    </div>
  )
}
