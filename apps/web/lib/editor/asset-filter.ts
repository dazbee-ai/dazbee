// Which of the brand's assets the asset library lists: AI vs user uploads, real media-type chips
// (All, Images, Vectors, Videos, Audio), sorting, and balanced two-column masonry splitting.
import { AI_TAG, type AssetSummary, isAudioAsset, isMediaAsset, isVectorAsset, isVideoAsset } from '@dazbee/schema'

export type AssetCategory = 'all' | 'images' | 'vectors' | 'videos' | 'audio'
export type AssetSort = 'newest' | 'name'

const CUTOUT_TAG = /^(cut-?out|cut-?outs|transparent|isolated|packshot|sticker)$/i
const CUTOUT_NAME = /\bcut-?out\b/i

type Filterable = Pick<AssetSummary, 'id' | 'name' | 'tags' | 'contentType'> & {
  mediaKind?: AssetSummary['mediaKind'] | undefined
  folderId?: string | null | undefined
}

/** Whether an asset is one the AI made. */
export function isAiAsset(asset: Pick<AssetSummary, 'tags'>): boolean {
  return asset.tags.includes(AI_TAG)
}

/** The assets the library lists: the AI's under Made with AI (`madeWithAi`), else every other (keeping any filed into a folder). */
export function libraryShows<A extends Pick<AssetSummary, 'tags'> & { folderId?: string | null | undefined }>(
  assets: readonly A[],
  madeWithAi: boolean | 'all',
): A[] {
  if (madeWithAi === 'all') return [...assets]
  if (madeWithAi) return assets.filter((asset) => isAiAsset(asset))
  return assets.filter((asset) => !isAiAsset(asset) || Boolean(asset.folderId))
}

/** Whether an asset is a vector or transparent cut-out drawn on a checkerboard thumbnail ground. */
export function isCutoutAsset(asset: Filterable): boolean {
  if (isMediaAsset(asset)) return false
  if (isVectorAsset(asset)) return true
  return asset.tags.some((t) => CUTOUT_TAG.test(t)) || CUTOUT_NAME.test(asset.name)
}

/** Filters assets by AI mode, media-type chip (All, Images, Vectors, Videos, Audio), and sort order. */
export function filterAssets<A extends Filterable>(
  assets: readonly A[],
  options: {
    category: AssetCategory
    madeWithAi?: boolean | 'all'
    sort?: AssetSort
  },
): A[] {
  const { category, madeWithAi = false, sort = 'newest' } = options
  const byAi = libraryShows(assets, madeWithAi)
  const filtered =
    category === 'all'
      ? byAi
      : byAi.filter((asset) => {
          if (category === 'videos') return isVideoAsset(asset)
          if (category === 'audio') return isAudioAsset(asset)
          if (isMediaAsset(asset)) return false
          if (category === 'vectors') return isVectorAsset(asset)
          return !isVectorAsset(asset)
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
