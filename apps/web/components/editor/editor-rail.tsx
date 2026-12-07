'use client'

// The editor's rail on a tablet or desktop, as mocks/06-editor draws it: the Dazbee mark, the brand's tile, one button
// for each panel of the left panel (Layers, Assets, Brand, Pages and Versions), lit while its panel is open, and the
// account at the foot. Each button opens its panel, or closes it when it is the one open. On a phone the tab bar
// holds these buttons instead.
import Link from 'next/link'
import type { ReactNode } from 'react'

import { DazbeeMark } from '@/components/ui/dazbee-mark.tsx'
import { ClockIcon, FilesIcon, type Icon, ImagesIcon, PaletteIcon, StackIcon } from '@/components/ui/icons.tsx'
import { Tooltip, withShortcut } from '@/components/ui/tooltip.tsx'
import { brandBadge } from '@/lib/brand-badge.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { initialsOf } from '@/lib/initials.ts'
import { keyOf } from '@/lib/shortcut-keys.ts'

import { type Flyout, toggleFlyout } from './edit-store.ts'

/** Each panel's button: its icon, and the action whose key opens it too, which its tooltip shows. */
const PANELS: { id: Flyout; icon: Icon; shortcut?: 'assets' }[] = [
  { id: 'layers', icon: StackIcon },
  { id: 'assets', icon: ImagesIcon, shortcut: 'assets' },
  { id: 'brand', icon: PaletteIcon },
  { id: 'pages', icon: FilesIcon },
  { id: 'versions', icon: ClockIcon },
]

export function EditorRail({
  workspaceId,
  brandId,
  brandName,
  flyout,
  rtl,
  account,
}: {
  workspaceId: string
  brandId: string
  brandName: string
  flyout: Flyout | null
  rtl: boolean
  account?: ReactNode
}) {
  const t = useMessages()
  const homeHref = brandPath(workspaceId, brandId)
  const swatch = brandBadge(brandId)
  const initial = brandName.trim().charAt(0).toUpperCase() || initialsOf(brandName)
  const tipSide = rtl ? 'left' : 'right'
  const labelOf = (id: Flyout) =>
    id === 'pages' ? t.editor.pages.title : id === 'versions' ? t.editor.versions.shortTitle : t.editor[id]

  return (
    <nav
      aria-label={t.editor.tools}
      data-testid="editor-rail"
      className="z-20 flex h-full w-21 shrink-0 flex-col items-center gap-1 border-e border-side-edge bg-side py-3.5 text-text max-sm:hidden"
    >
      <Link
        href={homeHref}
        aria-label={t.library.home}
        title={t.library.home}
        className="studio-ghost grid h-11 w-13 shrink-0 place-items-center rounded-xl"
      >
        <DazbeeMark size={22} />
      </Link>

      <Link
        href={homeHref}
        aria-label={brandName}
        title={brandName}
        className="studio-btn mt-2.5 mb-3.5 grid size-11 shrink-0 place-items-center rounded-xl text-[0.9375rem] font-bold"
        style={{ backgroundColor: swatch.bg, color: swatch.fg }}
      >
        {initial}
      </Link>

      {PANELS.map(({ id, icon: Glyph, shortcut }) => {
        const active = flyout === id
        const label = labelOf(id)
        return (
          <Tooltip key={id} label={shortcut ? withShortcut(label, keyOf(shortcut)) : label} side={tipSide}>
            <button
              type="button"
              aria-label={label}
              aria-expanded={active}
              aria-controls="editor-flyout"
              data-panel={id}
              data-testid={`rail-${id}`}
              onClick={() => toggleFlyout(id, false)}
              className={cn(
                'flex h-15 w-17 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-[0.875rem]',
                active ? 'bg-accent-soft text-accent-text' : 'studio-ghost text-muted',
              )}
            >
              <Glyph size={20} aria-hidden />
              <span className="max-w-16 truncate text-[0.6875rem] leading-none font-medium">{label}</span>
            </button>
          </Tooltip>
        )
      })}

      <div className="flex-1" />

      {account && <div className="mt-1.5 flex shrink-0 items-center justify-center">{account}</div>}
    </nav>
  )
}
