'use client'

// Client wrapper for the Brand Assets library page: syncs the filesystem location with URL query
// params so folder navigation supports deep-linking and browser Back/Forward.
import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useMemo } from 'react'

import type { AssetFolderTree } from '@dazbee/schema'

import { brandPath } from '@/lib/brand-routes.ts'

import { AssetBrowser } from './asset-browser.tsx'
import { type AssetLocation, locationFromSearchParams, locationToQueryString } from './asset-folders-model.ts'

export function BrandAssetsView({
  workspaceId,
  brandId,
  title,
  canEdit,
}: {
  workspaceId: string
  brandId: string
  title: string
  canEdit: boolean
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const location = useMemo(() => locationFromSearchParams(searchParams), [searchParams])

  const handleLocationChange = useCallback(
    (next: AssetLocation, tree: AssetFolderTree) => {
      const qs = locationToQueryString(next, tree)
      router.push(`${brandPath(workspaceId, brandId, 'assets')}${qs}`, { scroll: false })
    },
    [router, workspaceId, brandId],
  )

  return (
    <AssetBrowser
      mode="page"
      context={{ workspaceId, brandId }}
      location={location}
      onLocationChange={handleLocationChange}
      viewOnly={!canEdit}
      pageHeader={{ title, level: 'h1' }}
    />
  )
}
