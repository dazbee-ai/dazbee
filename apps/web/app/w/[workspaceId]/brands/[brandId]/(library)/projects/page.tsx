// The Projects page (`/w/[workspaceId]/brands/[brandId]/projects`, mock `03-projects`): the active
// and archived projects, each with its latest designs.
import { notFound } from 'next/navigation'

import { LibraryShell } from '@/components/library/library-shell.tsx'
import { latestDesignsByProject } from '@/components/projects/project-cards.ts'
import { ProjectsGrid } from '@/components/projects/projects-grid.tsx'
import { getRole, listBrands, listDesigns } from '@/lib/server/api.ts'
import { getProjects } from '@/lib/server/projects.ts'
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

  const [active, archived, designs] = await Promise.all([
    getProjects(workspaceId, brand.id, 'false'),
    getProjects(workspaceId, brand.id, 'true'),
    listDesigns(workspaceId, brand.id),
  ])

  return (
    <LibraryShell>
      <ProjectsGrid
        workspaceId={workspaceId}
        brandId={brand.id}
        active={active}
        archived={archived}
        projectDesigns={Object.fromEntries(latestDesignsByProject(designs))}
        canEdit={canChange(role)}
        startNew={startNew === '1'}
      />
    </LibraryShell>
  )
}
