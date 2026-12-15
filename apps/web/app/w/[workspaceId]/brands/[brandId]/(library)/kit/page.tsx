// A brand's kit: the scan of the brand's website, the kit's whole form laid out wide (logo, colours, fonts, voice and
// text styles, each change saved as it is made) and the brand profile the scan wrote. A Reviewer sees the kit and
// the profile with nothing to change.
import { notFound } from 'next/navigation'

import type { BrandProfileView, BrandScanStatus } from '@dazbee/schema'

import { kitIsEmpty } from '@/components/brand-kit/kit-empty.ts'
import { KitPage } from '@/components/brand-kit/kit-page.tsx'
import { KitUnreadable } from '@/components/brand-kit/kit-unreadable.tsx'
import { KitView } from '@/components/brand-kit/kit-view.tsx'
import { LibraryShell } from '@/components/library/library-shell.tsx'
import { PageHead } from '@/components/library/page-head.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { getMessages } from '@/lib/i18n/server.ts'
import { getBrandKit, getRole, listBrands } from '@/lib/server/api.ts'
import { getBrandProfile, getBrandScan } from '@/lib/server/brand-scan.ts'
import { canChange } from '@/lib/settings-rights.ts'

export const dynamic = 'force-dynamic'

/** What the page shows when the brand's scan can't be read: scanning off, nothing learned. */
const NO_SCAN: { status: BrandScanStatus; view: BrandProfileView } = {
  status: { state: 'off', job: null, stages: [], failure: null, createdAt: null, endedAt: null, nextAt: null },
  view: { website: null, profile: null, unmatchedFonts: [], accounts: null, pastAds: [], productsFeed: null },
}

export default async function BrandKitPage({ params }: { params: Promise<{ workspaceId: string; brandId: string }> }) {
  const { workspaceId, brandId } = await params
  const [t, brands, role] = await Promise.all([getMessages(), listBrands(workspaceId), getRole(workspaceId)])
  const brand = brands.find((b) => b.id === brandId)
  if (!brand) notFound()
  const changes = canChange(role)
  const [kit, status, view] = await Promise.all([
    getBrandKit(workspaceId, brand.id),
    getBrandScan(workspaceId, brand.id, { signIn: false }).catch(() => NO_SCAN.status),
    getBrandProfile(workspaceId, brand.id, { signIn: false }).catch(() => NO_SCAN.view),
  ])

  return (
    <LibraryShell>
      <PageHead title={t.home.brandKit} />
      <div className="mt-6">
        {changes ? (
          <KitPage workspaceId={workspaceId} brandId={brand.id} kit={kit} scan={{ status, view }} />
        ) : !kit ? (
          <KitUnreadable brandId={brand.id} />
        ) : kitIsEmpty(kit) && !view.profile && view.pastAds.length === 0 ? (
          <EmptyState art="kit" title={t.library.emptyKit.title} line={t.library.review.emptyKit} />
        ) : (
          <KitView
            t={t}
            workspaceId={workspaceId}
            brandId={brand.id}
            kit={kit}
            profile={view.profile}
            accounts={view.accounts}
            pastAds={view.pastAds}
          />
        )}
      </div>
    </LibraryShell>
  )
}
