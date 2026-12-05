'use client'

// The sidebar's brand & workspace switcher button and popover: switches workspaces (when the person
// belongs to more than one), switches brands, opens All brands, and lets writers add a new brand.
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

  return (
    <div ref={menu.box} className="relative my-2">
      <button
        ref={menu.button}
        type="button"
        aria-label={t.home.switchBrand}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        data-testid="brand-switcher"
        className={cn(
          'flex h-[52px] w-full cursor-pointer items-center gap-2.5 rounded-card text-start transition-colors duration-[var(--chrome-fast)] hover:bg-hover',
          folded ? 'justify-center px-0' : 'ps-2 pe-2.5',
        )}
      >
        <span
          aria-hidden
          className="grid size-8 shrink-0 place-items-center rounded-row border border-line bg-cur text-caption font-bold text-text"
        >
          {initialsOf(activeBrand?.name ?? workspace.name)}
        </span>
        {!folded && (
          <>
            <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-text">
              {activeBrand?.name ?? workspace.name}
            </span>
            <CaretDownIcon
              size={15}
              aria-hidden
              className={cn('shrink-0 text-muted transition-transform', open && 'rotate-180')}
            />
          </>
        )}
      </button>

      {open && (
        <div
          id={id}
          role="dialog"
          aria-label={words.title}
          className="pop-in-start absolute start-0 top-full z-50 mt-1.5 flex w-64 flex-col gap-0.5 rounded-card border border-line-strong bg-raised p-1.5 shadow-panel"
        >
          {showMultiWorkspace && (
            <>
              <span className="px-2 pt-1 pb-0.5 text-micro font-medium text-muted">{t.home.workspaces}</span>
              {workspaces.map((ws) => {
                const current = ws.id === workspace.id
                return (
                  <Link
                    key={ws.id}
                    href={workspacePath(ws.id)}
                    onClick={() => setOpen(false)}
                    className={cn(
                      'flex h-9 items-center gap-2 rounded-row px-2 text-small transition-colors hover:bg-hover',
                      current ? 'bg-hover font-semibold text-text' : 'text-muted hover:text-text',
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
            return (
              <Link
                key={brand.id}
                href={brandPath(workspace.id, brand.id)}
                aria-current={current ? 'page' : undefined}
                onClick={() => setOpen(false)}
                className={cn(
                  'flex h-10 items-center gap-2.5 rounded-row px-2 text-small transition-colors duration-[var(--chrome-fast)]',
                  current ? 'bg-hover font-semibold text-text' : 'text-muted hover:bg-hover hover:text-text',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'grid size-7 shrink-0 place-items-center rounded-[7px] border text-caption font-semibold',
                    current ? 'border-transparent bg-accent-solid text-on-accent' : 'border-line bg-bg text-muted',
                  )}
                >
                  {initialsOf(brand.name)}
                </span>
                <span className="min-w-0 flex-1 truncate">{brand.name}</span>
              </Link>
            )
          })}

          {(brands.length > 1 || canAddBrand || !brandId) && <div className="my-1 h-px bg-line" />}
          <Link
            href={workspacePath(workspace.id)}
            onClick={() => setOpen(false)}
            className="flex h-9 items-center gap-2.5 rounded-row px-2 text-small font-medium text-muted hover:bg-hover hover:text-text"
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
