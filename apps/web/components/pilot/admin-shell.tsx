// The admin pages' Studio frame: Dazbee's mark, Admin heading, horizontal pill tabs for Overview, Early
// access and AI, then optional range controls and the page's Studio cards on the dot-grid canvas.
import Link from 'next/link'
import type { ReactNode } from 'react'

import { DazbeeMark } from '@/components/ui/dazbee-mark.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import type { Messages } from '@/lib/i18n/en.ts'

/** An admin page, by what it holds. */
export type AdminPage = 'overview' | 'access' | 'ai'

/** A card on an admin page: a flat Studio surface on the dot-grid backdrop. */
export const CARD = 'flex min-w-0 flex-col gap-4 rounded-[1.25rem] border border-line bg-card p-5'

const WORDMARK = 'dazbee'

/** The admin pages in the order the tabs list them, each with its address on the pilot host. */
const PAGES: { page: AdminPage; href: string }[] = [
  { page: 'overview', href: '/' },
  { page: 'access', href: '/access' },
  { page: 'ai', href: '/ai' },
]

export function AdminShell({
  page,
  t,
  controls,
  children,
}: {
  page: AdminPage
  t: Messages
  title?: string
  /** A line under the title saying what the page is for. */
  lead?: string
  /** What scopes everything under it, such as the days shown. */
  controls?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="studio-hero-bg min-h-dvh text-text">
      <main className="mx-auto flex w-full max-w-[72.5rem] flex-col px-6 pt-9 pb-16 sm:px-10">
        <div className="mb-5 flex items-center gap-2.5 text-[1.0625rem] font-semibold tracking-[-0.02em]">
          <DazbeeMark size={18} />
          <span>{WORDMARK}</span>
        </div>
        <h1 className="text-[2.5rem] leading-[2.875rem] font-medium tracking-[-0.035em]">{t.pilotAdmin.name}</h1>
        <nav aria-label={t.pilotAdmin.nav} className="mt-4">
          <ul className="flex flex-wrap items-center gap-1.5">
            {PAGES.map(({ page: each, href }) => (
              <li key={each}>
                <Link
                  href={href}
                  data-page={each}
                  aria-current={each === page ? 'page' : undefined}
                  className={cn(
                    'inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-body whitespace-nowrap transition-colors duration-[var(--chrome-fast)]',
                    FOCUS_RING,
                    each === page
                      ? 'bg-surface font-medium text-text'
                      : 'text-muted hovered:bg-hover hovered:text-text',
                  )}
                >
                  {t.pilotAdmin.pages[each]}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="mt-5.5 flex flex-col gap-4">
          {controls}
          {children}
        </div>
      </main>
    </div>
  )
}
