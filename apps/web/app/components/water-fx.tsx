'use client'

import { useEffect } from 'react'

const PRESSABLE = 'button, [role="button"], a[data-press], summary'

/**
 * Site-wide touches of water on the things you press, in one listener:
 *
 * - a drop's rings spread from where a button is pressed;
 * - an option that turns on (aria-pressed / aria-checked) dips and pops
 *   back like a float taking a bite.
 *
 * Nothing under reduced motion. Decorative only: it never holds up or
 * changes the click.
 */
export function WaterFx() {
  useEffect(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')

    function onPointerDown(event: PointerEvent) {
      if (still.matches || event.button !== 0) return
      const target = (event.target as Element | null)?.closest?.(PRESSABLE)
      if (!target || (target as HTMLButtonElement).disabled || target.closest('[data-no-ripple]')) return
      for (let ring = 0; ring < 2; ring++) {
        const el = document.createElement('span')
        el.className = 'drop-ring'
        el.setAttribute('aria-hidden', 'true')
        el.style.left = `${event.clientX}px`
        el.style.top = `${event.clientY}px`
        el.addEventListener('animationend', () => el.remove(), { once: true })
        document.body.appendChild(el)
        // Belt and braces: never leave one behind if the animation is cut off.
        window.setTimeout(() => el.remove(), 1200)
      }
    }

    function onClick(event: MouseEvent) {
      if (still.matches) return
      const target = (event.target as Element | null)?.closest?.('[aria-pressed], [aria-checked], [role="tab"]')
      if (!(target instanceof HTMLElement)) return
      // After React has applied the new state.
      window.requestAnimationFrame(() => {
        const on =
          target.getAttribute('aria-pressed') === 'true' ||
          target.getAttribute('aria-checked') === 'true' ||
          target.getAttribute('aria-selected') === 'true'
        if (!on) return
        target.classList.remove('dunk')
        void target.offsetWidth
        target.classList.add('dunk')
        target.addEventListener('animationend', () => target.classList.remove('dunk'), { once: true })
      })
    }

    document.addEventListener('pointerdown', onPointerDown, { passive: true })
    document.addEventListener('click', onClick)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('click', onClick)
    }
  }, [])
  return null
}
