'use client'

import { useEffect } from 'react'

/**
 * Keyboards: "/" jumps to the page's search box (the fish guide's search,
 * the spot search), as on many sites. Ignored while typing in a field, or
 * with a modifier held, so it never eats a real slash.
 */
export function SearchShortcut() {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      const box = document.querySelector<HTMLInputElement>('main input[type="search"], main input[role="combobox"]')
      if (!box) return
      event.preventDefault()
      box.focus()
      box.select()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [])
  return null
}
