'use client'

import Link from 'next/link'
import { rigAnchor, type RigId } from '@/lib/rigs'

/**
 * A rig's name on a "What's biting" card. Tapping it opens that rig's
 * folded entry in "Rigs & tips" (same tab) and scrolls to it, so the
 * card stays short but nothing is lost. If the entry isn't on screen
 * (the user moved or hid that section, or it's a lure rig they've
 * hidden), it goes to the rig's own page instead.
 */
export function RigJump({ id, name, href }: { id: RigId; name: string; href: string }) {
  return (
    <Link
      href={href}
      onClick={(event) => {
        const entry = document.getElementById(rigAnchor(id))
        // Not in the open tab (moved or hidden by the user): the rig page.
        if (!(entry instanceof HTMLDetailsElement) || entry.closest('[hidden], .hidden')) return
        event.preventDefault()
        // Unfold it and anything folded around it ("Rigs & tips", a
        // section the user folded).
        for (let node: Element | null = entry; node; node = node.parentElement?.closest('details') ?? null) {
          if (node instanceof HTMLDetailsElement) node.open = true
        }
        entry.scrollIntoView({ behavior: 'smooth', block: 'start' })
        entry.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true })
      }}
      className="font-semibold text-primary no-underline hover:underline"
    >
      {name}
    </Link>
  )
}
