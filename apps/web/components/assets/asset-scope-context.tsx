'use client'

// Carries the active workspace/brand/project/design/board asset scope down through editor and
// board subtrees so nested pickers (Replace Image, Image Fill, etc.) automatically scope
// listings and uploads without prop-drilling.
import { createContext, useContext } from 'react'

import type { AssetContext } from './asset-context.ts'

const AssetScopeContext = createContext<AssetContext | null>(null)

export const AssetScopeProvider = AssetScopeContext.Provider

export function useAssetScope(): AssetContext | null {
  return useContext(AssetScopeContext)
}
