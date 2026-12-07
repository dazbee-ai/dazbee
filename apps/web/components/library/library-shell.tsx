// The app outside the editor and the board: inside a brand, `LibraryFrame` draws the Studio sidebar
// (248 px, or folded to the 84 px rail) beside the page; on workspace-level screens without an active
// brand (Brands list, Welcome, workspace Settings), it draws a clean top header bar instead.
import { cookies } from 'next/headers'
import type { ReactNode } from 'react'

import type { ProjectSummary } from '@dazbee/schema'

import { AiNote } from '@/components/ui/ai-note.tsx'
import type { BrandWords } from '@/lib/i18n/index.ts'
import { getAccess, getMe, getWorkspace, getWorkspaceUsage, listBrands, listProjects } from '@/lib/server/api.ts'
import { SESSION_COOKIE } from '@/lib/server/sign-in.ts'
import { canAddBrand } from '@/lib/settings-rights.ts'
import { foldPick, SIDEBAR_CAN_UNFOLD, SIDEBAR_FOLD_KEY } from '@/lib/sidebar-fold.ts'

import { RulerCanvas } from './canvas-rulers.tsx'
import { StudioSidebar } from './studio-sidebar.tsx'
import { WorkspaceTopBar } from './workspace-top-bar.tsx'

/** A page's content inside the Studio frame, on the Studio backdrop. */
export function LibraryShell({
  children,
  rulersTarget,
}: {
  children: ReactNode
  /** CSS selector of the main content box to align optional Studio canvas rulers against. */
  rulersTarget?: string | undefined
}) {
  if (rulersTarget) {
    return (
      <RulerCanvas targetSelector={rulersTarget} className="studio-hero-bg w-full flex-1">
        <main className="relative z-5 mx-auto w-full min-w-0 max-w-360 px-8 pt-10 pb-12 md:px-10 md:pt-12 md:pb-12">
          {children}
        </main>
      </RulerCanvas>
    )
  }
  return (
    <div className="studio-hero-bg w-full flex-1">
      <main className="mx-auto w-full min-w-0 max-w-360 px-8 pt-7 pb-12 md:px-10 md:pt-9 md:pb-12">{children}</main>
    </div>
  )
}

/**
 * The frame workspace and brand pages outside the editor and the board share: the Studio sidebar
 * inside a brand, or a clean top header bar on workspace-level screens (Brands, Welcome, Settings).
 */
export async function LibraryFrame({
  words,
  workspaceId,
  brandId,
  children,
}: {
  /** The words for the workspace's brands. */
  words: BrandWords
  workspaceId: string
  /** The brand whose pages these are; none on workspace-level pages (Brands, Settings). */
  brandId?: string | undefined
  children: ReactNode
}) {
  const [jar, me, workspace, brands, access, usage, projects] = await Promise.all([
    cookies(),
    getMe(),
    getWorkspace(workspaceId),
    listBrands(workspaceId),
    getAccess(workspaceId),
    brandId
      ? getWorkspaceUsage(workspaceId).catch(() => ({ percentUsed: 0, resetsAt: null }))
      : Promise.resolve({ percentUsed: 0, resetsAt: null }),
    brandId && SIDEBAR_CAN_UNFOLD
      ? listProjects(workspaceId, brandId).catch((): ProjectSummary[] => [])
      : Promise.resolve([]),
  ])
  const activeBrand = brandId ? brands.find((brand) => brand.id === brandId) : undefined
  const userName = me.name || me.email
  const addsBrand = canAddBrand(access.role, access.limited)
  const signedIn = jar.has(SESSION_COOKIE)

  if (!activeBrand) {
    return (
      <div className="studio-hero-bg relative isolate flex min-h-dvh flex-col text-text">
        <WorkspaceTopBar
          workspace={workspace}
          workspaces={me.workspaces}
          userName={userName}
          userEmail={me.email}
          signedIn={signedIn}
        />
        <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">{children}</div>
        <AiNote />
      </div>
    )
  }

  return (
    <div className="relative isolate flex min-h-dvh bg-bg text-text">
      <StudioSidebar
        workspace={workspace}
        workspaces={me.workspaces}
        brands={brands}
        activeBrand={activeBrand}
        projects={projects}
        percentUsed={usage.percentUsed}
        userName={userName}
        userEmail={me.email}
        role={access.role}
        canAddBrand={addsBrand}
        signedIn={signedIn}
        words={words}
        initialFolded={foldPick(jar.get(SIDEBAR_FOLD_KEY)?.value) ?? false}
      />
      <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">{children}</div>
      <AiNote />
    </div>
  )
}
