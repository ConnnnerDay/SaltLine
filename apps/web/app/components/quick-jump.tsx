'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useSession } from '@/lib/auth-client'
import { cx } from './ui/cx'

type Item = { href: string; label: string; kind: 'Page' | 'Your spot' | 'Fish' }

const PAGES: Item[] = [
  { href: '/', label: 'Forecast', kind: 'Page' },
  { href: '/saved', label: 'Saved spots', kind: 'Page' },
  { href: '/locations', label: 'Find a spot', kind: 'Page' },
  { href: '/fish', label: 'Fish guide', kind: 'Page' },
  { href: '/log', label: 'My catches', kind: 'Page' },
  { href: '/account', label: 'Account', kind: 'Page' },
  { href: '/preferences', label: 'Fishing profile', kind: 'Page' },
  { href: '/preferences/permits', label: 'Permits & licenses', kind: 'Page' },
  { href: '/account/theme', label: 'Appearance', kind: 'Page' },
  { href: '/account/data', label: 'Your data', kind: 'Page' },
]

const MAX_RESULTS = 8

/** Words in order of how well `label` matches `query`: 0 starts with
 * it, 1 a word starts with it, 2 contains it, null no match. */
function rank(label: string, query: string): number | null {
  const text = label.toLowerCase()
  if (text.startsWith(query)) return 0
  if (text.split(/[\s,(&-]+/).some((word) => word.startsWith(query))) return 1
  return text.includes(query) ? 2 : null
}

/**
 * Keyboards (signed in): Ctrl+K / Cmd+K opens a box to jump straight to a
 * page, one of your saved spots or any fish, without the menus. The
 * header's "Jump to" button opens it too, on wide screens. A native
 * <dialog> gives the focus trap and Escape for free.
 */
export function QuickJump() {
  const { data: session } = useSession()
  const router = useRouter()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [spots, setSpots] = useState<Item[]>([])
  const [fish, setFish] = useState<Item[]>([])
  const signedIn = Boolean(session)

  async function load() {
    // Fresh saved spots each time; the fish list once.
    const [saved, catalogue] = await Promise.all([
      fetch('/api/saved-locations').then((r) => (r.ok ? r.json() : [])).catch(() => []),
      fish.length ? null : fetch('/api/fish-index').then((r) => (r.ok ? r.json() : [])).catch(() => []),
    ])
    setSpots(
      (saved as { location_id: string; name: string; state: string }[]).map((spot) => ({
        href: `/forecast/${encodeURIComponent(spot.location_id)}`,
        label: `${spot.name}, ${spot.state}`,
        kind: 'Your spot',
      })),
    )
    if (catalogue) {
      setFish(
        (catalogue as { id: string; name: string }[]).map((entry) => ({
          href: `/fish/${encodeURIComponent(entry.id)}`,
          label: entry.name,
          kind: 'Fish',
        })),
      )
    }
  }

  function show() {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return
    setQuery('')
    setActive(0)
    dialog.showModal()
    inputRef.current?.focus()
    void load()
  }

  useEffect(() => {
    if (!signedIn) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey) && !event.altKey) {
        event.preventDefault()
        show()
      }
    }
    function handleOpen() {
      show()
    }
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('saltline:quick-jump', handleOpen)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('saltline:quick-jump', handleOpen)
    }
  })

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return [...spots, ...PAGES].slice(0, MAX_RESULTS)
    return [...PAGES, ...spots, ...fish]
      .map((item, order) => ({ item, order, score: rank(item.label, q) }))
      .filter((entry): entry is { item: Item; order: number; score: number } => entry.score !== null)
      .sort((a, b) => a.score - b.score || a.order - b.order)
      .slice(0, MAX_RESULTS)
      .map((entry) => entry.item)
  }, [query, spots, fish])

  function go(item: Item | undefined) {
    if (!item) return
    dialogRef.current?.close()
    router.push(item.href)
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((index) => (results.length ? (index + step + results.length) % results.length : 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      go(results[active])
    }
  }

  if (!signedIn) return null

  return (
    <dialog
      ref={dialogRef}
      aria-label="Jump to"
      // A click on the backdrop (the dialog element itself) closes it.
      onClick={(event) => event.target === dialogRef.current && dialogRef.current?.close()}
      className="mx-auto mt-[12vh] w-[min(36rem,calc(100%-2rem))] rounded-xl border border-border bg-surface p-0 text-text shadow-[0_16px_48px_rgb(0_0_0/45%)] backdrop:bg-black/40"
    >
      <div className="flex flex-col">
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
          aria-autocomplete="list"
          aria-label="Jump to a page, spot or fish"
          placeholder="Jump to a page, your spot or a fish…"
          autoComplete="off"
          className="border-b border-border bg-transparent px-4 py-3.5 text-base text-text placeholder:text-text-muted focus-visible:outline-none"
        />
        <ul id={listId} role="listbox" aria-label="Results" className="max-h-[50vh] overflow-y-auto p-1.5">
          {results.length === 0 ? (
            <li className="px-3 py-3 text-sm text-text-muted">Nothing matches. Try a spot or fish name.</li>
          ) : (
            results.map((item, index) => (
              <li
                key={item.href}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                onMouseMove={() => setActive(index)}
                onClick={() => go(item)}
                className={cx(
                  'flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm',
                  index === active ? 'bg-primary-tint text-primary' : 'text-text',
                )}
              >
                <span className="truncate font-semibold">{item.label}</span>
                <span className={cx('shrink-0 text-xs', index === active ? 'text-primary/80' : 'text-text-muted')}>
                  {item.kind}
                </span>
              </li>
            ))
          )}
        </ul>
        <p className="border-t border-border px-4 py-2 text-xs text-text-muted">
          ↑ ↓ to move · Enter to open · Esc to close
        </p>
      </div>
    </dialog>
  )
}

/** Wide screens: a header button that opens the quick-jump box and shows
 * its shortcut, so the feature can be found without knowing the keys. */
const noSubscribe = () => () => {}

export function QuickJumpButton() {
  const { data: session } = useSession()
  // Macs say ⌘K; the server render (and everyone else) says Ctrl K.
  const mac = useSyncExternalStore(noSubscribe, () => /Mac|iPhone|iPad/.test(navigator.platform), () => false)
  if (!session) return null
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event('saltline:quick-jump'))}
      aria-keyshortcuts="Control+K Meta+K"
      className="hidden items-center gap-2 rounded-md border border-white/20 px-2.5 py-1 text-sm text-white/75 hover:border-white/40 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-header lg:flex"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      Jump to
      <kbd className="rounded border border-white/25 px-1 font-sans text-[0.6875rem]">{mac ? '⌘K' : 'Ctrl K'}</kbd>
    </button>
  )
}
