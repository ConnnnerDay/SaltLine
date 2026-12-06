import { cx } from './ui/cx'

/** Shared styles for the items in the bar under the header (context-bar.tsx). */

/** A link or tab in the bar: underlined when it's where you are. */
export function contextItemClass(active: boolean) {
  return cx(
    'relative block shrink-0 whitespace-nowrap px-2 py-2.5 sm:px-3 text-sm font-semibold no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
    active
      ? 'text-text after:absolute after:inset-x-2 after:bottom-0 sm:after:inset-x-3 after:h-0.5 after:rounded-full after:bg-primary'
      : 'text-text-muted hover:text-text',
  )
}

/** The scrolling row the items sit in. */
export const CONTEXT_ROW_CLASS = 'no-scrollbar flex min-w-0 gap-0.5 overflow-x-auto sm:gap-1'
