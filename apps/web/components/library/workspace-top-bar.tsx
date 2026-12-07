'use client'

// Quiet, transparent top header for workspace-level pages (Brands list, Welcome, and workspace
// Settings): sits directly on the studio backdrop with no bar or divider. Only shows a workspace
// switcher when the person belongs to multiple workspaces; never duplicates the Brands list.
import Link from 'next/link'
import { useRef, useState } from 'react'

import type { WorkspaceSummary } from '@dazbee/schema'

import { Avatar } from '@/components/ui/avatar.tsx'
import { DazbeeMark } from '@/components/ui/dazbee-mark.tsx'
import { CaretDownIcon, CheckIcon, MagnifyingGlassIcon } from '@/components/ui/icons.tsx'
import { MENU_HEADING, MENU_ITEM, MENU_ITEM_ON } from '@/components/ui/looks.ts'
import { Popover } from '@/components/ui/popover.tsx'
import { workspacePath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { showsWorkspaceList } from '@/lib/home.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { AccountMenu } from './account-menu.tsx'
import { SearchDialog } from './search-dialog.tsx'
import { ThemeToggleButton } from './theme-switch.tsx'

export function WorkspaceTopBar({
  workspace,
  workspaces,
  userName,
  userEmail,
  signedIn,
}: {
  workspace: WorkspaceSummary
  workspaces: readonly WorkspaceSummary[]
  userName: string
  userEmail?: string | undefined
  signedIn: boolean
}) {
  const t = useMessages()
  const [searchOpen, setSearchOpen] = useState(false)
  const [wsOpen, setWsOpen] = useState(false)
  const searchButtonRef = useRef<HTMLButtonElement>(null)

  const homeHref = workspacePath(workspace.id)
  const multiWorkspace = showsWorkspaceList(workspaces)

  return (
    <>
      <header data-testid="workspace-top-bar" className="relative z-20 shrink-0 pt-4">
        <div className="mx-auto flex h-13 w-full max-w-360 items-center justify-between gap-4 px-8 md:px-10">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href={homeHref}
              className="flex shrink-0 items-center gap-2.5 rounded-xl py-1.5 pe-1.5 text-text transition-opacity hover:opacity-80"
            >
              <DazbeeMark className="h-5.25 w-5" />
              <span className="text-[1.125rem] font-semibold tracking-[-0.02em] lowercase">{t.app.name}</span>
            </Link>
            <span aria-hidden className="text-body text-subtle/60">
              /
            </span>
            {multiWorkspace ? (
              <Popover
                open={wsOpen}
                onOpenChange={setWsOpen}
                label={t.home.workspaces}
                testId="workspace-menu"
                place={{ side: 'bottom', align: 'start', sideOffset: 4 }}
                className="w-64 p-1.5"
                trigger={
                  <button
                    type="button"
                    data-testid="workspace-switcher"
                    className="studio-ghost flex h-10 max-w-64 shrink-0 cursor-pointer items-center gap-2 rounded-xl px-2.5 text-start text-ctl font-medium text-muted hover:text-text"
                  >
                    <span className="min-w-0 truncate">{workspace.name}</span>
                    <CaretDownIcon
                      aria-hidden
                      className={cn(
                        'size-4 shrink-0 text-subtle transition-transform duration-[var(--chrome-fast)]',
                        wsOpen && 'rotate-180',
                      )}
                    />
                  </button>
                }
              >
                <p className={MENU_HEADING}>{t.home.workspaces}</p>
                {workspaces.map((ws) => {
                  const current = ws.id === workspace.id
                  return (
                    <Link
                      key={ws.id}
                      href={workspacePath(ws.id)}
                      aria-current={current ? 'page' : undefined}
                      onClick={() => setWsOpen(false)}
                      className={cn(MENU_ITEM, 'h-9 justify-start', current && MENU_ITEM_ON)}
                    >
                      <Avatar name={ws.name} shape="square" size="xs" />
                      <span className="min-w-0 flex-1 truncate">{ws.name}</span>
                      {current && <CheckIcon aria-hidden className="size-3.5 shrink-0 text-muted" />}
                    </Link>
                  )
                })}
              </Popover>
            ) : (
              <span className="truncate text-ctl font-medium text-muted">{workspace.name}</span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              ref={searchButtonRef}
              type="button"
              aria-label={t.library.sidebar.search}
              title={t.library.sidebar.search}
              data-testid="sidebar-search-open"
              onClick={() => setSearchOpen(true)}
              className="studio-ghost grid size-10 shrink-0 cursor-pointer place-items-center rounded-xl text-muted hover:text-text"
            >
              <MagnifyingGlassIcon aria-hidden className="size-5" />
            </button>
            <ThemeToggleButton className="size-10 rounded-xl [&_svg]:size-5" />
            <AccountMenu
              workspaceId={workspace.id}
              name={userName}
              email={userEmail}
              signedIn={signedIn}
              place={{ side: 'bottom', align: 'end', sideOffset: 8 }}
              trigger={
                <button
                  type="button"
                  aria-label={t.account.open}
                  data-testid="account-open"
                  className="ms-1.5 cursor-pointer rounded-full transition-transform duration-[var(--chrome-fast)] ease-[var(--ease-out)] hover:scale-105 motion-reduce:transform-none"
                >
                  <Avatar name={userName} size="lg" />
                </button>
              }
            />
          </div>
        </div>
      </header>
      <SearchDialog
        workspaceId={workspace.id}
        open={searchOpen}
        onOpenChange={setSearchOpen}
        returnFocusTo={searchButtonRef}
      />
    </>
  )
}
