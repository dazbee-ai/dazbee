'use client'

// Client wrapper for the Brand Assets library page: renders the unified AssetBrowser in page mode
// scoped strictly to the Brand library.
import { AssetBrowser } from './asset-browser.tsx'

export function BrandAssetsView({
  workspaceId,
  brandId,
  title,
  canEdit,
  logoAssetId,
}: {
  workspaceId: string
  brandId: string
  title: string
  canEdit: boolean
  logoAssetId: string | null
}) {
  return (
    <AssetBrowser
      mode="page"
      context={{ workspaceId, brandId }}
      viewOnly={!canEdit}
      logoAssetId={logoAssetId}
      pageHeader={{ title, level: 'h1' }}
    />
  )
}
