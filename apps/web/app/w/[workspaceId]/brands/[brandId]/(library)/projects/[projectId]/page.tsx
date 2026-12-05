// Single Project hub page (`/w/[workspaceId]/brands/[brandId]/projects/[projectId]`, mock `03-project-page`).
// Shows the project's Board hero preview, Brief, Reference pictures, Project Designs, and movable Drafts.
import { notFound } from 'next/navigation'

import { LibraryShell } from '@/components/library/library-shell.tsx'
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
  const [board, projectDesigns, draftDesignList] = await Promise.all([
    project.boardId ? findBoard(workspaceId, brand.id, project.boardId) : Promise.resolve(null),
    listDesigns(workspaceId, brand.id, { projectId: project.id }),
    canEdit ? listDesigns(workspaceId, brand.id, { drafts: true }) : Promise.resolve([]),
  ])

  const [designsWithCovers, draftsWithCovers]: [ProjectDesignCard[], ProjectDesignCard[]] =
    await Promise.all([
      Promise.all(
        projectDesigns.map(async (design) => ({
          ...design,
          cover: await designCover(workspaceId, brand.id, design.id).catch(() => null),
        })),
      ),
      Promise.all(
        draftDesignList.map(async (design) => ({
          ...design,
          cover: await designCover(workspaceId, brand.id, design.id).catch(() => null),
        })),
      ),
    ])

  return (
    <LibraryShell place="project">
      <ProjectView
        workspaceId={workspaceId}
        brandId={brand.id}
        initialProject={project}
        board={board}
        initialDesigns={designsWithCovers}
        initialDrafts={draftsWithCovers}
        canEdit={canEdit}
      />
    </LibraryShell>
  )
}
