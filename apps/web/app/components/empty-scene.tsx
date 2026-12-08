/**
 * A small drawn scene for empty states (no catches logged, no saved
 * spots, nothing in My fish): a line dropping into gently moving water,
 * a fish nosing toward the hook. Palette tokens only, so it follows the
 * theme; the waves drift with the weather icons' animation (still under
 * reduced motion). Decorative: the message beside it says what to do.
 */
export function EmptyScene({ className = 'h-24 w-40' }: { className?: string }) {
  return (
    <svg viewBox="0 0 160 96" fill="none" aria-hidden="true" className={className}>
      {/* The line and hook. */}
      <path d="M96 0v52" stroke="var(--color-text-muted)" strokeWidth="1.5" />
      <path
        d="M96 52v8a6 6 0 0 1-12 0v-3l3 2.5"
        stroke="var(--color-text)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Water surface. */}
      <g className="wx-drift" stroke="var(--color-rain)" strokeWidth="2" strokeLinecap="round" opacity="0.8">
        <path d="M4 30c8 0 8-5 16-5s8 5 16 5 8-5 16-5 8 5 16 5 8-5 16-5 8 5 16 5 8-5 16-5 8 5 16 5 8-5 16-5" />
      </g>
      <g className="wx-drift-back" stroke="var(--color-rain)" strokeWidth="1.5" strokeLinecap="round" opacity="0.4">
        <path d="M14 40c8 0 8-4 16-4s8 4 16 4 8-4 16-4 8 4 16 4 8-4 16-4 8 4 16 4 8-4 16-4 8 4 16 4" />
      </g>
      {/* The fish. */}
      <g className="wx-drift">
        <g transform="translate(110 0) scale(-1 1)">
        <path
          d="M30 66c8-10 22-12 34-5l8-6v20l-8-6c-12 7-26 5-34-3z"
          fill="var(--color-primary-tint)"
          stroke="var(--color-primary)"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <circle cx="39" cy="64" r="1.6" fill="var(--color-primary)" />
        </g>
      </g>
      {/* Bubbles. */}
      <g fill="var(--color-rain)" opacity="0.6">
        <circle className="wx-bubble" cx="74" cy="58" r="1.6" />
        <circle className="wx-bubble" style={{ animationDelay: '2.2s' }} cx="70" cy="52" r="1.1" />
      </g>
      {/* Sandy bottom. */}
      <path d="M0 90c20-4 40-4 60 0s40 4 60 0 30-3 40 0" stroke="var(--color-sand)" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}
