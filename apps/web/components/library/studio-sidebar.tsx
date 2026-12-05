'use client'

// The collapsible Studio navigation sidebar (248px expanded ↔ 84px icon rail): Dazbee mark, quick
// search jump, fold toggle, brand/workspace switcher, exact 4 brand nav links (Home, Projects,
// Templates, Brand kit), active brand projects list, ruler Usage meter, and User + Settings footer.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useId, useMemo, useState } from 'react'

import type { BrandSummary, MemberRole, ProjectSummary, WorkspaceSummary } from '@dazbee/schema'

import { DazbeeMark } from '@/components/ui/dazbee-mark.tsx'
import {
  FolderIcon,
  GearSixIcon,
  HouseIcon,
  MagnifyingGlassIcon,
  PaletteIcon,
  SidebarCollapseIcon,
  SidebarExpandIcon,
  SignOutIcon,
  SquaresFourIcon,
  XIcon,
} from '@/components/ui/icons.tsx'
import { useMenuClose } from '@/components/ui/menu-close.ts'
import { brandPath, workspacePath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { type BrandWords, format } from '@/lib/i18n/index.ts'
import { initialsOf } from '@/lib/initials.ts'

import { SidebarBrandSwitcher } from './sidebar-brand-switcher.tsx'
import { UsageMeter } from './usage-meter.tsx'

export interface StudioSidebarProps {
  workspace: WorkspaceSummary
  workspaces: readonly WorkspaceSummary[]
  brands: readonly BrandSummary[]
  activeBrand?: BrandSummary | undefined
  projects?: readonly ProjectSummary[] | undefined
  percentUsed: number
  userName: string
  role: MemberRole
  canAddBrand: boolean
  signedIn: boolean
  words: BrandWords
  defaultCollapsed?: boolean
}

const FOLD_KEY = 'dazbee.sidebarFolded'

export function StudioSidebar({
  workspace,
  workspaces,
  brands,
  activeBrand,
  projects = [],
  percentUsed,
  userName,
  role,
  canAddBrand,
  signedIn,
  words,
  defaultCollapsed = false,
}: StudioSidebarProps) {
  const t = useMessages()
  const pathname = usePathname()
  const [folded, setFolded] = useState(defaultCollapsed)
  const [searchOpen, setSearchOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [query, setQuery] = useState('')

  const searchInputId = useId()
  const accountId = useId()

  const searchMenu = useMenuClose(searchOpen, () => {
    setSearchOpen(false)
    setQuery('')
  })
  const accountMenu = useMenuClose(accountOpen, () => setAccountOpen(false))

  useEffect(() => {
    if (defaultCollapsed) return
    try {
      setFolded(localStorage.getItem(FOLD_KEY) === '1')
    } catch {
      // Storage unavailable.
    }
  }, [defaultCollapsed])

  const toggleFold = () => {
    setFolded((prev) => {
      const next = !prev
      try {
        localStorage.setItem(FOLD_KEY, next ? '1' : '0')
      } catch {
        // Ignore storage write errors.
      }
      return next
    })
  }

  const brandId = activeBrand?.id
  const homeHref = brandId ? brandPath(workspace.id, brandId) : workspacePath(workspace.id)
  const settingsBase = workspacePath(workspace.id, 'settings')
  const settingsHref = brandId ? `${settingsBase}?brand=${encodeURIComponent(brandId)}` : settingsBase
  const usageHref = `${settingsHref}${brandId ? '&' : '?'}tab=usage`

  const navItems = useMemo(() => {
    if (!brandId) {
      return [
        { key: 'brands', href: workspacePath(workspace.id), label: words.title, icon: SquaresFourIcon, exact: true },
        { key: 'settings', href: settingsBase, label: t.library.settings, icon: GearSixIcon, exact: false },
      ]
    }
    return [
      { key: 'home', href: brandPath(workspace.id, brandId), label: t.library.home, icon: HouseIcon, exact: true },
      {
        key: 'projects',
        href: brandPath(workspace.id, brandId, 'projects'),
        label: t.library.projects,
        icon: FolderIcon,
        exact: false,
      },
      {
        key: 'templates',
        href: brandPath(workspace.id, brandId, 'templates'),
        label: t.library.templates,
        icon: SquaresFourIcon,
        exact: false,
      },
      {
        key: 'kit',
        href: brandPath(workspace.id, brandId, 'kit'),
        label: t.home.brandKit,
        icon: PaletteIcon,
        exact: false,
      },
    ]
  }, [brandId, workspace.id, words.title, settingsBase, t])

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase()
    const links = [
      ...navItems.map((item) => ({ id: item.key, label: item.label, href: item.href })),
      ...(brandId
        ? [
            { id: 'designs', label: t.library.designs, href: brandPath(workspace.id, brandId, 'designs') },
            ...projects.map((p) => ({
              id: `project-${p.id}`,
              label: p.name,
              href: brandPath(workspace.id, brandId, 'projects', p.id),
            })),
          ]
        : []),
      ...brands.map((b) => ({ id: `brand-${b.id}`, label: b.name, href: brandPath(workspace.id, b.id) })),
    ]
    if (!q) return links.slice(0, 8)
    return links.filter((item) => item.label.toLowerCase().includes(q)).slice(0, 8)
  }, [query, navItems, brandId, workspace.id, projects, brands, t.library.designs])

  const isActive = (href: string, exact: boolean) => (exact ? pathname === href : pathname.startsWith(href))
  const roleLabel = t.library.sidebar.roles[role]

  return (
    <nav
      aria-label={t.library.sidebar.nav}
      data-testid="studio-sidebar"
      data-folded={folded || undefined}
      className={cn(
        'sticky top-0 z-30 flex h-dvh shrink-0 flex-col border-e border-side-edge bg-side text-text transition-[width] duration-[var(--chrome)] ease-[var(--ease-out)]',
        folded ? 'w-[84px]' : 'w-[248px]',
      )}
    >
      <div className="flex h-full flex-col gap-0.5 px-3 py-3.5">
        <div className={cn('flex h-11 items-center gap-2', folded ? 'justify-center px-0' : 'ps-2.5')}>
          <Link
            href={homeHref}
            aria-label={t.app.name}
            className={cn('flex items-center gap-2.5 rounded-card', folded ? 'justify-center' : 'min-w-0 flex-1')}
          >
            <DazbeeMark size={18} />
            {!folded && (
              <span className="truncate text-[17px] font-semibold tracking-[-0.02em] lowercase">{t.app.name}</span>
            )}
          </Link>
          {!folded && (
            <>
              <div ref={searchMenu.box} className="relative">
                <button
                  ref={searchMenu.button}
                  type="button"
                  aria-label={t.library.sidebar.search}
                  aria-expanded={searchOpen}
                  onClick={() => setSearchOpen((o) => !o)}
                  className="grid size-10 cursor-pointer place-items-center rounded-card text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text"
                >
                  <MagnifyingGlassIcon size={18} aria-hidden />
                </button>
                {searchOpen && (
                  <div className="pop-in-start absolute start-0 top-full z-50 mt-2 w-72 rounded-card border border-line-strong bg-raised p-2 shadow-panel">
                    <div className="flex items-center gap-2 rounded-row border border-line bg-bg px-2.5 py-1.5">
                      <MagnifyingGlassIcon size={15} aria-hidden className="shrink-0 text-muted" />
                      <input
                        id={searchInputId}
                        name="sidebar-search"
                        type="search"
                        autoFocus
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={t.library.sidebar.searchPlaceholder}
                        className="w-full bg-transparent text-small text-text outline-none placeholder:text-muted"
                      />
                      {query && (
                        <button
                          type="button"
                          aria-label={t.aiNote.close}
                          onClick={() => setQuery('')}
                          className="cursor-pointer text-muted hover:text-text"
                        >
                          <XIcon size={14} aria-hidden />
                        </button>
                      )}
                    </div>
                    <div className="mt-1.5 flex max-h-64 flex-col gap-0.5 overflow-y-auto">
                      {searchResults.length === 0 ? (
                        <p className="px-2 py-3 text-center text-tiny text-muted">{t.library.sidebar.noMatches}</p>
                      ) : (
                        searchResults.map((item) => (
                          <Link
                            key={item.id}
                            href={item.href}
                            onClick={() => {
                              setSearchOpen(false)
                              setQuery('')
                            }}
                            className="truncate rounded-row px-2.5 py-2 text-small text-text transition-colors hover:bg-hover"
                          >
                            {item.label}
                          </Link>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
              <button
                type="button"
                aria-label={t.library.sidebar.fold}
                onClick={toggleFold}
                data-testid="sidebar-fold"
                className="grid size-10 cursor-pointer place-items-center rounded-card text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text"
              >
                <SidebarCollapseIcon size={18} aria-hidden className="rtl:-scale-x-100" />
              </button>
            </>
          )}
        </div>

        {folded && (
          <button
            type="button"
            aria-label={t.library.sidebar.unfold}
            onClick={toggleFold}
            data-testid="sidebar-unfold"
            className="mx-auto mt-1 grid size-10 cursor-pointer place-items-center rounded-card text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text"
          >
            <SidebarExpandIcon size={18} aria-hidden className="rtl:-scale-x-100" />
          </button>
        )}

        <SidebarBrandSwitcher
          workspace={workspace}
          workspaces={workspaces}
          brands={brands}
          activeBrand={activeBrand}
          canAddBrand={canAddBrand}
          words={words}
          folded={folded}
        />

        <div className="flex flex-col gap-0.5">
          {navItems.map(({ key, href, label, icon: Icon, exact }) => {
            const active = isActive(href, exact)
            return (
              <Link
                key={key}
                href={href}
                aria-current={active ? 'page' : undefined}
                title={folded ? label : undefined}
                className={cn(
                  'flex h-11 items-center rounded-card text-small transition-colors duration-[var(--chrome-fast)]',
                  folded ? 'justify-center px-0' : 'gap-3 px-3',
                  active ? 'bg-cur font-semibold text-text' : 'font-medium text-muted hover:bg-hover hover:text-text',
                )}
              >
                <Icon size={18} aria-hidden className="shrink-0" />
                {!folded && <span className="truncate">{label}</span>}
              </Link>
            )
          })}
        </div>

        {!folded && activeBrand && projects.length > 0 && (
          <div className="mt-5 flex min-h-0 flex-col gap-0.5 overflow-y-auto">
            <span className="mx-3 mb-1.5 truncate text-small text-muted">
              {format(t.library.sidebar.brandProjects, { brand: activeBrand.name })}
            </span>
            {projects.slice(0, 8).map((project) => {
              const href = brandPath(workspace.id, activeBrand.id, 'projects', project.id)
              const active = pathname.startsWith(href)
              return (
                <Link
                  key={project.id}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-10 shrink-0 items-center gap-3 rounded-card px-3 text-small transition-colors duration-[var(--chrome-fast)]',
                    active ? 'bg-cur font-medium text-text' : 'text-text hover:bg-hover',
                  )}
                >
                  <span aria-hidden className="grid w-[18px] shrink-0 place-items-center">
                    <span
                      className={cn(
                        'size-2 rounded-[2px] border-[1.5px]',
                        active ? 'border-accent bg-accent' : 'border-text bg-transparent',
                      )}
                    />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{project.name}</span>
                  <span className="font-mono text-caption text-muted">{project.designCount}</span>
                </Link>
              )
            })}
          </div>
        )}

        <div className="flex-1" />

        <UsageMeter percentUsed={percentUsed} href={usageHref} compact={folded} />

        <div ref={accountMenu.box} className={cn('relative flex items-center', folded ? 'flex-col gap-1.5' : 'gap-1')}>
          <button
            ref={accountMenu.button}
            type="button"
            aria-label={t.account.open}
            aria-expanded={accountOpen}
            aria-controls={accountId}
            onClick={() => setAccountOpen((o) => !o)}
            data-testid="account-open"
            className={cn(
              'flex cursor-pointer items-center rounded-card text-start transition-colors duration-[var(--chrome-fast)] hover:bg-hover',
              folded ? 'size-11 justify-center' : 'h-[52px] min-w-0 flex-1 gap-2.5 px-2',
            )}
          >
            <span
              aria-hidden
              className="grid size-8 shrink-0 place-items-center rounded-full border border-text bg-accent-solid text-caption font-semibold text-on-accent"
            >
              {initialsOf(userName)}
            </span>
            {!folded && (
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="truncate text-small font-semibold text-text">{userName}</span>
                <span className="truncate text-small text-muted">{roleLabel}</span>
              </span>
            )}
          </button>

          <Link
            href={settingsHref}
            aria-label={t.account.settings}
            data-testid="settings-link"
            className="grid size-11 shrink-0 place-items-center rounded-card text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text"
          >
            <GearSixIcon size={19} aria-hidden />
          </Link>

          {accountOpen && (
            <div
              id={accountId}
              role="dialog"
              aria-label={t.account.open}
              data-testid="account"
              className="pop-in-start absolute start-0 bottom-full z-50 mb-2 flex w-56 flex-col gap-0.5 rounded-card border border-line-strong bg-raised p-1.5 shadow-panel"
            >
              <Link
                href={settingsHref}
                onClick={() => setAccountOpen(false)}
                className="flex h-10 items-center gap-3 rounded-row px-3 text-small font-medium text-text hover:bg-hover"
              >
                <GearSixIcon size={18} aria-hidden className="text-muted" />
                {t.account.settings}
              </Link>
              {signedIn && (
                <form action="/logout" method="post">
                  <button
                    type="submit"
                    data-testid="sign-out"
                    className="flex h-10 w-full cursor-pointer items-center gap-3 rounded-row px-3 text-start text-small font-medium text-text hover:bg-hover"
                  >
                    <SignOutIcon size={18} aria-hidden className="text-muted rtl:-scale-x-100" />
                    {t.signIn.signOut}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </nav>
  )
}
