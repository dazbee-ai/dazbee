// The project page (`/w/[workspaceId]/brands/[brandId]/projects/[projectId]`, mock `03-projects`):
// the board's mini view, worked out here so the board's whole content stays on the server, the brief,
// the project's designs, and the project's assets.
import { notFound } from 'next/navigation'

import { LibraryShell } from '@/components/library/library-shell.tsx'
import { boardMiniView } from '@/components/projects/board-mini-view.ts'
import { type ProjectDesignCard, ProjectView } from '@/components/projects/project-view.tsx'
import { designCover, getRole, listBrands, listDesigns } from '@/lib/server/api.ts'
import { findBoard, findProject } from '@/lib/server/projects.ts'
import { canChange } from '@/lib/settings-rights.ts'

export const dynamic = 'force-dynamic'

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ workspaceId: string; brandId: string; projectId: string }>
}) {
  const { workspaceId, brandId, projectId } = await params
  const [brands, role, project] = await Promise.all([
    listBrands(workspaceId),
    getRole(workspaceId),
    findProject(workspaceId, brandId, projectId),
  ])
  const brand = brands.find((item) => item.id === brandId)
  if (!brand || !project) notFound()

  const canEdit = canChange(role)
  const [board, projectDesigns] = await Promise.all([
    project.boardId ? findBoard(workspaceId, brand.id, project.boardId) : Promise.resolve(null),
    listDesigns(workspaceId, brand.id, { projectId: project.id }),
  ])

  const designs: ProjectDesignCard[] = await Promise.all(
    projectDesigns.map(async (design) => ({
      ...design,
      cover: await designCover(workspaceId, brand.id, design.id).catch(() => null),
    })),
  )

  return (
    <LibraryShell>
      <ProjectView
        workspaceId={workspaceId}
        brandId={brand.id}
        initialProject={project}
        boardView={board ? boardMiniView(board.content) : null}
        designs={designs}
        canEdit={canEdit}
      />
    </LibraryShell>
  )
}
