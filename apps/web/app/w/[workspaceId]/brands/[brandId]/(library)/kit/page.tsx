// A brand's kit, as the Brand kit mock draws it: the page head with Read from website, then the kit's
// whole form laid out wide (logo, colours, fonts, voice and text styles, each change saved as it is
// made). A Reviewer sees the kit with nothing to change.
import { notFound } from 'next/navigation'

import { kitIsEmpty } from '@/components/brand-kit/kit-empty.ts'
import { KitPage } from '@/components/brand-kit/kit-page.tsx'
import { KitReadSite } from '@/components/brand-kit/kit-read-site.tsx'
import { KitUnreadable } from '@/components/brand-kit/kit-unreadable.tsx'
import { KitView } from '@/components/brand-kit/kit-view.tsx'
import { LibraryShell } from '@/components/library/library-shell.tsx'
import { PageHead } from '@/components/library/page-head.tsx'
import { Button } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { MagnifyingGlassIcon } from '@/components/ui/icons.tsx'
import { getMessages } from '@/lib/i18n/server.ts'
import { getBrandKit, getRole, listBrands } from '@/lib/server/api.ts'
import { canChange } from '@/lib/settings-rights.ts'

export const dynamic = 'force-dynamic'

export default async function BrandKitPage({ params }: { params: Promise<{ workspaceId: string; brandId: string }> }) {
  const { workspaceId, brandId } = await params
  const [t, brands, role] = await Promise.all([getMessages(), listBrands(workspaceId), getRole(workspaceId)])
  const brand = brands.find((b) => b.id === brandId)
  if (!brand) notFound()
  const changes = canChange(role)
  const kit = await getBrandKit(workspaceId, brand.id)

  return (
    <LibraryShell>
      <PageHead title={t.home.brandKit} meta={brand.name}>
        {changes && (
          <KitReadSite
            workspaceId={workspaceId}
            brandId={brand.id}
            trigger={
              <Button variant="secondary" size="lg" className="ps-3.5">
                <MagnifyingGlassIcon size={16} aria-hidden />
                {t.library.kitPage.readSite}
              </Button>
            }
          />
        )}
      </PageHead>
      <div className="mt-6">
        {changes ? (
          <KitPage workspaceId={workspaceId} brandId={brand.id} brandName={brand.name} kit={kit} />
        ) : !kit ? (
          <KitUnreadable brandId={brand.id} />
        ) : kitIsEmpty(kit) ? (
          <EmptyState art="kit" title={t.library.emptyKit.title} line={t.library.review.emptyKit} />
        ) : (
          <KitView t={t} workspaceId={workspaceId} brandId={brand.id} kit={kit} />
        )}
      </div>
    </LibraryShell>
  )
}
