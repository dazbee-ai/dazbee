'use client'

// Sticky left navigation for the single-page Settings view: clicking a section smoothly scrolls to
// it, and scrolling through the page highlights whichever section is currently in view.
import { useCallback, useEffect, useRef, useState } from 'react'

import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'

export interface SettingsNavItem {
  id: string
  label: string
}

export function SettingsNav({
  label,
  items,
  initialSection,
}: {
  label: string
  items: readonly SettingsNavItem[]
  /** Section requested by `?tab=` or a redirect; scrolled into view on load. */
  initialSection?: string | undefined
}) {
  const firstId = items[0]?.id ?? 'you'
  const [active, setActive] = useState<string>(initialSection ?? firstId)
  const lockUntilRef = useRef(0)

  const scrollToSection = useCallback((id: string, behavior: ScrollBehavior) => {
    const target = document.getElementById(`settings-${id}`)
    if (!target) return
    setActive(id)
    lockUntilRef.current = performance.now() + (behavior === 'smooth' ? 750 : 120)
    target.scrollIntoView({ behavior, block: 'start' })
    const hash = `#settings-${id}`
    if (window.location.hash !== hash) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`)
    }
  }, [])

  // Deep link support (`#settings-preferences`, `#preferences`, or `?tab=usage`).
  useEffect(() => {
    const rawHash = window.location.hash.replace(/^#/, '').replace(/^settings-/, '')
    const targetId = items.some((item) => item.id === rawHash)
      ? rawHash
      : initialSection && items.some((item) => item.id === initialSection)
        ? initialSection
        : null
    if (!targetId) return
    const frame = requestAnimationFrame(() => scrollToSection(targetId, 'auto'))
    return () => cancelAnimationFrame(frame)
  }, [initialSection, items, scrollToSection])

  // Scrollspy: track which section is closest to the top of the viewport, or the last section at bottom.
  useEffect(() => {
    let raf = 0

    const updateActive = () => {
      raf = 0
      if (performance.now() < lockUntilRef.current) return

      const doc = document.documentElement
      const body = document.body
      const scrollTop = Math.max(window.scrollY, doc.scrollTop, body.scrollTop)
      const viewportHeight = window.innerHeight
      const scrollHeight = Math.max(doc.scrollHeight, body.scrollHeight)

      if (scrollHeight > viewportHeight + 16 && scrollTop + viewportHeight >= scrollHeight - 24) {
        const last = items[items.length - 1]
        if (last) setActive(last.id)
        return
      }

      const triggerY = Math.min(180, viewportHeight * 0.28)
      let current = items[0]?.id ?? 'you'
      for (const item of items) {
        const el = document.getElementById(`settings-${item.id}`)
        if (!el) continue
        if (el.getBoundingClientRect().top <= triggerY) current = item.id
      }
      setActive(current)
    }

    const onScroll = () => {
      if (raf) return
      raf = requestAnimationFrame(updateActive)
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    document.body.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    return () => {
      if (raf) cancelAnimationFrame(raf)
      window.removeEventListener('scroll', onScroll)
      document.body.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [items])

  const handleClick = (id: string) => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    scrollToSection(id, reduced ? 'auto' : 'smooth')
  }

  return (
    <nav
      aria-label={label}
      className="flex gap-1 overflow-x-auto pb-1 md:sticky md:top-10 md:flex-col md:gap-0.5 md:self-start md:overflow-visible md:pb-0"
    >
      {items.map((item) => {
        const current = active === item.id
        return (
          <a
            key={item.id}
            href={`#settings-${item.id}`}
            aria-current={current ? 'location' : undefined}
            data-testid={`settings-tab-${item.id}`}
            onClick={(event) => {
              event.preventDefault()
              handleClick(item.id)
            }}
            className={cn(
              'flex h-10 shrink-0 items-center rounded-row px-3 text-body whitespace-nowrap transition-colors duration-[var(--chrome-fast)]',
              FOCUS_RING,
              current ? 'bg-accent-soft font-semibold text-accent-text' : 'studio-ghost font-medium text-muted',
            )}
          >
            {item.label}
          </a>
        )
      })}
    </nav>
  )
}
