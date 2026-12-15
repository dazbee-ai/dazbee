'use client'

// Loads product rows from the brand's Products feed (and any other brand feeds holding
// product/photo rows) for the Board chat `@` autocomplete and composer product picker (#492).
import { useEffect, useMemo, useState } from 'react'

import { FeedDetail, FeedSummary } from '@dazbee/schema'

import type { MentionOption } from '@/components/board/chat/chat-composer.tsx'

import { brandPath, readJson } from './brand-routes.ts'

export interface BrandFeedProduct {
  feedId: string
  rowId: string
  feedName: string
  name: string
  option: string
  price: string
  photoAssetId: string | null
}

const NAME_COLS = ['product', 'name', 'title', 'item']
const OPTION_COLS = ['option', 'variant', 'size', 'flavour', 'flavor', 'colour', 'color']
const PRICE_COLS = ['price', 'mrp', 'cost']

export function useBrandProducts({ workspaceId, brandId }: { workspaceId: string; brandId: string }) {
  const [products, setProducts] = useState<BrandFeedProduct[]>([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const listRes = await fetch(brandPath(workspaceId, brandId, 'feeds', 'data'))
        if (!listRes.ok) return
        const raw = (await readJson(listRes)) as { feeds?: unknown }
        const parsed = FeedSummary.array().safeParse(raw?.feeds)
        if (!parsed.success) return

        // Prioritize the brand scan's "Products" feed first, then other feeds with rows + image/text columns.
        const candidates = parsed.data
          .filter((f) => f.rowCount > 0)
          .sort((a, b) => {
            const aProd = a.name.toLowerCase() === 'products' ? 0 : 1
            const bProd = b.name.toLowerCase() === 'products' ? 0 : 1
            if (aProd !== bProd) return aProd - bProd
            const aImg = a.variables.some((v) => v.type === 'image') ? 0 : 1
            const bImg = b.variables.some((v) => v.type === 'image') ? 0 : 1
            return aImg - bImg
          })
          .slice(0, 3)

        const details = await Promise.all(
          candidates.map(async (summary) => {
            const res = await fetch(brandPath(workspaceId, brandId, 'feeds', 'data', summary.id))
            if (!res.ok) return null
            const parsedDetail = FeedDetail.safeParse(await readJson(res))
            return parsedDetail.success ? parsedDetail.data : null
          }),
        )

        if (!active) return
        const collected: BrandFeedProduct[] = []
        for (const detail of details) {
          if (!detail) continue
          collected.push(...extractFeedProducts(detail))
        }
        setProducts(collected.slice(0, 80))
      } catch {
        // Feeds are optional; leave product picker empty when unavailable.
      } finally {
        if (active) setLoaded(true)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [workspaceId, brandId])

  const mentionOptions = useMemo<MentionOption[]>(
    () =>
      products.map((p) => ({
        key: `product:${p.feedId}:${p.rowId}`,
        group: 'products',
        label: p.option ? `${p.name} (${p.option})` : p.name,
        ...(p.price ? { subtitle: p.price } : { subtitle: p.feedName }),
        ...(p.photoAssetId ? { thumbnailAssetId: p.photoAssetId } : {}),
        item: {
          kind: 'product',
          feedId: p.feedId,
          rowId: p.rowId,
          label: p.name,
          ...(p.option ? { option: p.option } : {}),
          ...(p.photoAssetId ? { photoAssetId: p.photoAssetId } : {}),
        },
      })),
    [products],
  )

  return { products, mentionOptions, loaded }
}

/** Extracts displayable product items from a FeedDetail using the same column priority as `picked-product.ts`. */
export function extractFeedProducts(feed: FeedDetail): BrandFeedProduct[] {
  const imageVars = feed.variables.filter((v) => v.type === 'image')
  const preferredPhotoVar = imageVars.find((v) => v.name.toLowerCase() === 'photo') ?? imageVars[0]
  const nameVar = findVar(feed.variables, NAME_COLS)
  const optionVar = findVar(feed.variables, OPTION_COLS)
  const priceVar = findVar(feed.variables, PRICE_COLS)
  const currencyVar = feed.variables.find((v) => v.name.toLowerCase() === 'currency')

  const firstTextVar = feed.variables.find((v) => v.type === 'text')

  return feed.rows.map((row) => {
    const readStr = (colId?: string) => {
      if (!colId) return ''
      const val = row.values[colId]
      return typeof val === 'string' || typeof val === 'number' ? String(val).trim() : ''
    }
    const name = readStr(nameVar?.id) || readStr(firstTextVar?.id) || feed.name
    const option = readStr(optionVar?.id)
    const rawPrice = readStr(priceVar?.id)
    const currency = readStr(currencyVar?.id)
    const price = rawPrice ? (currency ? `${currency} ${rawPrice}` : rawPrice) : ''
    const rawPhoto = preferredPhotoVar ? row.values[preferredPhotoVar.id] : undefined
    const photoAssetId = typeof rawPhoto === 'string' && rawPhoto.trim() ? rawPhoto.trim() : null
    return {
      feedId: feed.id,
      rowId: row.id,
      feedName: feed.name,
      name,
      option,
      price,
      photoAssetId,
    }
  })
}

function findVar(variables: FeedDetail['variables'], names: readonly string[]) {
  for (const target of names) {
    const match = variables.find((v) => v.name.toLowerCase() === target)
    if (match) return match
  }
  return undefined
}
