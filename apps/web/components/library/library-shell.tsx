// The app outside the editor & board: the persistent collapsible Studio sidebar (248px ↔ 84px rail)
// rendered by the layout's `LibraryFrame`, while each page renders its content inside `LibraryShell`.
// `LibraryHeader` stays available for focused standalone pages like Onboarding (`/welcome`).
import { cookies } from 'next/headers'
import Link from 'next/link'
import type { ReactNode } from 'react'

import type { BrandSummary, ProjectSummary, WorkspaceSummary } from '@dazbee/schema'

import { AiNote } from '@/components/ui/ai-note.tsx'
import { DazbeeMark } from '@/components/ui/dazbee-mark.tsx'
import { workspacePath } from '@/lib/brand-routes.ts'
import { showsWorkspaceList } from '@/lib/home.ts'
import type { BrandWords, Messages } from '@/lib/i18n/index.ts'
import { getAccess, getMe, getWorkspace, getWorkspaceUsage, listBrands, listProjects } from '@/lib/server/api.ts'
import { SESSION_COOKIE } from '@/lib/server/sign-in.ts'
import { canAddBrand } from '@/lib/settings-rights.ts'

import { AccountMenu } from './account-menu.tsx'
import { StudioSidebar } from './studio-sidebar.tsx'
import { WorkspaceSwitcher } from './workspace-switcher.tsx'

/** Where the page says you are. */
export type LibraryPlace = 'home' | 'brands' | 'settings' | 'designs' | 'templates' | 'kit' | 'projects' | 'project'

/** Page container inside the Studio shell. */
export async function LibraryShell({
  children,
}: {
  t?: Messages
  words?: BrandWords
  workspace?: WorkspaceSummary
  brands?: BrandSummary[]
  activeBrandId?: string
  showBrands?: boolean
  place?: LibraryPlace
  children: ReactNode
}) {
  return (
    <div className="studio-hero-bg min-h-dvh w-full">
      <main className="mx-auto w-full min-w-0 max-w-[1440px] px-5 pt-7 pb-12 sm:px-8 md:px-[40px] md:pt-[36px] md:pb-[48px]">
        {children}
      </main>
    </div>
  )
}

/**
 * The persistent outer frame shared by workspace and brand pages outside the editor and board:
 * renders the collapsible Studio sidebar on the start side and `<AiNote />` notifications.
 */
export async function LibraryFrame({
  words,
  workspaceId,
  brandId,
  children,
}: {
  t?: Messages
  /** The words for the workspace's brands. */
  words: BrandWords
  workspaceId: string
  /** The brand whose pages these are; none on workspace-level pages (Brands, Settings). */
  brandId?: string
  recentCount?: number
  children: ReactNode
}) {
  const [jar, me, workspace, brands, access, usage, projects] = await Promise.all([
    cookies(),
    getMe(),
    getWorkspace(workspaceId),
    listBrands(workspaceId),
    getAccess(workspaceId),
    getWorkspaceUsage(workspaceId).catch(() => ({ percentUsed: 0, resetsAt: null })),
    brandId ? listProjects(workspaceId, brandId).catch((): ProjectSummary[] => []) : Promise.resolve([]),
  ])
  const activeBrand = brandId ? brands.find((brand) => brand.id === brandId) : undefined

  return (
    <div className="relative isolate flex min-h-dvh bg-bg text-text">
      <StudioSidebar
        workspace={workspace}
        workspaces={me.workspaces}
        brands={brands}
        activeBrand={activeBrand}
        projects={projects}
        percentUsed={usage.percentUsed}
        userName={me.name || me.email}
        role={access.role}
        canAddBrand={canAddBrand(access.role, access.limited)}
        signedIn={jar.has(SESSION_COOKIE)}
        words={words}
      />
      <div className="min-w-0 flex-1 overflow-x-clip">{children}</div>
      <AiNote />
    </div>
  )
}

/**
 * Minimal standalone header for pages outside the main sidebar shell (such as Onboarding `/welcome`).
 */
export async function LibraryHeader({
  t,
  workspace,
  brandId,
  children,
}: {
  t: Messages
  workspace: WorkspaceSummary
  brandId?: string | undefined
  children: ReactNode
}) {
  const [jar, me] = await Promise.all([cookies(), getMe()])
  return (
    <header className="relative z-30 flex h-[4.5rem] items-center gap-2 border-b border-line bg-bg px-6">
      <Link
        href={workspacePath(workspace.id)}
        aria-label={t.app.name}
        className="flex h-9 shrink-0 items-center gap-2.5 rounded-row px-1.5 hover:bg-hover"
      >
        <DazbeeMark size={18} />
        <span className="text-[17px] font-semibold tracking-[-0.02em] lowercase">{t.app.name}</span>
      </Link>
      <div className="flex min-w-0 items-center gap-1 text-small">
        {showsWorkspaceList(me.workspaces) && (
          <>
            <WorkspaceSwitcher t={t} workspaces={me.workspaces} currentId={workspace.id} />
            <span aria-hidden className="text-subtle">
              /
            </span>
          </>
        )}
        {children}
      </div>
      <span className="ms-auto">
        <AccountMenu
          workspaceId={workspace.id}
          brandId={brandId}
          name={me.name || me.email}
          signedIn={jar.has(SESSION_COOKIE)}
        />
      </span>
    </header>
  )
}
