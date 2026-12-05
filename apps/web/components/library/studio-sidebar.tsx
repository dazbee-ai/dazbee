'use client'

// The collapsible Studio navigation sidebar (`mocks/01-home` 248px expanded ↔ `mocks/04-board` 84px
// labeled icon rail): Dazbee mark (unfolds rail on click), quick search jump, fold toggle,
// brand/workspace switcher, 4 brand nav links, active brand projects, Usage meter, and User/Settings.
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
    const sync = () => {
      try {
        const stored = localStorage.getItem(FOLD_KEY)
        if (stored === '1' || stored === '0') {
          setFolded(stored === '1')
        } else {
          setFolded(window.innerWidth < 1024)
        }
      } catch {
        setFolded(window.innerWidth < 1024)
      }
    }
    sync()
    const mq = window.matchMedia('(max-width: 1023px)')
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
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
      <div
        className={cn(
          'flex h-full flex-col',
          folded ? 'items-center gap-[4px] px-0 py-[14px]' : 'gap-[2px] px-[12px] py-[14px]',
        )}
      >
        {/* Brand mark + search / fold */}
        {folded ? (
          <button
            type="button"
            aria-label={t.library.sidebar.unfold}
            title={t.library.sidebar.unfold}
            onClick={toggleFold}
            data-testid="sidebar-unfold"
            className="studio-ghost grid h-[44px] w-[52px] shrink-0 cursor-pointer place-items-center rounded-[12px]"
          >
            <DazbeeMark size={22} />
          </button>
        ) : (
          <div className="flex h-[44px] shrink-0 items-center gap-[10px] ps-[10px]">
            <Link href={homeHref} aria-label={t.app.name} className="flex min-w-0 flex-1 items-center gap-[10px]">
              <DazbeeMark size={18} />
              <span className="truncate text-[17px] font-semibold tracking-[-0.02em] lowercase">{t.app.name}</span>
            </Link>
            <div ref={searchMenu.box} className="relative">
              <button
                ref={searchMenu.button}
                type="button"
                aria-label={t.library.sidebar.search}
                aria-expanded={searchOpen}
                onClick={() => setSearchOpen((o) => !o)}
                className="studio-ghost grid h-[44px] w-[40px] cursor-pointer place-items-center rounded-[12px] text-muted"
              >
                <MagnifyingGlassIcon size={18} aria-hidden />
              </button>
              {searchOpen && (
                <div className="pop-in-start absolute start-0 top-full z-50 mt-2 w-[280px] rounded-[14px] border border-line-strong bg-raised p-2 shadow-panel">
                  <div className="flex items-center gap-2 rounded-[10px] border border-line bg-bg px-2.5 py-2">
                    <MagnifyingGlassIcon size={15} aria-hidden className="shrink-0 text-muted" />
                    <input
                      id={searchInputId}
                      name="sidebar-search"
                      type="search"
                      autoFocus
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={t.library.sidebar.searchPlaceholder}
                      className="w-full bg-transparent text-[13px] text-text outline-none placeholder:text-muted"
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
                      <p className="px-2 py-3 text-center text-[12px] text-muted">{t.library.sidebar.noMatches}</p>
                    ) : (
                      searchResults.map((item) => (
                        <Link
                          key={item.id}
                          href={item.href}
                          onClick={() => {
                            setSearchOpen(false)
                            setQuery('')
                          }}
                          className="studio-ghost truncate rounded-[8px] px-2.5 py-2 text-[13px] text-text"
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
              className="studio-ghost grid h-[44px] w-[40px] cursor-pointer place-items-center rounded-[12px] text-muted"
            >
              <SidebarCollapseIcon size={18} aria-hidden className="rtl:-scale-x-100" />
            </button>
          </div>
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

        {/* Primary nav items */}
        <div className={cn('flex flex-col', folded ? 'items-center gap-[4px]' : 'gap-[2px]')}>
          {navItems.map(({ key, href, label, icon: Icon, exact }) => {
            const active = isActive(href, exact)
            if (folded) {
              return (
                <Link
                  key={key}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'studio-ghost flex h-[60px] w-[68px] flex-col items-center justify-center gap-[4px] rounded-[14px]',
                    active ? 'bg-cur text-text' : 'text-muted',
                  )}
                >
                  <Icon size={20} aria-hidden className="shrink-0" />
                  <span className="max-w-[62px] truncate text-[11px] font-medium leading-none">{label}</span>
                </Link>
              )
            }
            return (
              <Link
                key={key}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'studio-ghost flex h-[44px] items-center gap-[12px] rounded-[12px] px-[12px] text-[14px]',
                  active ? 'bg-cur font-semibold text-text' : 'font-medium text-muted',
                )}
              >
                <Icon size={18} aria-hidden className="shrink-0" />
                <span className="truncate">{label}</span>
              </Link>
            )
          })}
        </div>

        {/* Active brand projects list (expanded only) */}
        {!folded && activeBrand && projects.length > 0 && (
          <div className="mt-[22px] flex min-h-0 flex-col gap-[2px] overflow-y-auto">
            <span className="mx-[12px] mb-[6px] truncate text-[13px] text-muted">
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
                    'studio-ghost flex h-[40px] shrink-0 items-center gap-[12px] rounded-[12px] px-[12px] text-[14px]',
                    active ? 'bg-cur font-semibold text-text' : 'font-normal text-text',
                  )}
                >
                  <span aria-hidden className="grid w-[18px] shrink-0 place-items-center">
                    <span
                      className={cn(
                        'size-[8px] rounded-[2px] border-[1.5px] border-text',
                        active ? 'bg-accent' : 'bg-transparent',
                      )}
                    />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{project.name}</span>
                  <span className="font-mono text-[12px] text-muted tabular-nums">{project.designCount}</span>
                </Link>
              )
            })}
          </div>
        )}

        <div className="flex-1" />

        <UsageMeter percentUsed={percentUsed} href={usageHref} compact={folded} />

        {/* Footer: Settings + User avatar */}
        <div
          ref={accountMenu.box}
          className={cn('relative flex items-center', folded ? 'flex-col gap-[4px]' : 'gap-[4px]')}
        >
          {folded ? (
            <>
              <Link
                href={settingsHref}
                aria-label={t.account.settings}
                data-testid="settings-link"
                className="studio-ghost flex h-[60px] w-[68px] flex-col items-center justify-center gap-[4px] rounded-[14px] text-muted"
              >
                <GearSixIcon size={20} aria-hidden />
                <span className="text-[11px] font-medium leading-none">{t.library.settings}</span>
              </Link>

              <button
                ref={accountMenu.button}
                type="button"
                aria-label={t.account.open}
                aria-expanded={accountOpen}
                aria-controls={accountId}
                onClick={() => setAccountOpen((o) => !o)}
                data-testid="account-open"
                className="studio-btn mt-[6px] grid size-[36px] shrink-0 cursor-pointer place-items-center rounded-full border border-text bg-accent-solid text-[12px] font-semibold text-on-accent"
              >
                {initialsOf(userName)}
              </button>
            </>
          ) : (
            <>
              <button
                ref={accountMenu.button}
                type="button"
                aria-label={t.account.open}
                aria-expanded={accountOpen}
                aria-controls={accountId}
                onClick={() => setAccountOpen((o) => !o)}
                data-testid="account-open"
                className="studio-ghost flex h-[52px] min-w-0 flex-1 cursor-pointer items-center gap-[10px] rounded-[12px] px-[8px] text-start"
              >
                <span
                  aria-hidden
                  className="grid size-[32px] shrink-0 place-items-center rounded-full border border-text bg-accent-solid text-[12px] font-semibold text-on-accent"
                >
                  {initialsOf(userName)}
                </span>
                <span className="flex min-w-0 flex-col leading-[1.25]">
                  <span className="truncate text-[13px] font-semibold text-text">{userName}</span>
                  <span className="truncate text-[13px] text-muted">{roleLabel}</span>
                </span>
              </button>

              <Link
                href={settingsHref}
                aria-label={t.account.settings}
                data-testid="settings-link"
                className="studio-ghost grid size-[44px] shrink-0 place-items-center rounded-[12px] text-muted"
              >
                <GearSixIcon size={19} aria-hidden />
              </Link>
            </>
          )}

          {accountOpen && (
            <div
              id={accountId}
              role="dialog"
              aria-label={t.account.open}
              data-testid="account"
              className={cn(
                'pop-in-start absolute z-50 flex w-[224px] flex-col gap-0.5 rounded-[14px] border border-line-strong bg-raised p-1.5 shadow-panel',
                folded ? 'start-full bottom-0 ms-2' : 'start-0 bottom-full mb-2',
              )}
            >
              <Link
                href={settingsHref}
                onClick={() => setAccountOpen(false)}
                className="studio-ghost flex h-[40px] items-center gap-3 rounded-[8px] px-3 text-[13px] font-medium text-text"
              >
                <GearSixIcon size={18} aria-hidden className="text-muted" />
                {t.account.settings}
              </Link>
              {signedIn && (
                <form action="/logout" method="post">
                  <button
                    type="submit"
                    data-testid="sign-out"
                    className="studio-ghost flex h-[40px] w-full cursor-pointer items-center gap-3 rounded-[8px] px-3 text-start text-[13px] font-medium text-text"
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
