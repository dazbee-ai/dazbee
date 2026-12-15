'use client'

// Headless bridge syncing active variant's 3-tier resolved per-frame variables into the CanvasKit
// editor whenever the design, Brand Kit, attached Brand Feed, or activeVariantId changes.
import { useEffect, useMemo, useRef } from 'react'

import type { Editor } from '@dazbee/editor'
import {
  brandVariables,
  hasDesignVariants,
  imageAssetIds,
  mergedVariantRows,
  resolveVariantVariables,
  type Variables,
} from '@dazbee/schema'

import { useBrandKit } from '@/components/brand-kit/use-brand-kit.ts'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { refreshFeedDetail, useFeedDetail } from '@/lib/feeds-client.ts'

import { setActiveVariantId, useVariantsUi } from './variants-store.ts'

export function VariantVariables({
  editor,
  workspaceId,
  brandId,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
}) {
  const { design, version } = useLiveDesign(editor, 'held places')
  const { activeVariantId, designId } = useVariantsUi()
  const dv = design.meta.variants
  const feed = useFeedDetail(workspaceId, brandId, dv?.feedId)
  const kit = useBrandKit(workspaceId, brandId)
  const lastApplied = useRef<{ editor: Editor; key: string | null } | null>(null)

  useEffect(() => {
    const id = dv?.feedId
    if (!id) return
    const refresh = () => void refreshFeedDetail(workspaceId, brandId, id).catch(() => undefined)
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [workspaceId, brandId, dv?.feedId])

  const rows = useMemo(() => mergedVariantRows(feed?.rows, dv), [feed?.rows, dv])
  const resolvedVariantId = useMemo(() => {
    if (rows.length === 0) return null
    if (activeVariantId && rows.some((r) => r.id === activeVariantId)) return activeVariantId
    return rows[0]?.id ?? null
  }, [rows, activeVariantId])

  useEffect(() => {
    if (designId !== design.meta.designId || (dv?.feedId && !feed)) return
    if (resolvedVariantId !== activeVariantId && hasDesignVariants(dv)) {
      setActiveVariantId(resolvedVariantId)
    }
  }, [resolvedVariantId, activeVariantId, dv, feed, designId, design.meta.designId])

  useEffect(() => {
    void version
    if (!hasDesignVariants(dv) || !resolvedVariantId) {
      if (lastApplied.current?.editor === editor && lastApplied.current.key === null) return
      lastApplied.current = { editor, key: null }
      void editor.setVariantVariables(null)
      return
    }
    const brandVars = kit ? brandVariables(kit) : editor.variables()
    const byFrame: Record<string, Variables> = {}
    const imageIds = new Set<string>()
    for (const frameId of Object.keys(design.frames)) {
      const resolved = resolveVariantVariables({
        brandVariables: brandVars,
        feedVariables: feed?.variables,
        feedRows: feed?.rows,
        designVariants: dv,
        variantId: resolvedVariantId,
        frameId,
      })
      byFrame[frameId] = resolved.variables
      for (const imgId of imageAssetIds(design, [frameId], resolved.variables)) imageIds.add(imgId)
    }
    const imageList = [...imageIds]
    const nextKey = JSON.stringify([resolvedVariantId, byFrame, imageList])
    if (lastApplied.current?.editor === editor && lastApplied.current.key === nextKey) return
    lastApplied.current = { editor, key: nextKey }
    void editor.setVariantVariables(byFrame, imageList, resolvedVariantId)
  }, [editor, design, version, dv, feed, kit, resolvedVariantId])

  return null
}
