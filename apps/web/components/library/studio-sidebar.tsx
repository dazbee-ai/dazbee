'use client'

// The Studio sidebar, as the mocks draw it (mocks/02-home, and folded to the rail in mocks/04-board):
// the Dazbee mark with search and fold, the brand (or, before a brand is open, the workspace) and its
// switcher, Home, Projects, Templates and Brand kit, the brand's projects with the current one marked,
// this month's usage as a meter, and the person with their account menu and Settings. Folded, it is
// the 84 px rail: the mark (which opens it again), the brand's square, the four pages as labelled
// tiles, the usage ring, Settings and the person.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'

import type { BrandSummary, MemberRole, ProjectSummary, WorkspaceSummary } from '@dazbee/schema'

import { Avatar } from '@/components/ui/avatar.tsx'
import { DazbeeMark } from '@/components/ui/dazbee-mark.tsx'
import {
  FolderIcon,
  GearSixIcon,
  HouseIcon,
  type Icon,
  MagnifyingGlassIcon,
  PaletteIcon,
  PlusIcon,
  SidebarCollapseIcon,
  SquaresFourIcon,
} from '@/components/ui/icons.tsx'
import { MENU_ITEM } from '@/components/ui/looks.ts'
import { Popover } from '@/components/ui/popover.tsx'
import { brandPath, workspacePath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { type BrandWords, format } from '@/lib/i18n/index.ts'
import { foldCookie, foldCookieValue, foldPick, SIDEBAR_FOLD_KEY } from '@/lib/sidebar-fold.ts'
import { isNavCurrent, type NavTarget } from '@/lib/sidebar-nav.ts'

import { AccountMenu } from './account-menu.tsx'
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
  userEmail?: string | undefined
  role: MemberRole
  canAddBrand: boolean
  signedIn: boolean
  words: BrandWords
  /** Whether it starts folded: the person's pick as the server read it, or always on the Board. */
  initialFolded?: boolean
  /** Whether folding it is kept as the person's pick for every page; the Board starts folded each time. */
  remember?: boolean
}

/** A page the sidebar links to. */
interface NavItem extends NavTarget {
  key: string
  label: string
  icon: Icon
}

/** A quiet button of the sidebar's top row: 40 × 44, muted, lit on hover. */
const TOP_BUTTON = 'studio-ghost grid h-11 w-10 shrink-0 cursor-pointer place-items-center rounded-xl text-muted'
/** A labelled tile of the rail: 68 × 60, its icon over its name. */
const RAIL_TILE =
  'studio-ghost flex h-15 w-17 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-[0.875rem] text-[0.6875rem] font-medium'

/** The narrowest screen the sidebar opens on by itself, where the person hasn't picked. */
const NARROW = '(max-width: 1023px)'

/**
 * Whether the sidebar is folded, and the way to fold or open it. Where it remembers, the pick goes in
 * the cookie the server reads for the first paint and in localStorage; a pick kept only in
 * localStorage, by an earlier tab, is moved into the cookie; with no pick it follows the screen.
 */
function useFold(initialFolded: boolean, remember: boolean) {
  const [folded, setFolded] = useState(initialFolded)
  useEffect(() => {
    if (!remember || foldPick(foldCookieValue(document.cookie)) !== null) return
    let kept: boolean | null = null
    try {
      kept = foldPick(localStorage.getItem(SIDEBAR_FOLD_KEY))
    } catch {
      // Storage can be blocked; the screen decides then.
    }
    if (kept !== null) {
      document.cookie = foldCookie(kept)
      setFolded(kept)
      return
    }
    const narrow = window.matchMedia(NARROW)
    const follow = () => setFolded(narrow.matches)
    follow()
    narrow.addEventListener('change', follow)
    return () => narrow.removeEventListener('change', follow)
  }, [remember])
  const set = (next: boolean) => {
    setFolded(next)
    if (!remember) return
    document.cookie = foldCookie(next)
    try {
      localStorage.setItem(SIDEBAR_FOLD_KEY, next ? '1' : '0')
    } catch {
      // The cookie keeps the pick.
    }
  }
  return [folded, set] as const
}

export function StudioSidebar({
  workspace,
  workspaces,
  brands,
  activeBrand,
  projects = [],
  percentUsed,
  userName,
  userEmail,
  role,
  canAddBrand,
  signedIn,
  words,
  initialFolded = false,
  remember = true,
}: StudioSidebarProps) {
  const t = useMessages()
  const pathname = usePathname()
  const [folded, setFolded] = useFold(initialFolded, remember)

  const brandId = activeBrand?.id
  const settingsBase = workspacePath(workspace.id, 'settings')
  const settingsHref = brandId ? `${settingsBase}?brand=${encodeURIComponent(brandId)}` : settingsBase
  const usageHref = `${settingsHref}${brandId ? '&' : '?'}tab=usage`

  const navItems = useMemo<NavItem[]>(() => {
    // Before the workspace's first brand, its page is Welcome, which the sidebar calls Home.
    if (!brandId && brands.length === 0)
      return [
        {
          key: 'home',
          href: workspacePath(workspace.id),
          label: t.library.home,
          icon: HouseIcon,
          exact: true,
          also: [workspacePath(workspace.id, 'welcome')],
        },
        { key: 'settings', href: settingsBase, label: t.library.settings, icon: GearSixIcon, exact: false },
      ]
    if (!brandId)
      return [
        { key: 'brands', href: workspacePath(workspace.id), label: words.title, icon: SquaresFourIcon, exact: true },
        { key: 'settings', href: settingsBase, label: t.library.settings, icon: GearSixIcon, exact: false },
      ]
    const page = (key: string, label: string, icon: Icon, path?: string): NavItem => ({
      key,
      href: path ? brandPath(workspace.id, brandId, path) : brandPath(workspace.id, brandId),
      label,
      icon,
      exact: !path,
    })
    return [
      { ...page('home', t.library.home, HouseIcon), also: [brandPath(workspace.id, brandId, 'designs')] },
      page('projects', t.library.projects, FolderIcon, 'projects'),
      page('templates', t.library.templates, SquaresFourIcon, 'templates'),
      page('kit', t.home.brandKit, PaletteIcon, 'kit'),
    ]
  }, [brandId, brands.length, workspace.id, words.title, settingsBase, t])

  const isActive = (item: NavItem) => isNavCurrent(pathname, item)
  // Settings in the nav (no brand open) is the page the gear opens too, so the gear says so once.
  const settingsCurrent = pathname.startsWith(settingsBase)
  const account = {
    workspaceId: workspace.id,
    brandId,
    brandName: activeBrand?.name,
    name: userName,
    email: userEmail,
    signedIn,
  }

  return (
    <nav
      aria-label={t.library.sidebar.nav}
      data-testid="studio-sidebar"
      data-folded={folded || undefined}
      className={cn(
        'sticky top-0 z-30 flex h-dvh shrink-0 flex-col overflow-hidden border-e border-side-edge bg-side text-text transition-[width] duration-[var(--chrome)] ease-[var(--ease-out)]',
        folded ? 'w-21' : 'w-62',
      )}
    >
      {folded ? (
        <div className="flex h-full flex-col items-center gap-1 py-3.5">
          <button
            type="button"
            aria-label={t.library.sidebar.unfold}
            title={t.library.sidebar.unfold}
            onClick={() => setFolded(false)}
            data-testid="sidebar-unfold"
            className="studio-ghost grid h-11 w-13 shrink-0 cursor-pointer place-items-center rounded-xl"
          >
            <DazbeeMark ringed className="h-5.75 w-5.5" />
          </button>
          <SidebarBrandSwitcher
            workspace={workspace}
            workspaces={workspaces}
            brands={brands}
            activeBrand={activeBrand}
            canAddBrand={canAddBrand}
            words={words}
            folded
          />
          {navItems.map((item) => (
            <RailLink key={item.key} item={item} current={isActive(item)} />
          ))}
          <div className="flex-1" />
          <UsageMeter percentUsed={percentUsed} href={usageHref} compact />
          {brandId && (
            <Link
              href={settingsHref}
              aria-current={settingsCurrent ? 'page' : undefined}
              data-testid="settings-link"
              className={cn(RAIL_TILE, settingsCurrent ? 'bg-cur text-text' : 'text-muted')}
            >
              <GearSixIcon aria-hidden className="size-5" />
              {t.library.settings}
            </Link>
          )}
          <AccountMenu
            {...account}
            place={{ side: 'right', align: 'end', sideOffset: 8 }}
            trigger={
              <button
                type="button"
                aria-label={t.account.open}
                data-testid="account-open"
                className="mt-1.5 cursor-pointer rounded-full transition-transform duration-[var(--chrome-fast)] ease-[var(--ease-out)] hover:scale-105 motion-reduce:transform-none"
              >
                <Avatar name={userName} size="lg" />
              </button>
            }
          />
        </div>
      ) : (
        <div className="flex h-full min-h-0 flex-col gap-0.5 px-3 py-3.5">
          <div className="flex h-11 shrink-0 items-center gap-2.5 ps-2.5">
            <Link
              href={brandId ? brandPath(workspace.id, brandId) : workspacePath(workspace.id)}
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg"
            >
              <DazbeeMark className="h-4.75 w-4.5" />
              <span className="truncate text-lead font-semibold tracking-[-0.02em] lowercase">{t.app.name}</span>
            </Link>
            <SidebarSearch
              navItems={navItems}
              workspaceId={workspace.id}
              brandId={brandId}
              projects={projects}
              brands={brands}
            />
            <button
              type="button"
              aria-label={t.library.sidebar.fold}
              title={t.library.sidebar.fold}
              onClick={() => setFolded(true)}
              data-testid="sidebar-fold"
              className={TOP_BUTTON}
            >
              <SidebarCollapseIcon aria-hidden className="size-4.5 rtl:-scale-x-100" />
            </button>
          </div>

          <SidebarBrandSwitcher
            workspace={workspace}
            workspaces={workspaces}
            brands={brands}
            activeBrand={activeBrand}
            canAddBrand={canAddBrand}
            words={words}
            folded={false}
          />

          {navItems.map((item) => (
            <NavLink key={item.key} item={item} current={isActive(item)} />
          ))}

          {activeBrand && (
            <ProjectList workspaceId={workspace.id} brand={activeBrand} projects={projects} pathname={pathname} />
          )}

          <div className="flex-1" />

          <UsageMeter percentUsed={percentUsed} href={usageHref} />

          <div className="flex shrink-0 items-center gap-1">
            <AccountMenu
              {...account}
              place={{ side: 'top', align: 'start', sideOffset: 6 }}
              trigger={
                <button
                  type="button"
                  aria-label={t.account.open}
                  data-testid="account-open"
                  className="studio-ghost flex h-13 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-xl px-2 text-start"
                >
                  <Avatar name={userName} size="md" />
                  <span className="flex min-w-0 flex-col text-ctl-sm leading-[1.25]">
                    <span className="truncate font-semibold text-text">{userName}</span>
                    <span className="truncate text-muted">{t.library.sidebar.roles[role]}</span>
                  </span>
                </button>
              }
            />
            <Link
              href={settingsHref}
              aria-label={t.account.settings}
              aria-current={settingsCurrent ? 'page' : undefined}
              data-testid="settings-link"
              className={cn(
                'studio-ghost grid size-11 shrink-0 place-items-center rounded-xl',
                settingsCurrent ? 'bg-cur text-text' : 'text-muted',
              )}
            >
              <GearSixIcon aria-hidden className="size-4.75" />
            </Link>
          </div>
        </div>
      )}
    </nav>
  )
}

/** A page of the full sidebar: 44 px, its icon and name, the current one on the light fill in bold. */
function NavLink({ item, current }: { item: NavItem; current: boolean }) {
  const { href, label, icon: ItemIcon } = item
  return (
    <Link
      href={href}
      aria-current={current ? 'page' : undefined}
      className={cn(
        'studio-ghost flex h-11 shrink-0 items-center gap-3 rounded-xl px-3 text-body',
        current ? 'bg-cur font-semibold text-text' : 'font-medium text-muted',
      )}
    >
      <ItemIcon aria-hidden className="size-4.5 shrink-0" />
      <span className="truncate">{label}</span>
    </Link>
  )
}

/** A page of the rail: a 68 × 60 tile, its icon over its name. */
function RailLink({ item, current }: { item: NavItem; current: boolean }) {
  const { href, label, icon: ItemIcon } = item
  return (
    <Link
      href={href}
      aria-current={current ? 'page' : undefined}
      className={cn(RAIL_TILE, current ? 'bg-cur text-text' : 'text-muted')}
    >
      <ItemIcon aria-hidden className="size-5" />
      <span className="max-w-full truncate px-1">{label}</span>
    </Link>
  )
}

/**
 * The brand's projects under "<brand> projects", each with its square marker and design count, the
 * current one's marker filled in cobalt and its name in bold; with none yet, "No projects yet" and
 * New project.
 */
function ProjectList({
  workspaceId,
  brand,
  projects,
  pathname,
}: {
  workspaceId: string
  brand: BrandSummary
  projects: readonly ProjectSummary[]
  pathname: string
}) {
  const t = useMessages()
  const s = t.library.sidebar
  const listHref = brandPath(workspaceId, brand.id, 'projects')
  return (
    <div className="mt-5.5 flex min-h-0 flex-col gap-0.5">
      <span className="mx-3 mb-1.5 truncate text-ctl-sm text-muted">
        {format(s.brandProjects, { brand: brand.name })}
      </span>
      {projects.length === 0 ? (
        <>
          <span className="mx-3 mb-1 text-ctl-sm text-muted">{s.noProjects}</span>
          <Link
            href={`${listHref}?new=1`}
            className="studio-ghost flex h-10 shrink-0 items-center gap-3 rounded-xl px-3 text-body text-muted"
          >
            <span aria-hidden className="grid w-4.5 shrink-0 place-items-center">
              <PlusIcon className="size-3.5" />
            </span>
            {s.newProject}
          </Link>
        </>
      ) : (
        <div className="-mx-1 flex min-h-0 flex-col gap-0.5 overflow-y-auto px-1">
          {projects.map((project) => {
            const href = brandPath(workspaceId, brand.id, 'projects', project.id)
            const current = pathname === href || pathname.startsWith(`${href}/`)
            return (
              <Link
                key={project.id}
                href={href}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'studio-ghost flex h-10 shrink-0 items-center gap-3 rounded-xl px-3 text-body text-text',
                  current ? 'bg-cur font-semibold' : 'font-normal',
                )}
              >
                <span aria-hidden className="grid w-4.5 shrink-0 place-items-center">
                  <span
                    className={cn(
                      'size-2 rounded-[0.125rem] border-[1.5px] border-text',
                      current ? 'bg-accent' : 'bg-transparent',
                    )}
                  />
                </span>
                <span title={project.name} className="min-w-0 flex-1 truncate">
                  {project.name}
                </span>
                <span className="font-mono text-label font-normal text-muted tabular-nums">{project.designCount}</span>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * The search button of the sidebar's top row and the quick jump it opens: the brand's pages, its
 * projects and the workspace's brands, filtered by what is typed.
 */
function SidebarSearch({
  navItems,
  workspaceId,
  brandId,
  projects,
  brands,
}: {
  navItems: readonly NavItem[]
  workspaceId: string
  brandId: string | undefined
  projects: readonly ProjectSummary[]
  brands: readonly BrandSummary[]
}) {
  const t = useMessages()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const links = useMemo(
    () => [
      ...navItems.map((item) => ({ id: item.key, label: item.label, href: item.href })),
      ...(brandId
        ? [
            { id: 'designs', label: t.library.designs, href: brandPath(workspaceId, brandId, 'designs') },
            ...projects.map((p) => ({
              id: `project-${p.id}`,
              label: p.name,
              href: brandPath(workspaceId, brandId, 'projects', p.id),
            })),
          ]
        : []),
      ...brands.map((b) => ({ id: `brand-${b.id}`, label: b.name, href: brandPath(workspaceId, b.id) })),
    ],
    [navItems, brandId, workspaceId, projects, brands, t.library.designs],
  )
  const q = query.trim().toLowerCase()
  const shown = (q ? links.filter((link) => link.label.toLowerCase().includes(q)) : links).slice(0, 8)
  const close = (next: boolean) => {
    setOpen(next)
    if (!next) setQuery('')
  }
  return (
    <Popover
      open={open}
      onOpenChange={close}
      label={t.library.sidebar.search}
      testId="sidebar-search"
      className="w-70 p-1.5"
      trigger={
        <button
          type="button"
          aria-label={t.library.sidebar.search}
          title={t.library.sidebar.search}
          className={TOP_BUTTON}
        >
          <MagnifyingGlassIcon aria-hidden className="size-4.5" />
        </button>
      }
    >
      <label className="flex h-9.5 items-center gap-2 rounded-[0.625rem] border border-line bg-field px-2.5 focus-within:border-accent">
        <MagnifyingGlassIcon aria-hidden className="size-3.75 shrink-0 text-muted" />
        <input
          name="sidebar-search"
          type="search"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.library.sidebar.searchPlaceholder}
          aria-label={t.library.sidebar.search}
          className="w-full min-w-0 bg-transparent text-body text-text outline-none placeholder:text-muted"
        />
      </label>
      <div className="mt-1.5 flex flex-col gap-0.5">
        {shown.length === 0 ? (
          <p className="px-2.5 py-3 text-center text-label text-muted">{t.library.sidebar.noMatches}</p>
        ) : (
          shown.map((link) => (
            <Link
              key={link.id}
              href={link.href}
              onClick={() => close(false)}
              className={cn(MENU_ITEM, 'justify-start')}
            >
              <span className="truncate">{link.label}</span>
            </Link>
          ))
        )}
      </div>
    </Popover>
  )
}
