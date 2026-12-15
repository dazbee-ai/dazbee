'use client'

// The Brand kit page's form: the scan of the brand's website at the top, then the kit's whole form laid out wide
// (logo, colours, fonts, voice and text styles, each change saved as it is made), then the brand profile the scan
// wrote and the past ads it kept. As a scan's stages finish, the kit and the profile fill in. A kit that can't be read shows an error and a
// reload instead.
import { useEffect } from 'react'

import type { BrandProfileView, BrandScanStatus, StoredBrandKit } from '@dazbee/schema'

import { brandPath } from '@/lib/brand-routes.ts'

import { BrandProfileCard } from './brand-profile.tsx'
import { KitEditor, useKitSaver } from './kit-editor.tsx'
import { KitTroubleNotice } from './kit-trouble-notice.tsx'
import { KitUnreadable } from './kit-unreadable.tsx'
import { PastAds } from './past-ads.tsx'
import { ScanStatus } from './scan-status.tsx'
import { loadKit, useBrandKit, useKitTrouble } from './use-brand-kit.ts'
import { useBrandScan } from './use-brand-scan.ts'

export function KitPage({
  workspaceId,
  brandId,
  kit: first,
  scan: firstScan,
}: {
  workspaceId: string
  brandId: string
  /** The kit as the page came with it, shown until the shared copy has it; null when it couldn't be read. */
  kit: StoredBrandKit | null
  /** The brand's latest scan and what its scans learned, as the page came with them. */
  scan: { status: BrandScanStatus; view: BrandProfileView }
}) {
  const trouble = useKitTrouble(brandId)
  // The page's kit draws on the server and while the page hydrates, until the shared copy is read.
  const kit = useBrandKit(workspaceId, brandId, first) ?? (trouble?.kind === 'unreadable' ? null : first)
  const { change } = useKitSaver(workspaceId, brandId)
  const scan = useBrandScan(workspaceId, brandId, firstScan)
  const scanning = scan.status.state === 'waiting' || scan.status.state === 'running'
  // Fetched again as the page opens, for a change made in another tab since the page came.
  useEffect(() => {
    void loadKit(workspaceId, brandId)
  }, [workspaceId, brandId])
  if (!kit) return trouble?.kind === 'unreadable' ? <KitUnreadable brandId={brandId} /> : <div aria-busy="true" />
  return (
    <div data-testid="home-kit" className="flex flex-col gap-4">
      <KitTroubleNotice brandId={brandId} card />
      <ScanStatus scan={scan} feedsHref={brandPath(workspaceId, brandId, 'feeds')} />
      <KitEditor
        workspaceId={workspaceId}
        brandId={brandId}
        kit={kit}
        change={change}
        wide
        unmatchedFonts={scan.view.unmatchedFonts}
      />
      <BrandProfileCard profile={scan.view.profile} edit={scan.edit} scanning={scanning} />
      <PastAds
        workspaceId={workspaceId}
        brandId={brandId}
        ads={scan.view.pastAds}
        remove={scan.removePastAd}
        rebuild={{ start: scan.rebuildKit, going: scan.rebuilding }}
      />
    </div>
  )
}
