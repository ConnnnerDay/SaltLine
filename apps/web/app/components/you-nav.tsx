'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { cx } from './ui/cx'

/** The "You" section's pages, in menu order. */
const YOU_PAGES = [
  { href: '/account', label: 'Account', hint: 'Name, sign-in, devices' },
  { href: '/preferences', label: 'Fishing profile', hint: 'How, when and where you fish' },
  { href: '/preferences/permits', label: 'Permits & licenses', hint: 'What you hold' },
  { href: '/account/theme', label: 'Appearance', hint: 'Colors' },
  { href: '/account/data', label: 'Your data', hint: 'Export or delete' },
] as const

const isCurrent = (path: string, href: string) => path === href

/**
 * Moves between the "You" section's pages. Wide screens: a sidebar beside
 * the page, always open. Phones and tablets: a dropdown at the top of the
 * page that names where you are, with the other pages one tap away.
 */
export function YouNav() {
  const path = usePathname() ?? '/account'
  const current = YOU_PAGES.find((page) => isCurrent(path, page.href)) ?? YOU_PAGES[0]
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  // A new page closes the menu.
  const [openedOn, setOpenedOn] = useState(path)
  if (openedOn !== path) {
    setOpenedOn(path)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const links = (
    <ul className="flex flex-col gap-0.5">
      {YOU_PAGES.map((page) => {
        const active = isCurrent(path, page.href)
        return (
          <li key={page.href}>
            <Link
              href={page.href}
              aria-current={active ? 'page' : undefined}
              className={cx(
                'flex flex-col rounded-md px-3 py-2 no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
                active ? 'bg-primary-tint text-primary' : 'text-text hover:bg-surface',
              )}
            >
              <span className="text-sm font-semibold">{page.label}</span>
              <span className={cx('text-xs', active ? 'text-primary/80' : 'text-text-muted')}>{page.hint}</span>
            </Link>
          </li>
        )
      })}
    </ul>
  )

  return (
    <>
      {/* Phones and tablets: a dropdown. */}
      <div ref={containerRef} className="relative px-4 pt-4 sm:px-6 lg:hidden">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="you-menu"
          onClick={() => setOpen((value) => !value)}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 text-left shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring sm:w-80"
        >
          <span className="min-w-0">
            <span className="block text-[0.6875rem] font-semibold uppercase tracking-wider text-text-muted">You</span>
            <span className="block truncate font-semibold text-text">{current.label}</span>
          </span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cx('shrink-0 text-text-muted transition-transform', open && 'rotate-180')}>
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
        {open && (
          <nav
            id="you-menu"
            aria-label="You"
            className="absolute inset-x-4 top-full z-20 mt-2 rounded-lg border border-border bg-surface-raised p-1.5 shadow-[0_8px_28px_rgb(0_0_0/35%)] sm:right-auto sm:left-6 sm:w-80"
          >
            {links}
          </nav>
        )}
      </div>

      {/* Wide screens: a sidebar. */}
      <nav aria-label="You" className="hidden w-60 shrink-0 lg:block">
        <div className="sticky top-20 pt-14">
          <p className="mb-2 px-3 text-[0.6875rem] font-semibold uppercase tracking-wider text-text-muted">You</p>
          {links}
        </div>
      </nav>
    </>
  )
}

/** The shared frame for every "You" page: the nav, then the page. */
export function YouShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[96rem] lg:flex lg:gap-8 lg:px-10">
      <YouNav />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}
