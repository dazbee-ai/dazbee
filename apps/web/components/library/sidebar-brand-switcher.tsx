'use client'

// The sidebar's brand and workspace switcher, as the mocks draw it: in the full sidebar a 52 px row
// with the brand's square, its name and a caret (or, before a brand is open, the workspace with
// "Workspace" under it); in the rail the brand's 44 px square alone. It opens the shared popover:
// your workspaces when there are two or more, the brands, then New brand from a website.
import Link from 'next/link'
import { useState } from 'react'

import type { BrandSummary, WorkspaceSummary } from '@dazbee/schema'

import { addBrand } from '@/app/actions.ts'
import { NewBrandRow } from '@/components/brands/new-brand-row.tsx'
import { Avatar } from '@/components/ui/avatar.tsx'
import { CaretDownIcon, CheckIcon, SquaresFourIcon } from '@/components/ui/icons.tsx'
import { MENU_DIVIDER, MENU_HEADING, MENU_ITEM, MENU_ITEM_ON } from '@/components/ui/looks.ts'
import { Popover } from '@/components/ui/popover.tsx'
import { brandBadge } from '@/lib/brand-badge.ts'
import { brandPath, workspacePath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { showsWorkspaceList } from '@/lib/home.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import type { BrandWords } from '@/lib/i18n/index.ts'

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
  const name = activeBrand?.name ?? workspace.name
  const colours = activeBrand ? brandBadge(activeBrand.id) : undefined
  const close = () => setOpen(false)

  const trigger = folded ? (
    <button
      type="button"
      aria-label={`${name}. ${t.home.switchBrand}`}
      data-testid="brand-switcher"
      className="mt-2.5 mb-3.5 cursor-pointer rounded-xl transition-transform duration-[var(--chrome-fast)] ease-[var(--ease-out)] hover:-translate-y-px active:scale-[0.96] motion-reduce:transform-none"
    >
      <Avatar name={name} shape="square" size="xl" colours={colours} />
    </button>
  ) : (
    <button
      type="button"
      aria-label={`${name}. ${t.home.switchBrand}`}
      data-testid="brand-switcher"
      className="studio-ghost mt-1.5 mb-2.5 flex h-13 w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-xl ps-2 pe-2.5 text-start"
    >
      <Avatar name={name} shape="square" size="md" colours={colours} />
      <span className="flex min-w-0 flex-1 flex-col leading-[1.25]">
        <span className="truncate text-[0.9375rem] font-semibold text-text">{name}</span>
        {!activeBrand && <span className="truncate text-label text-muted">{t.library.sidebar.workspace}</span>}
      </span>
      <CaretDownIcon
        aria-hidden
        className={cn(
          'size-4 shrink-0 text-muted transition-transform duration-[var(--chrome-fast)] ease-[var(--ease-out)]',
          open && 'rotate-180',
        )}
      />
    </button>
  )

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label={t.home.switchBrand}
      testId="brand-menu"
      place={
        folded ? { side: 'right', align: 'start', sideOffset: 8 } : { side: 'bottom', align: 'start', sideOffset: 2 }
      }
      className="w-75 p-1.5"
      trigger={trigger}
    >
      {showsWorkspaceList(workspaces) && (
        <>
          <p className={MENU_HEADING}>{t.home.workspaces}</p>
          {workspaces.map((ws) => (
            <SwitcherRow
              key={ws.id}
              href={workspacePath(ws.id)}
              name={ws.name}
              current={ws.id === workspace.id}
              onPick={close}
            />
          ))}
          <div role="separator" className={MENU_DIVIDER} />
        </>
      )}
      {brands.length > 0 && (
        <>
          <p className={MENU_HEADING}>{words.title}</p>
          {brands.map((brand) => (
            <SwitcherRow
              key={brand.id}
              href={brandPath(workspace.id, brand.id)}
              name={brand.name}
              colours={brandBadge(brand.id)}
              current={brand.id === activeBrand?.id}
              onPick={close}
            />
          ))}
          {brands.length > 1 && (
            <Link
              href={workspacePath(workspace.id)}
              onClick={close}
              className={cn(MENU_ITEM, 'h-10 justify-start text-muted')}
            >
              <span aria-hidden className="grid size-6 shrink-0 place-items-center">
                <SquaresFourIcon className="size-4" />
              </span>
              {words.all}
            </Link>
          )}
        </>
      )}
      {canAddBrand && (
        <>
          {(brands.length > 0 || showsWorkspaceList(workspaces)) && <div role="separator" className={MENU_DIVIDER} />}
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
        </>
      )}
    </Popover>
  )
}

/** A workspace or brand to switch to: its square, its name, and a tick on the open one. */
function SwitcherRow({
  href,
  name,
  colours,
  current,
  onPick,
}: {
  href: string
  name: string
  /** A brand's square colours; a workspace's square is ink. */
  colours?: { bg: string; fg: string }
  current: boolean
  onPick: () => void
}) {
  return (
    <Link
      href={href}
      onClick={onPick}
      aria-current={current ? 'page' : undefined}
      className={cn(MENU_ITEM, 'h-10 justify-start', current && MENU_ITEM_ON)}
    >
      <Avatar name={name} shape="square" size="xs" colours={colours} />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {current && <CheckIcon aria-hidden className="size-3.5 shrink-0 text-muted" />}
    </Link>
  )
}
