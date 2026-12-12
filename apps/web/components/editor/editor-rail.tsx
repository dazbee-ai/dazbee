'use client'

// The editor's rail: a Home link at the top, one button for each panel of the left sidebar
// (Layers, Assets, Brand, Pages and Versions), lit while its panel is open, and the account at the foot.
// Each button opens its panel, or closes it when it is the one open.
import Link from 'next/link'
import type { ReactNode } from 'react'

import {
  ClockIcon,
  FilesIcon,
  HouseIcon,
  type Icon,
  ImagesIcon,
  PaletteIcon,
  StackIcon,
} from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Tooltip, withShortcut } from '@/components/ui/tooltip.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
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
  flyout,
  rtl,
  account,
}: {
  workspaceId: string
  brandId: string
  flyout: Flyout | null
  rtl: boolean
  account?: ReactNode
}) {
  const t = useMessages()
  const homeHref = brandPath(workspaceId, brandId)
  const tipSide = rtl ? 'left' : 'right'
  const labelOf = (id: Flyout) =>
    id === 'pages' ? t.editor.pages.title : id === 'versions' ? t.editor.versions.shortTitle : t.editor[id]

  return (
    <nav
      aria-label={t.editor.tools}
      data-testid="editor-rail"
      className="z-20 flex h-full w-21 shrink-0 flex-col items-center gap-1 border-e border-side-edge bg-side py-3.5 text-text"
    >
      <Tooltip label={t.library.home} side={tipSide}>
        <Link
          href={homeHref}
          aria-label={t.library.home}
          data-testid="rail-home"
          className={cn(
            'studio-ghost grid size-11 shrink-0 place-items-center rounded-xl text-muted',
            FOCUS_RING,
          )}
        >
          <HouseIcon size={20} aria-hidden />
        </Link>
      </Tooltip>

      <span aria-hidden className="mt-1 mb-1.5 h-px w-9 shrink-0 bg-line" />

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
              onClick={() => toggleFlyout(id)}
              className={cn(
                'flex h-15 w-17 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-[0.875rem]',
                active ? 'bg-accent-soft text-accent-text' : 'studio-ghost text-muted',
                FOCUS_RING,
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
