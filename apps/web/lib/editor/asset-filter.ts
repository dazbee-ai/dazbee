// Which of the brand's images the asset library lists: AI vs user uploads, category chips
// (All, Photos, Cut-outs, Logos), sorting, and balanced two-column masonry splitting.
import { AI_TAG, type AssetSummary } from '@dazbee/schema'

export type AssetCategory = 'all' | 'photos' | 'cutouts' | 'logos'
export type AssetSort = 'newest' | 'name'

const LOGO_TAG = /^(logo|logos|wordmark|brand-mark)$/i
const LOGO_NAME = /\blogo\b/i
const CUTOUT_TAG = /^(cut-?out|cut-?outs|transparent|isolated|packshot|sticker)$/i
const CUTOUT_NAME = /\bcut-?out\b/i

type Filterable = Pick<AssetSummary, 'id' | 'name' | 'tags' | 'contentType'>

/** Whether an image is one the AI made. */
export function isAiAsset(asset: Pick<AssetSummary, 'tags'>): boolean {
  return asset.tags.includes(AI_TAG)
}

/** The images the library lists: the AI's under Made with AI (`madeWithAi`), else every other. */
export function libraryShows<A extends Pick<AssetSummary, 'tags'>>(assets: readonly A[], madeWithAi: boolean): A[] {
  return assets.filter((asset) => isAiAsset(asset) === madeWithAi)
}

/** Whether an asset is a brand logo (set as the kit logo, tagged logo, or named logo). */
export function isLogoAsset(asset: Filterable, logoAssetId?: string | null): boolean {
  if (logoAssetId && asset.id === logoAssetId) return true
  return asset.tags.some((t) => LOGO_TAG.test(t)) || LOGO_NAME.test(asset.name)
}

/** Whether an asset is a cut-out or vector graphic shown on a checkerboard ground. */
export function isCutoutAsset(asset: Filterable): boolean {
  if (asset.contentType === 'image/svg+xml') return true
  return asset.tags.some((t) => CUTOUT_TAG.test(t)) || CUTOUT_NAME.test(asset.name)
}

/** Filters assets by AI toggle, category chip, and sort order. */
export function filterAssets<A extends Filterable>(
  assets: readonly A[],
  options: {
    category: AssetCategory
    madeWithAi?: boolean
    sort?: AssetSort
    logoAssetId?: string | null
  },
): A[] {
  const { category, madeWithAi = false, sort = 'newest', logoAssetId = null } = options
  const byAi = libraryShows(assets, madeWithAi)
  const filtered =
    category === 'all'
      ? byAi
      : byAi.filter((asset) => {
          if (category === 'logos') return isLogoAsset(asset, logoAssetId)
          if (category === 'cutouts') return isCutoutAsset(asset)
          return !isLogoAsset(asset, logoAssetId) && !isCutoutAsset(asset)
        })
  if (sort === 'name') {
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  }
  return filtered
}

/** Splits items into two balanced masonry columns using each item's width/height aspect ratio. */
export function splitColumns<T>(items: readonly T[], aspectOf: (item: T) => number): [T[], T[]] {
  const left: T[] = []
  const right: T[] = []
  let leftH = 0
  let rightH = 0
  for (const item of items) {
    const ratio = aspectOf(item)
    const clamped = Number.isFinite(ratio) && ratio > 0 ? Math.min(2.2, Math.max(0.45, ratio)) : 1
    const height = 1 / clamped
    if (leftH <= rightH) {
      left.push(item)
      leftH += height
    } else {
      right.push(item)
      rightH += height
    }
  }
  return [left, right]
}
