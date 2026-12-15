// Full-screen Board canvas page (`/w/[workspaceId]/brands/[brandId]/boards/[boardId]`, mock `04-board`).
// Loads the opened Board, project breadcrumb, user access role, and renders the CanvasKit BoardStage
// alongside the collapsed Studio sidebar rail.
import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'

import { BoardStage } from '@/components/board/board-stage.tsx'
import { StudioSidebar } from '@/components/library/studio-sidebar.tsx'
import { boardPath } from '@/lib/brand-routes.ts'
import { brandWords } from '@/lib/i18n/index.ts'
import { getMessages } from '@/lib/i18n/server.ts'
import { getAccess, getMe, getWorkspace, getWorkspaceUsage, listBrands, listProjects } from '@/lib/server/api.ts'
import { findBoard, findProject } from '@/lib/server/projects.ts'
import { SESSION_COOKIE } from '@/lib/server/sign-in.ts'
import { canAddBrand, canChange } from '@/lib/settings-rights.ts'
import { SIDEBAR_CAN_UNFOLD } from '@/lib/sidebar-fold.ts'

export const dynamic = 'force-dynamic'

export default async function BoardPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string; brandId: string; boardId: string }>
  searchParams: Promise<{ section?: string; from?: string }>
}) {
  const [{ workspaceId, brandId, boardId }, { section }] = await Promise.all([params, searchParams])

  if (
    workspaceId !== workspaceId.toLowerCase() ||
    brandId !== brandId.toLowerCase() ||
    boardId !== boardId.toLowerCase()
  ) {
    const base = boardPath(workspaceId.toLowerCase(), brandId.toLowerCase(), boardId.toLowerCase())
    redirect(section ? `${base}?section=${encodeURIComponent(section)}` : base)
  }

  const [jar, t, me, workspace, brands, access, usage, projects, board] = await Promise.all([
    cookies(),
    getMessages(),
    getMe(),
    getWorkspace(workspaceId),
    listBrands(workspaceId),
    getAccess(workspaceId),
    getWorkspaceUsage(workspaceId).catch(() => ({ percentUsed: 0, resetsAt: null })),
    SIDEBAR_CAN_UNFOLD ? listProjects(workspaceId, brandId).catch(() => []) : Promise.resolve([]),
    findBoard(workspaceId, brandId, boardId),
  ])

  const brand = brands.find((item) => item.id === brandId)
  if (!brand || !board) notFound()

  const project = board.projectId ? await findProject(workspaceId, brandId, board.projectId) : null

  return (
    <BoardStage
      workspaceId={workspaceId}
      brandId={brand.id}
      brandName={brand.name}
      boardId={board.id}
      boardName={board.name}
      projectId={project?.id ?? board.projectId}
      projectName={project?.name ?? null}
      projectHasBrief={Boolean(project?.brief.trim())}
      initialContent={board.content}
      initialAccess={canChange(access.role) ? 'edit' : 'view'}
      syncUrl={process.env.SYNC_URL ?? 'ws://localhost:1234'}
      userName={me.name || me.email}
      initialSectionId={section}
      rail={
        <StudioSidebar
          workspace={workspace}
          workspaces={me.workspaces}
          brands={brands}
          activeBrand={brand}
          activeProjectId={project?.id ?? board.projectId}
          projects={projects}
          percentUsed={usage.percentUsed}
          userName={me.name || me.email}
          userEmail={me.email}
          role={access.role}
          canAddBrand={canAddBrand(access.role, access.limited)}
          signedIn={jar.has(SESSION_COOKIE)}
          words={brandWords(t)}
          initialFolded
          remember={false}
        />
      }
    />
  )
}
