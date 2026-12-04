'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useSession } from '@/lib/auth-client'
import { cx } from './ui/cx'

/**
 * Navigation for signed-in users, grouped into sections of related pages:
 *
 * - Forecast: today's call (/, /forecast/*)
 * - Spots: the ones you saved first, then finding a new one (/saved,
 *   /locations)
 * - Fish: the fish guide (/fish)
 * - Catch log: logging catches and your patterns (/log), a top-level
 *   section because it's one of the main things people come to do
 * - Account: the account menu in the header (/account, /preferences --
 *   shown as "Fishing profile"; the setup wizard is linked from there)
 *
 * The first four are header links on wider screens (`MainNavLinks`) and
 * an app-style bottom tab bar on phones (`MobileTabBar`). Account is the
 * header's account menu on wide screens and a fifth "You" tab on phones,
 * where the top corner is out of thumb reach. A section with more than one page gets
 * a row of tabs under the header (`SectionTabs`). Anonymous visitors get
 * none of this -- the header's "Log in / Sign up" is their navigation.
 */

type SubPage = { href: string; label: string; isActive: (path: string) => boolean }

/** The pages inside each multi-page section, in tab order. */
const SECTION_PAGES: SubPage[][] = [
  [
    { href: '/saved', label: 'Saved spots', isActive: (path) => path.startsWith('/saved') },
    { href: '/locations', label: 'Find a spot', isActive: (path) => path.startsWith('/locations') },
  ],
  [
    { href: '/account', label: 'Account', isActive: (path) => path.startsWith('/account') },
    { href: '/preferences', label: 'Fishing profile', isActive: (path) => path.startsWith('/preferences') },
  ],
]

type NavItem = {
  href: string
  label: string
  /** The tab bar's label, where the full one won't fit. */
  short?: string
  isActive: (path: string) => boolean
  icon: React.ReactNode
}

const NAV_ITEMS: NavItem[] = [
  {
    href: '/',
    label: 'Forecast',
    isActive: (path) => path === '/' || path.startsWith('/forecast'),
    icon: (
      <>
        <path d="M2 12c2-2 4-2 6 0s4 2 6 0 4-2 6 0" />
        <path d="M2 17c2-2 4-2 6 0s4 2 6 0 4-2 6 0" />
        <circle cx="12" cy="6" r="2.5" />
      </>
    ),
  },
  {
    href: '/saved',
    label: 'Spots',
    isActive: (path) => path.startsWith('/locations') || path.startsWith('/saved'),
    icon: (
      <>
        <path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z" />
        <circle cx="12" cy="10" r="2.4" />
      </>
    ),
  },
  {
    href: '/fish',
    label: 'Fish',
    isActive: (path) => path.startsWith('/fish'),
    icon: (
      <>
        <path d="M3 12c3.5-4.5 9.5-6 15-2.5L21 7v10l-3-2.5C12.5 18 6.5 16.5 3 12z" />
        <circle cx="8.5" cy="11" r="0.9" fill="currentColor" />
      </>
    ),
  },
  {
    href: '/log',
    label: 'Catch log',
    short: 'Log',
    isActive: (path) => path.startsWith('/log'),
    icon: (
      <>
        <rect x="5" y="3" width="14" height="18" rx="2" />
        <path d="M9 8h6M9 12h6M9 16h3" />
      </>
    ),
  },
]

/** Phones only: the account, in thumb reach. Wide screens keep it as the
 * header's account menu. */
const YOU_TAB: NavItem = {
  href: '/account',
  label: 'You',
  isActive: (path) => path.startsWith('/account') || path.startsWith('/preferences'),
  icon: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20a8 8 0 0 1 16 0" />
    </>
  ),
}

function NavIcon({ children }: { children: React.ReactNode }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

/** Header links (sm and up). Signed out, the plain "Find your spot". */
export function MainNavLinks() {
  const path = usePathname() ?? '/'
  const { data: session, isPending, error } = useSession()
  // A failed session check (network, 429) isn't "signed out": show
  // nothing rather than a Log in link to someone who is signed in.
  if (isPending || error) return null

  const linkClass =
    'relative whitespace-nowrap rounded-sm py-1 text-sm font-semibold no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-header'

  if (!session) {
    return (
      <Link href="/locations" className={cx(linkClass, 'hidden text-white/85 hover:text-white sm:inline')}>
        Find your spot
      </Link>
    )
  }

  return (
    <nav aria-label="Main" className="hidden items-center gap-5 sm:flex">
      {NAV_ITEMS.map((item) => {
        const active = item.isActive(path)
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={cx(
              linkClass,
              active ? 'text-white' : 'text-white/70 hover:text-white',
              // The active underline sits on the header's bottom edge.
              active &&
                'after:absolute after:inset-x-0 after:-bottom-[15px] after:h-[3px] after:rounded-full after:bg-white',
            )}
          >
            {item.label}
          </Link>
        )
      })}
    </nav>
  )
}

/** Fixed bottom tab bar on phones (signed in only), plus a spacer so
 * page content never hides behind it. */
export function MobileTabBar() {
  const path = usePathname() ?? '/'
  const { data: session, isPending, error } = useSession()
  if (isPending || error || !session) return null
  // The setup wizard is a focused flow; no tab bar there.
  if (path.startsWith('/onboarding')) return null

  return (
    <>
      <div aria-hidden="true" className="h-[calc(4rem+env(safe-area-inset-bottom))] sm:hidden" />
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-header-border bg-header/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md sm:hidden"
      >
        <ul className="mx-auto flex h-16 max-w-md items-stretch">
          {[...NAV_ITEMS, YOU_TAB].map((item) => {
            const active = item.isActive(path)
            return (
              <li key={item.href} className="flex-1">
                <Link
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  // Tapping the tab you're on goes back to its top, as in
                  // phone apps -- the quick way out of a long list.
                  onClick={(event) => {
                    if (active && path === item.href) {
                      event.preventDefault()
                      window.scrollTo({ top: 0, behavior: 'smooth' })
                    }
                  }}
                  className={cx(
                    'flex h-full flex-col items-center justify-center gap-0.5 text-[0.6875rem] font-semibold no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring',
                    // White on the header's dark bar in every theme: the
                    // theme's primary color was too close to some bars.
                    active ? 'text-white' : 'text-white/60 hover:text-white',
                  )}
                >
                  {/* The current section's icon sits in a pill. */}
                  <span className={cx('flex h-7 w-12 items-center justify-center rounded-full', active && 'bg-white/20')}>
                    <NavIcon>{item.icon}</NavIcon>
                  </span>
                  {item.short ?? item.label}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
    </>
  )
}

/** Tabs for the pages inside the current section (Spots or Account),
 * under the header. Nothing on single-page sections. */
export function SectionTabs() {
  const path = usePathname() ?? '/'
  const { data: session, isPending, error } = useSession()
  if (isPending || error || !session) return null
  const pages = SECTION_PAGES.find((section) => section.some((page) => page.isActive(path)))
  if (!pages) return null

  return (
    <nav aria-label="Section" className="border-b border-border bg-surface/60">
      <ul className="mx-auto flex w-full max-w-[96rem] gap-1 overflow-x-auto px-4 sm:px-6 lg:px-10">
        {pages.map((page) => {
          const active = page.isActive(path)
          return (
            <li key={page.href}>
              <Link
                href={page.href}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'relative block whitespace-nowrap px-3 py-2.5 text-sm font-semibold no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
                  active
                    ? 'text-text after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary'
                    : 'text-text-muted hover:text-text',
                )}
              >
                {page.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
