// A brand's shared asset library: nested user folders and auto-folders (Projects, AI, Drafts)
// available across every project, board, and design in the brand.
import { notFound } from 'next/navigation'

import { BrandAssetsView } from '@/components/assets/brand-assets-view.tsx'
import { LibraryShell } from '@/components/library/library-shell.tsx'
import { getMessages } from '@/lib/i18n/server.ts'
import { getRole, listBrands } from '@/lib/server/api.ts'
import { canChange } from '@/lib/settings-rights.ts'

export const dynamic = 'force-dynamic'

export default async function BrandAssetsPage({
  params,
}: {
  params: Promise<{ workspaceId: string; brandId: string }>
}) {
  const { workspaceId, brandId } = await params
  const [t, brands, role] = await Promise.all([getMessages(), listBrands(workspaceId), getRole(workspaceId)])
  const brand = brands.find((b) => b.id === brandId)
  if (!brand) notFound()

  return (
    <LibraryShell>
      <BrandAssetsView
        workspaceId={workspaceId}
        brandId={brand.id}
        title={t.library.assets}
        canEdit={canChange(role)}
      />
    </LibraryShell>
  )
}
