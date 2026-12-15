// Brand Home Feeds page at /w/[workspaceId]/brands/[brandId]/feeds: manage reusable brand feeds,
// upload CSV catalogs, and edit columns/rows without mutating individual designs.
import { notFound } from 'next/navigation'

import { BrandFeedsPage } from '@/components/brands/feeds-page.tsx'
import { LibraryShell } from '@/components/library/library-shell.tsx'
import { getRole, listBrands } from '@/lib/server/api.ts'
import { listFeeds } from '@/lib/server/feeds-api.ts'
import { canChange } from '@/lib/settings-rights.ts'

export const dynamic = 'force-dynamic'

export default async function FeedsRoute({ params }: { params: Promise<{ workspaceId: string; brandId: string }> }) {
  const { workspaceId, brandId } = await params
  const [brands, role, feeds] = await Promise.all([
    listBrands(workspaceId),
    getRole(workspaceId),
    listFeeds(workspaceId, brandId),
  ])
  const brand = brands.find((b) => b.id === brandId)
  if (!brand) notFound()

  return (
    <LibraryShell>
      <BrandFeedsPage workspaceId={workspaceId} brandId={brand.id} initialFeeds={feeds} canEdit={canChange(role)} />
    </LibraryShell>
  )
}
