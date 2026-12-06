// The Projects page (`/w/[workspaceId]/brands/[brandId]/projects`, mock `03-projects`): the active
// and archived projects, each with its latest designs, and the brand's draft designs and boards.
import { notFound } from 'next/navigation'

import { LibraryShell } from '@/components/library/library-shell.tsx'
import { latestDesignsByProject } from '@/components/projects/project-cards.ts'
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

  const [active, archived, boards, designs] = await Promise.all([
    getProjects(workspaceId, brand.id, 'false'),
    getProjects(workspaceId, brand.id, 'true'),
    listBoards(workspaceId, brand.id, { drafts: true }),
    listDesigns(workspaceId, brand.id),
  ])

  const draftDesigns: DraftDesignCard[] = await Promise.all(
    designs
      .filter((design) => !design.projectId)
      .map(async (design) => ({
        ...design,
        cover: await designCover(workspaceId, brand.id, design.id).catch(() => null),
      })),
  )

  return (
    <LibraryShell>
      <ProjectsGrid
        workspaceId={workspaceId}
        brandId={brand.id}
        active={active}
        archived={archived}
        projectDesigns={Object.fromEntries(latestDesignsByProject(designs))}
        draftDesigns={draftDesigns}
        draftBoards={boards}
        canEdit={canChange(role)}
        startNew={startNew === '1'}
      />
    </LibraryShell>
  )
}
