'use client'

// The sidebar's brand & workspace switcher button and popover (`mocks/01-home` & `mocks/04-board`):
// Expanded: 52px row with 32×32px rounded-[8px] brand badge + 15px semibold name + chevron.
// Collapsed (84px rail): 44×44px rounded-[12px] brand tile with tactile hover lift & press scale.
import Link from 'next/link'
import { useId, useState } from 'react'

import type { BrandSummary, WorkspaceSummary } from '@dazbee/schema'

import { addBrand } from '@/app/actions.ts'
import { NewBrandRow } from '@/components/brands/new-brand-row.tsx'
import { CaretDownIcon, CheckIcon, SquaresFourIcon } from '@/components/ui/icons.tsx'
import { useMenuClose } from '@/components/ui/menu-close.ts'
import { brandPath, workspacePath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { showsWorkspaceList } from '@/lib/home.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import type { BrandWords } from '@/lib/i18n/index.ts'
import { initialsOf } from '@/lib/initials.ts'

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

export function SidebarBrandSwitcher({
  workspace,
  workspaces,
  brands,
  activeBrand,
  canAddBrand,
  words,
  folded,
}: {
  workspace: WorkspaceSummary
  workspaces: readonly WorkspaceSummary[]
  brands: readonly BrandSummary[]
  activeBrand?: BrandSummary | undefined
  canAddBrand: boolean
  words: BrandWords
  folded: boolean
}) {
  const t = useMessages()
  const [open, setOpen] = useState(false)
  const id = useId()
  const menu = useMenuClose(open, () => setOpen(false))

  const brandId = activeBrand?.id
  const showMultiWorkspace = showsWorkspaceList(workspaces)
  const displayName = activeBrand?.name ?? workspace.name
  const swatch = brandSwatch(brandId ?? workspace.id)
  const singleInitial = displayName.trim().charAt(0).toUpperCase() || initialsOf(displayName)

  return (
    <div ref={menu.box} className={cn('relative', folded ? 'mt-[10px] mb-[14px]' : 'mt-[6px] mb-[10px]')}>
      {folded ? (
        <button
          ref={menu.button}
          type="button"
          aria-label={t.home.switchBrand}
          title={displayName}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          data-testid="brand-switcher"
          className="studio-btn grid size-[44px] cursor-pointer place-items-center rounded-[12px] text-[15px] font-bold"
          style={{ backgroundColor: swatch.bg, color: swatch.fg }}
        >
          {singleInitial}
        </button>
      ) : (
        <button
          ref={menu.button}
          type="button"
          aria-label={t.home.switchBrand}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          data-testid="brand-switcher"
          className="studio-ghost flex h-[52px] w-full cursor-pointer items-center gap-[10px] rounded-[12px] ps-[8px] pe-[10px] text-start"
        >
          <span
            aria-hidden
            className="grid size-[32px] shrink-0 place-items-center rounded-[8px] text-[13px] font-bold"
            style={{ backgroundColor: swatch.bg, color: swatch.fg }}
          >
            {singleInitial}
          </span>
          <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-text">{displayName}</span>
          <CaretDownIcon
            size={16}
            aria-hidden
            className={cn('shrink-0 text-muted transition-transform duration-150', open && 'rotate-180')}
          />
        </button>
      )}

      {open && (
        <div
          id={id}
          role="dialog"
          aria-label={words.title}
          className={cn(
            'pop-in-start absolute z-50 flex w-[256px] flex-col gap-0.5 rounded-[14px] border border-line-strong bg-raised p-1.5 shadow-panel',
            folded ? 'start-full top-0 ms-2' : 'start-0 top-full mt-1.5',
          )}
        >
          {showMultiWorkspace && (
            <>
              <span className="px-2 pt-1 pb-0.5 text-[11px] font-medium text-muted">{t.home.workspaces}</span>
              {workspaces.map((ws) => {
                const current = ws.id === workspace.id
                return (
                  <Link
                    key={ws.id}
                    href={workspacePath(ws.id)}
                    onClick={() => setOpen(false)}
                    className={cn(
                      'studio-ghost flex h-[36px] items-center gap-2 rounded-[8px] px-2 text-[13px]',
                      current ? 'bg-hover font-semibold text-text' : 'text-muted',
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">{ws.name}</span>
                    {current && <CheckIcon size={14} weight="bold" aria-hidden className="shrink-0" />}
                  </Link>
                )
              })}
              <div className="my-1 h-px bg-line" />
            </>
          )}

          {brands.map((brand) => {
            const current = brand.id === brandId
            const itemSwatch = brandSwatch(brand.id)
            return (
              <Link
                key={brand.id}
                href={brandPath(workspace.id, brand.id)}
                aria-current={current ? 'page' : undefined}
                onClick={() => setOpen(false)}
                className={cn(
                  'studio-ghost flex h-[40px] items-center gap-2.5 rounded-[8px] px-2 text-[13px]',
                  current ? 'bg-hover font-semibold text-text' : 'text-muted',
                )}
              >
                <span
                  aria-hidden
                  className="grid size-[26px] shrink-0 place-items-center rounded-[7px] text-[11px] font-bold"
                  style={{ backgroundColor: itemSwatch.bg, color: itemSwatch.fg }}
                >
                  {brand.name.trim().charAt(0).toUpperCase() || initialsOf(brand.name)}
                </span>
                <span className="min-w-0 flex-1 truncate">{brand.name}</span>
                {current && <CheckIcon size={14} weight="bold" aria-hidden className="shrink-0 text-accent-text" />}
              </Link>
            )
          })}

          {(brands.length > 1 || canAddBrand || !brandId) && <div className="my-1 h-px bg-line" />}
          <Link
            href={workspacePath(workspace.id)}
            onClick={() => setOpen(false)}
            className="studio-ghost flex h-[36px] items-center gap-2.5 rounded-[8px] px-2 text-[13px] font-medium text-muted"
          >
            <SquaresFourIcon size={16} aria-hidden />
            {words.all}
          </Link>
          {canAddBrand && (
            <NewBrandRow
              action={addBrand.bind(null, workspace.id)}
              words={{
                add: words.add,
                start: t.library.start,
                placeholder: t.library.startPlaceholder,
                callIt: t.library.callIt,
                change: t.library.change,
                name: words.name,
                create: t.library.create,
              }}
            />
          )}
        </div>
      )}
    </div>
  )
}
