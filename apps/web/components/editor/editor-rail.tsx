'use client'

// Left vertical Studio icon rail in the Editor (`mocks/16-editor`): Dazbee mark, brand monogram
// tile, 6 stacked icon+label rail buttons (Layers, Assets, AI, Brand, Pages, Versions), and bottom
// account avatar. Hidden on phones (`max-sm:hidden`), where the bottom tab bar takes over.
import Link from 'next/link'
import type { ReactNode } from 'react'

import { DazbeeMark } from '@/components/ui/dazbee-mark.tsx'
import {
  ClockIcon,
  FilesIcon,
  type Icon,
  ImagesIcon,
  PaletteIcon,
  SparkleIcon,
  StackIcon,
} from '@/components/ui/icons.tsx'
import { Tooltip, withShortcut } from '@/components/ui/tooltip.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { keyOf } from '@/lib/editor/shortcut-keys.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { initialsOf } from '@/lib/initials.ts'

import { type Flyout, setOpen, toggleFlyout } from './edit-store.ts'

const BRAND_SWATCHES = [
  { bg: '#4A2412', fg: '#F3E6CF' },
  { bg: '#1D3557', fg: '#E8F1FA' },
  { bg: '#1F3A2E', fg: '#E3F2EA' },
  { bg: '#4E1D34', fg: '#F8E3EE' },
  { bg: '#3B2F1E', fg: '#F5EBD6' },
  { bg: '#252B48', fg: '#E7EBFD' },
] as const

function brandSwatch(id: string) {
  let hash = 0
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return BRAND_SWATCHES[hash % BRAND_SWATCHES.length] ?? BRAND_SWATCHES[0]
}

const FLYOUT_ITEMS: { id: Flyout; icon: Icon; shortcut?: 'assets' }[] = [
  { id: 'layers', icon: StackIcon },
  { id: 'assets', icon: ImagesIcon, shortcut: 'assets' },
  { id: 'ai', icon: SparkleIcon },
  { id: 'brand', icon: PaletteIcon },
]

export function EditorRail({
  workspaceId,
  brandId,
  brandName,
  flyout,
  openPanel,
  rtl,
  account,
}: {
  workspaceId: string
  brandId: string
  brandName: string
  flyout: Flyout | null
  openPanel: string | null
  rtl: boolean
  account?: ReactNode
}) {
  const t = useMessages()
  const homeHref = brandPath(workspaceId, brandId)
  const swatch = brandSwatch(brandId)
  const initial = brandName.trim().charAt(0).toUpperCase() || initialsOf(brandName)
  const tipSide = rtl ? 'left' : 'right'

  const toggleDesignPanel = (id: 'pages' | 'versions') => {
    setOpen(openPanel === id ? null : id)
  }

  return (
    <nav
      aria-label={t.editor.tools}
      data-testid="editor-rail"
      className="z-20 flex h-full w-[68px] shrink-0 flex-col items-center gap-[3px] border-e border-side-edge bg-side py-[12px] text-text max-sm:hidden"
    >
      <Link
        href={homeHref}
        aria-label={t.library.home}
        title={t.library.home}
        className="studio-ghost grid h-[38px] w-[46px] shrink-0 place-items-center rounded-[10px]"
      >
        <DazbeeMark size={19} />
      </Link>

      <Link
        href={homeHref}
        aria-label={brandName}
        title={brandName}
        className="studio-btn mt-[6px] mb-[8px] grid size-[38px] shrink-0 place-items-center rounded-[10px] text-[14px] font-bold"
        style={{ backgroundColor: swatch.bg, color: swatch.fg }}
      >
        {initial}
      </Link>

      {FLYOUT_ITEMS.map(({ id, icon: Glyph, shortcut }) => {
        const active = flyout === id
        const label = t.editor[id]
        return (
          <Tooltip key={id} label={shortcut ? withShortcut(label, keyOf(shortcut)) : label} side={tipSide}>
            <button
              type="button"
              aria-label={label}
              aria-expanded={active}
              aria-controls="editor-flyout"
              data-panel={id}
              onClick={() => toggleFlyout(id, false)}
              className={cn(
                'studio-ghost flex h-[48px] w-[54px] shrink-0 cursor-pointer flex-col items-center justify-center gap-[3px] rounded-[11px]',
                active ? 'bg-cur text-text' : 'text-muted',
                id === 'ai' && !active && 'text-accent-text',
              )}
            >
              <Glyph size={18} weight={active ? 'fill' : 'regular'} aria-hidden />
              <span className="max-w-[50px] truncate text-[10px] leading-none font-medium">{label}</span>
            </button>
          </Tooltip>
        )
      })}

      <Tooltip label={t.editor.pages.title} side={tipSide}>
        <button
          type="button"
          aria-label={t.editor.pages.title}
          aria-pressed={openPanel === 'pages'}
          data-opens="pages"
          data-testid="rail-pages"
          onClick={() => toggleDesignPanel('pages')}
          className={cn(
            'studio-ghost flex h-[48px] w-[54px] shrink-0 cursor-pointer flex-col items-center justify-center gap-[3px] rounded-[11px]',
            openPanel === 'pages' ? 'bg-cur text-text' : 'text-muted',
          )}
        >
          <FilesIcon size={18} weight={openPanel === 'pages' ? 'fill' : 'regular'} aria-hidden />
          <span className="max-w-[50px] truncate text-[10px] leading-none font-medium">{t.editor.pages.title}</span>
        </button>
      </Tooltip>

      <Tooltip label={t.editor.versions.title} side={tipSide}>
        <button
          type="button"
          aria-label={t.editor.versions.title}
          aria-pressed={openPanel === 'versions'}
          data-opens="versions"
          data-testid="rail-versions"
          onClick={() => toggleDesignPanel('versions')}
          className={cn(
            'studio-ghost flex h-[48px] w-[54px] shrink-0 cursor-pointer flex-col items-center justify-center gap-[3px] rounded-[11px]',
            openPanel === 'versions' ? 'bg-cur text-text' : 'text-muted',
          )}
        >
          <ClockIcon size={18} weight={openPanel === 'versions' ? 'fill' : 'regular'} aria-hidden />
          <span className="max-w-[54px] truncate text-[10px] leading-none font-medium">
            {t.editor.versions.shortTitle}
          </span>
        </button>
      </Tooltip>

      <div className="flex-1" />

      {account && <div className="mt-[4px] flex shrink-0 items-center justify-center">{account}</div>}
    </nav>
  )
}
