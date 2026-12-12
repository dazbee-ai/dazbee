// The app outside the editor and the board: `LibraryFrame` draws the Studio sidebar (folded to the
// 84 px rail, or 248 px when unfoldable) beside workspace-level and brand pages alike.
import { cookies } from 'next/headers'
import type { ReactNode } from 'react'

import type { ProjectSummary } from '@dazbee/schema'

import { AiNote } from '@/components/ui/ai-note.tsx'
import { LibraryClock } from '@/components/ui/library-clock.tsx'
import type { BrandWords } from '@/lib/i18n/index.ts'
import { getAccess, getMe, getWorkspace, getWorkspaceUsage, listBrands, listProjects } from '@/lib/server/api.ts'
import { SESSION_COOKIE } from '@/lib/server/sign-in.ts'
import { canAddBrand } from '@/lib/settings-rights.ts'
import { foldPick, SIDEBAR_CAN_UNFOLD, SIDEBAR_FOLD_KEY } from '@/lib/sidebar-fold.ts'

import { StudioSidebar } from './studio-sidebar.tsx'

/** A page's content inside the Studio frame, on the Studio backdrop. */
export function LibraryShell({ children }: { children: ReactNode }) {
  return (
    <div className="studio-hero-bg w-full flex-1">
      <main className="mx-auto w-full min-w-0 max-w-[108rem] px-7 pt-8 pb-12 md:px-12 md:pt-11 xl:px-14">
        {children}
      </main>
    </div>
  )
}

/** The frame workspace and brand pages outside the editor and the board share: the Studio sidebar. */
export async function LibraryFrame({
  words,
  workspaceId,
  brandId,
  children,
}: {
  /** The words for the workspace's brands. */
  words: BrandWords
  workspaceId: string
  /** The brand whose pages these are; none on workspace-level pages (Brands, Welcome, Settings). */
  brandId?: string | undefined
  children: ReactNode
}) {
  const [jar, me, workspace, brands, access, usage, projects] = await Promise.all([
    cookies(),
    getMe(),
    getWorkspace(workspaceId),
    listBrands(workspaceId),
    getAccess(workspaceId),
    getWorkspaceUsage(workspaceId).catch(() => ({ percentUsed: 0, resetsAt: null })),
    brandId && SIDEBAR_CAN_UNFOLD
      ? listProjects(workspaceId, brandId).catch((): ProjectSummary[] => [])
      : Promise.resolve([]),
  ])
  const activeBrand = brandId ? brands.find((brand) => brand.id === brandId) : undefined
  const userName = me.name || me.email
  const addsBrand = canAddBrand(access.role, access.limited)
  const signedIn = jar.has(SESSION_COOKIE)

  return (
    <div className="studio-workspace relative isolate flex min-h-dvh bg-bg text-text">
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
      <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">
        <LibraryClock initialTime={Date.now()}>{children}</LibraryClock>
      </div>
      <AiNote />
    </div>
  )
}
