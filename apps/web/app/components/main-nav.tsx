'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { ContextBar, ContextTitle } from './context-bar'
import { CONTEXT_ROW_CLASS, contextItemClass } from './context-bar-style'
import { useSession } from '@/lib/auth-client'
import { cx } from './ui/cx'

/**
 * Navigation for signed-in users, grouped into sections of related pages:
 *
 * - Forecast: today's call (/, /forecast/*)
 * - Spots: the ones you saved first, then finding a new one (/saved,
 *   /locations)
 * - Guide: reference that doesn't change day to day, the fish guide
 *   (/fish) and rigs & knots (/fish/rigs). Called "Guide", not "Fish",
 *   so it isn't confused with the forecast's "Biting" tab (what's biting
 *   at this spot today) or with your own catches.
 * - My catches: logging catches and your patterns (/log), a top-level
 *   section because it's one of the main things people come to do
 * - You: account, fishing profile, permits, appearance and your data
 *   (/account/*, /preferences/*)
 *
 * The first four are header links on wider screens (`MainNavLinks`) and
 * an app-style bottom tab bar on phones (`MobileTabBar`). Account is the
 * header's account menu on wide screens and a fifth "You" tab on phones,
 * where the top corner is out of thumb reach. A section with more than
 * one page gets the bar under the header (`SectionTabs`, context-bar.tsx),
 * the same bar the forecast uses for its spot and its tabs. Anonymous visitors get
 * none of this -- the header's "Log in / Sign up" is their navigation.
 */

type SubPage = {
  href: string
  label: string
  /** Phones, so the whole row fits without scrolling. */
  short?: string
  hint?: string
  isActive: (path: string) => boolean
}

/** The pages inside each multi-page section, in bar order. The forecast's
 * own parts (Today, Conditions, ...) are tabs in its bar instead
 * (location-bar.tsx). */
const SECTIONS: { title: string; pages: SubPage[] }[] = [
  {
    title: 'Spots',
    pages: [
      { href: '/saved', label: 'Saved spots', isActive: (path) => path.startsWith('/saved') },
      { href: '/locations', label: 'Find a spot', isActive: (path) => path.startsWith('/locations') },
    ],
  },
  {
    title: 'Guide',
    pages: [
      {
        href: '/fish',
        label: 'Fish guide',
        isActive: (path) => path.startsWith('/fish') && !path.startsWith('/fish/rigs') && !path.startsWith('/fish/bait'),
      },
      { href: '/fish/rigs', label: 'Rigs & knots', isActive: (path) => path.startsWith('/fish/rigs') },
      { href: '/fish/bait', label: 'Bait', hint: 'Catch your own', isActive: (path) => path.startsWith('/fish/bait') },
    ],
  },
  {
    title: 'You',
    pages: [
      { href: '/account', label: 'Account', hint: 'Name, sign-in, devices', isActive: (path) => path === '/account' },
      { href: '/preferences', label: 'Fishing profile', short: 'Profile', hint: 'How, when and where you fish', isActive: (path) => path === '/preferences' },
      { href: '/preferences/permits', label: 'Permits & licenses', short: 'Permits', hint: 'What you hold', isActive: (path) => path === '/preferences/permits' },
      { href: '/account/theme', label: 'Appearance', short: 'Theme', hint: 'Colors', isActive: (path) => path === '/account/theme' },
      { href: '/account/data', label: 'Your data', short: 'Data', hint: 'Export or delete', isActive: (path) => path === '/account/data' },
    ],
  },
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
    label: 'Guide',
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
    label: 'My catches',
    short: 'Catches',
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

/** The bar under the header for a section with several pages (Spots,
 * You), in the same bar the forecast uses for its spot and tabs
 * (context-bar.tsx). Nothing on single-page sections. */
export function SectionTabs() {
  const path = usePathname() ?? '/'
  const { data: session, isPending, error } = useSession()
  const listRef = useRef<HTMLUListElement>(null)
  // A row wider than the screen: keep the current page in view.
  useEffect(() => {
    const row = listRef.current
    const current = row?.querySelector<HTMLElement>('[aria-current="page"]')
    if (row && current && row.scrollWidth > row.clientWidth) {
      row.scrollLeft = current.offsetLeft - row.offsetLeft - (row.clientWidth - current.offsetWidth) / 2
    }
  }, [path, session])
  if (isPending || error || !session) return null
  const section = SECTIONS.find((candidate) => candidate.pages.some((page) => page.isActive(path)))
  if (!section) return null

  return (
    <ContextBar
      title={<ContextTitle>{section.title}</ContextTitle>}
      // Phones: the bottom bar already says which section this is.
      titleOnPhone={false}
      nav={
        <nav aria-label={section.title}>
          <ul ref={listRef} className={CONTEXT_ROW_CLASS}>
            {section.pages.map((page) => {
              const active = page.isActive(path)
              return (
                <li key={page.href} className="shrink-0">
                  <Link
                    href={page.href}
                    title={page.hint}
                    aria-label={page.short ? page.label : undefined}
                    aria-current={active ? 'page' : undefined}
                    className={contextItemClass(active)}
                  >
                    {page.short ? (
                      <>
                        <span className="sm:hidden">{page.short}</span>
                        <span className="hidden sm:inline">{page.label}</span>
                      </>
                    ) : (
                      page.label
                    )}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>
      }
    />
  )
}
