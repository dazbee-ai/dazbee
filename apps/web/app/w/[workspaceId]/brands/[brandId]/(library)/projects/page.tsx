import { notFound } from 'next/navigation'

import { LibraryShell } from '@/components/library/library-shell.tsx'
import { ProjectsGrid } from '@/components/projects/projects-grid.tsx'
import { getRole, listBrands } from '@/lib/server/api.ts'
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

  const [active, archived] = await Promise.all([
    getProjects(workspaceId, brand.id, 'false'),
    getProjects(workspaceId, brand.id, 'true'),
  ])

  return (
    <LibraryShell>
      <ProjectsGrid
        workspaceId={workspaceId}
        brandId={brand.id}
        active={active}
        archived={archived}
        canEdit={canChange(role)}
        startNew={startNew === '1'}
      />
    </LibraryShell>
  )
}
