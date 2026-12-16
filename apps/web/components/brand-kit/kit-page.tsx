'use client'

// The Brand kit page's form: the scan of the brand's website at the top, then the brand core and looks the scan found,
// then the kit's whole form laid out wide (logo, colours, fonts, voice and text styles, each change saved as it is
// made), its voice there the person's own words, which replace the core's; a kit without looks shows the brand profile
// the scan wrote and the past ads it kept below the form. While a scan runs it plays in place of the core and looks,
// until the looks it wrote are read, which then take its place, the core's words writing in. A kit that can't be read
// shows an error and a reload instead.
import { useEffect, useState } from 'react'

import type { BrandProfileView, BrandScanStatus, KitLooksView, StoredBrandKit } from '@dazbee/schema'

import { brandPath } from '@/lib/brand-routes.ts'

import { BrandProfileCard } from './brand-profile.tsx'
import { KitCore } from './kit-core.tsx'
import { KitEditor, useKitSaver } from './kit-editor.tsx'
import { KitLooks } from './kit-looks.tsx'
import { KitTroubleNotice } from './kit-trouble-notice.tsx'
import { KitUnreadable } from './kit-unreadable.tsx'
import { PastAds } from './past-ads.tsx'
import { ScanBuild } from './scan-build.tsx'
import { ScanStatus, siteName } from './scan-status.tsx'
import { loadKit, useBrandKit, useKitTrouble } from './use-brand-kit.ts'
import { useBrandScan } from './use-brand-scan.ts'
import { useKitLooks } from './use-kit-looks.ts'

/** How long a finished scan keeps playing at most, waiting for the looks it wrote. */
const HANDOFF_MS = 6_000

export function KitPage({
  workspaceId,
  brandId,
  kit: first,
  scan: firstScan,
  looks: firstLooks,
}: {
  workspaceId: string
  brandId: string
  /** The kit as the page came with it, shown until the shared copy has it; null when it couldn't be read. */
  kit: StoredBrandKit | null
  /** The brand's latest scan and what its scans learned, as the page came with them. */
  scan: { status: BrandScanStatus; view: BrandProfileView }
  /** The brand's looks and brand core, as the page came with them. */
  looks: KitLooksView
}) {
  const trouble = useKitTrouble(brandId)
  // The page's kit draws on the server and while the page hydrates, until the shared copy is read.
  const kit = useBrandKit(workspaceId, brandId, first) ?? (trouble?.kind === 'unreadable' ? null : first)
  const { change } = useKitSaver(workspaceId, brandId)
  const scan = useBrandScan(workspaceId, brandId, firstScan)
  const scanning = scan.status.state === 'waiting' || scan.status.state === 'running'
  const { status } = scan
  const moved = `${status.job}:${status.state}:${status.stages.filter((s) => s.state === 'done').length}`
  const looks = useKitLooks(workspaceId, brandId, firstLooks, moved)
  const found = looks.view.looks
  // A scan seen ending done keeps playing until the looks are read again, a few seconds at most.
  const [wasScanning, setWasScanning] = useState(scanning)
  const [handing, setHanding] = useState<KitLooksView | null>(null)
  const [built, setBuilt] = useState(false)
  if (wasScanning !== scanning) {
    setWasScanning(scanning)
    if (!scanning && status.state === 'done') {
      setHanding(looks.view)
      setBuilt(true)
    }
  }
  const waitingForLooks = handing !== null && handing === looks.view
  useEffect(() => {
    if (!waitingForLooks) return
    const timer = setTimeout(() => setHanding(null), HANDOFF_MS)
    return () => clearTimeout(timer)
  }, [waitingForLooks])
  const building = scanning || waitingForLooks
  // Fetched again as the page opens, for a change made in another tab since the page came.
  useEffect(() => {
    void loadKit(workspaceId, brandId)
  }, [workspaceId, brandId])
  if (!kit) return trouble?.kind === 'unreadable' ? <KitUnreadable brandId={brandId} /> : <div aria-busy="true" />
  return (
    <div data-testid="home-kit" className="flex flex-col gap-4">
      <KitTroubleNotice brandId={brandId} card />
      <ScanStatus scan={scan} feedsHref={brandPath(workspaceId, brandId, 'feeds')} />
      {building ? (
        <ScanBuild
          workspaceId={workspaceId}
          brandId={brandId}
          status={status}
          host={scan.view.website ? siteName(scan.view.website) : null}
        />
      ) : (
        found && (
          <>
            <KitCore
              workspaceId={workspaceId}
              brandId={brandId}
              core={found.core}
              logoAssetId={kit.logoAssetId}
              writeIn={built}
            />
            <KitLooks
              workspaceId={workspaceId}
              brandId={brandId}
              view={{ ...looks.view, looks: found }}
              changes={looks}
            />
          </>
        )
      )}
      <KitEditor
        workspaceId={workspaceId}
        brandId={brandId}
        kit={kit}
        change={change}
        wide
        unmatchedFonts={scan.view.unmatchedFonts}
        ownVoice={found !== null}
      />
      {!found && !building && (
        <>
          <BrandProfileCard profile={scan.view.profile} edit={scan.edit} scanning={scanning} />
          <PastAds
            workspaceId={workspaceId}
            brandId={brandId}
            ads={scan.view.pastAds}
            remove={scan.removePastAd}
            rebuild={{ start: scan.rebuildKit, going: scan.rebuilding }}
          />
        </>
      )}
    </div>
  )
}
