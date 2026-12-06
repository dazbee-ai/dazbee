// The app outside the editor and the board: the layout's `LibraryFrame` draws the Studio sidebar
// (248 px, or folded to the 84 px rail as the person picked) beside the page, and each page draws its
// content inside `LibraryShell`.
import { cookies } from 'next/headers'
import type { ReactNode } from 'react'

import type { ProjectSummary } from '@dazbee/schema'

import { AiNote } from '@/components/ui/ai-note.tsx'
import type { BrandWords } from '@/lib/i18n/index.ts'
import { getAccess, getMe, getWorkspace, getWorkspaceUsage, listBrands, listProjects } from '@/lib/server/api.ts'
import { SESSION_COOKIE } from '@/lib/server/sign-in.ts'
import { canAddBrand } from '@/lib/settings-rights.ts'
import { foldPick, SIDEBAR_FOLD_KEY } from '@/lib/sidebar-fold.ts'

import { StudioSidebar } from './studio-sidebar.tsx'

/** A page's content beside the sidebar, on the Studio backdrop. */
export function LibraryShell({ children }: { children: ReactNode }) {
  return (
    <div className="studio-hero-bg min-h-dvh w-full">
      <main className="mx-auto w-full min-w-0 max-w-360 px-5 pt-7 pb-12 sm:px-8 md:px-10 md:pt-9 md:pb-12">
        {children}
      </main>
    </div>
  )
}

/**
 * The frame workspace and brand pages outside the editor and the board share: the Studio sidebar on
 * the start side, folded as the person last picked, and `<AiNote />` notifications.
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
        userEmail={me.email}
        role={access.role}
        canAddBrand={canAddBrand(access.role, access.limited)}
        signedIn={jar.has(SESSION_COOKIE)}
        words={words}
        initialFolded={foldPick(jar.get(SIDEBAR_FOLD_KEY)?.value) ?? false}
      />
      <div className="min-w-0 flex-1 overflow-x-clip">{children}</div>
      <AiNote />
    </div>
  )
}
