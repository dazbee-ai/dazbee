// Projects overview page (`/w/[workspaceId]/brands/[brandId]/projects`, mock `02-projects`).
// Loads active + archived projects, board section counts, and loose drafts (designs & boards).
import { notFound } from 'next/navigation'

import { LibraryShell } from '@/components/library/library-shell.tsx'
import { type DraftDesignCard, ProjectsGrid } from '@/components/projects/projects-grid.tsx'
import { designCover, getRole, listBrands, listDesigns } from '@/lib/server/api.ts'
import { getProjects, listBoards } from '@/lib/server/projects.ts'
import { canChange } from '@/lib/settings-rights.ts'

export const dynamic = 'force-dynamic'

export default async function ProjectsPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string; brandId: string }>
  searchParams: Promise<{ new?: string }>
}) {
  const [{ workspaceId, brandId }, { new: startNew }] = await Promise.all([params, searchParams])
  const [brands, role] = await Promise.all([listBrands(workspaceId), getRole(workspaceId)])
  const brand = brands.find((item) => item.id === brandId)
  if (!brand) notFound()

  const [activeProjects, archivedProjects, allBoards, draftDesignList] = await Promise.all([
    getProjects(workspaceId, brand.id, 'false'),
    getProjects(workspaceId, brand.id, 'true'),
    listBoards(workspaceId, brand.id),
    listDesigns(workspaceId, brand.id, { drafts: true }),
  ])

  const sectionCounts: Record<string, number> = {}
  const draftBoards = []
  for (const board of allBoards) {
    sectionCounts[board.id] = board.sectionCount
    if (board.projectId === null) draftBoards.push(board)
  }

  const draftDesigns: DraftDesignCard[] = await Promise.all(
    draftDesignList.map(async (design) => ({
      ...design,
      cover: await designCover(workspaceId, brand.id, design.id).catch(() => null),
    })),
  )

  return (
    <LibraryShell place="projects">
      <ProjectsGrid
        workspaceId={workspaceId}
        brandId={brand.id}
        initialActive={activeProjects}
        initialArchived={archivedProjects}
        sectionCounts={sectionCounts}
        draftDesigns={draftDesigns}
        draftBoards={draftBoards}
        canEdit={canChange(role)}
        startNew={startNew === '1'}
      />
    </LibraryShell>
  )
}
