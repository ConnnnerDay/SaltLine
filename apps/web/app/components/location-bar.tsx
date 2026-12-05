import Link from 'next/link'
import { ContextBar } from './context-bar'
import { SpotSwitcher, type SwitcherSpot } from './spot-switcher'

/** Where the forecast's tabs render into the bar (forecast-tabs.tsx). */
export const FORECAST_NAV_ID = 'forecast-nav'

/**
 * The forecast's bar under the header: the spot (a switcher, signed in)
 * and the forecast's tabs, in the same bar every section uses
 * (context-bar.tsx). Shared by forecast-page-body.tsx and
 * forecast-loading-body.tsx (pass `label={null}` for the loading
 * skeleton's placeholder).
 */
export function LocationBar({
  backHref,
  backLabel,
  label,
  switcher,
  actions,
  tabs = false,
}: {
  /** Only on pages with no other navigation (the public share page):
   * signed in, the main nav already covers it, and a bare arrow left
   * people unsure where it went. */
  backHref?: string
  backLabel?: string
  label: string | null
  /** Signed in: the name opens a switcher of these spots. */
  switcher?: { currentId: string; spots: SwitcherSpot[] }
  /** Spot actions on the right (signed in: save this spot). */
  actions?: React.ReactNode
  /** Leave room for the forecast's tabs (there's a forecast to show). */
  tabs?: boolean
}) {
  return (
    <ContextBar
      title={
        <>
          {backHref && (
            <Link
              href={backHref}
              aria-label={backLabel}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border text-text-muted no-underline hover:border-primary hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 5 L8 12 L15 19" />
              </svg>
            </Link>
          )}
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="shrink-0 text-primary">
            <circle cx="12" cy="10" r="3" />
            <path d="M12 2a8 8 0 0 0-8 8c0 5.4 7.1 11.5 7.4 11.8a1 1 0 0 0 1.2 0C12.9 21.5 20 15.4 20 10a8 8 0 0 0-8-8z" />
          </svg>
          {label === null ? (
            <div aria-hidden="true" className="h-4 w-48 animate-pulse rounded bg-border" />
          ) : switcher ? (
            <SpotSwitcher label={label} currentId={switcher.currentId} spots={switcher.spots} />
          ) : (
            <h1 className="truncate text-base font-bold tracking-tight text-text">{label}</h1>
          )}
        </>
      }
      // Held open on the server so the tabs don't push the page down
      // when they arrive.
      nav={tabs ? <div id={FORECAST_NAV_ID} className="min-h-10" /> : undefined}
      actions={actions}
    />
  )
}
