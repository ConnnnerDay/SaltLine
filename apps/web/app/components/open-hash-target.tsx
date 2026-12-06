'use client'

import { useEffect } from 'react'

/**
 * Opens the folded card a link points at (/fish/bait#bait-sand-fleas):
 * a `:target` inside a closed <details> would otherwise stay hidden.
 * Renders nothing.
 */
export function OpenHashTarget() {
  useEffect(() => {
    const open = () => {
      const id = decodeURIComponent(window.location.hash.slice(1))
      const target = id ? document.getElementById(id) : null
      if (!target) return
      target.querySelectorAll('details').forEach((details) => {
        details.open = true
      })
      target.scrollIntoView({ block: 'start' })
    }
    open()
    window.addEventListener('hashchange', open)
    return () => window.removeEventListener('hashchange', open)
  }, [])
  return null
}
