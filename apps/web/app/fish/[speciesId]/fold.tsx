import { SectionIcon } from '@/app/components/section-icon'
import { cx } from '@/app/components/ui/cx'

/**
 * One section of a fish page, folded to its heading and a one-line gist
 * until tapped: everything stays on the page, but only the Quick take
 * is spelled out up front. A native <details>, so it opens without
 * JavaScript and find-in-page still reaches folded text.
 */
export function Fold({
  title,
  gist,
  open = false,
  className,
  children,
}: {
  title: string
  /** What's inside, in a few words, shown while folded. */
  gist?: React.ReactNode
  open?: boolean
  className?: string
  children: React.ReactNode
}) {
  return (
    <details
      open={open}
      className={cx('group rounded-lg border border-border bg-surface shadow-card', className)}
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-lg px-5 py-4 hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring sm:px-6 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="section-label flex items-center gap-2">
            <SectionIcon title={title} />
            {title}
          </span>
          {gist && <span className="text-sm text-text-muted group-open:hidden">{gist}</span>}
        </span>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="shrink-0 text-text-muted transition-transform group-open:rotate-180"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </summary>
      <div className="flex flex-col gap-4 px-5 pb-5 sm:px-6 sm:pb-6">{children}</div>
    </details>
  )
}
