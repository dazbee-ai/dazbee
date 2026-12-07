// Server-side catalog builder for the editor's Graphics tab: overview sections, full paginated
// category browsing, search across all sets, and optional direct Cloudflare R2 CDN preview URLs.
import 'server-only'

import {
  ARTWORK_SETS,
  artworkOf,
  findGraphic,
  type FoundGraphic,
  illustrationOf,
  listGraphics,
  searchGraphicsPage,
  stickerFile,
} from '@dazbee/graphics'

import {
  type GraphicCategory,
  type GraphicItem,
  type GraphicSection,
  type GraphicSectionKey,
  type GraphicsResponse,
} from '@/lib/graphics-catalog.ts'

export interface GraphicsQuery {
  q: string
  kind: GraphicCategory
  offset: number
  limit: number
  bundledAvailable: boolean
  publicBundledUrl: string | null
}

const SECTION_ORDER: readonly GraphicSectionKey[] = ['shapes', 'stickers', '3d', 'doodles', 'illustrations', 'icons']

const CURATED_BUNDLED_SHAPES = [
  'coolshapes/star-1',
  'coolshapes/flower-1',
  'coolshapes/wheel-1',
  'coolshapes/polygon-1',
]
const CURATED_LOCAL_SHAPES = ['tabler/star', 'tabler/sparkles', 'tabler/hexagon', 'tabler/rosette-discount']
const CURATED_STICKERS = [
  'fluent-emoji/sparkles',
  'fluent-emoji/fire',
  'fluent-emoji/wrapped-gift',
  'fluent-emoji/party-popper',
]
const CURATED_3D = ['3dicons/cup', '3dicons/star', '3dicons/gift', '3dicons/flash']
const CURATED_DOODLES_BUNDLED = ['dddoodle/arrow-1', 'dddoodle/star-1', 'dddoodle/sparkle-1', 'dddoodle/heart-1']
const CURATED_DOODLES_LOCAL = [
  'open-doodles/coffee',
  'open-doodles/dancing',
  'open-doodles/float',
  'open-doodles/loving',
]
const CURATED_ILLUSTRATIONS = ['undraw/delivery', 'undraw/team', 'undraw/shopping', 'undraw/celebration']
const CURATED_ICONS = ['tabler/shopping-bag', 'tabler/cup', 'tabler/arrow-right', 'tabler/sparkles']

const SHAPE_WORDS = new Set([
  'shape',
  'shapes',
  'geometry',
  'geometric',
  'polygon',
  'badge',
  'star',
  'heart',
  'circle',
  'square',
  'triangle',
  'hexagon',
  'diamond',
  'sparkle',
  'sparkles',
  'ribbon',
  'burst',
  'blob',
  'frame',
  'border',
])

const MAX_LIST = 10_000

const categoryCache = new Map<string, readonly GraphicItem[]>()

/** Normalizes an optional public R2/CDN base URL (e.g. `https://graphics.dazbee.com`). */
export function publicBundledBaseUrl(raw = process.env.PUBLIC_BUNDLED_URL): string | null {
  const trimmed = raw?.trim().replace(/\/+$/, '')
  return trimmed ? trimmed : null
}

/** Direct public CDN URL for a bundled asset when `publicBaseUrl` is configured. */
export function bundledPreviewUrl(sha256: string, publicBaseUrl: string | null): string | undefined {
  return publicBaseUrl ? `${publicBaseUrl}/bundled/${sha256}` : undefined
}

/** Queries the graphics catalog for overview sections, paginated category browsing, or paginated search. */
export function queryGraphicsCatalog({
  q,
  kind,
  offset,
  limit,
  bundledAvailable,
  publicBundledUrl,
}: GraphicsQuery): GraphicsResponse {
  const query = q.trim()
  const start = Math.max(0, offset)
  const take = Math.max(1, limit)

  if (query) {
    const matched = searchCategory(query, kind, bundledAvailable, publicBundledUrl)
    const items = matched.slice(start, start + take)
    return {
      sections: [],
      items,
      total: matched.length,
      offset: start,
      hasMore: start + items.length < matched.length,
      bundledAvailable,
    }
  }

  if (kind !== 'all') {
    const pool = categoryPool(kind, bundledAvailable, publicBundledUrl)
    const items = pool.slice(start, start + take)
    return {
      sections: [],
      items,
      total: pool.length,
      offset: start,
      hasMore: start + items.length < pool.length,
      bundledAvailable,
    }
  }

  const sections: GraphicSection[] = []
  for (const key of SECTION_ORDER) {
    const pool = categoryPool(key, bundledAvailable, publicBundledUrl)
    if (pool.length === 0) continue
    sections.push({ key, items: pool.slice(0, 4), total: pool.length })
  }

  return {
    sections,
    items: [],
    total: sections.reduce((sum, s) => sum + s.total, 0),
    offset: 0,
    hasMore: false,
    bundledAvailable,
  }
}

function prettyName(name: string): string {
  return name.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

function sectionFor(found: FoundGraphic): GraphicSectionKey {
  if (found.kind === 'shape') return 'shapes'
  if (found.kind === '3d') return '3d'
  if (found.kind === 'illustration') return 'illustrations'
  if (found.kind === 'accent' || found.set === 'open-doodles') return 'doodles'
  if (found.kind === 'sticker' || found.kind === 'object') return 'stickers'
  return 'icons'
}

function isShapeIcon(found: FoundGraphic): boolean {
  if (found.kind !== 'icon') return false
  for (const word of found.name.split('-')) if (SHAPE_WORDS.has(word)) return true
  for (const tag of found.tags) if (SHAPE_WORDS.has(tag)) return true
  return false
}

function toItem(
  found: FoundGraphic,
  section: GraphicSectionKey,
  bundledAvailable: boolean,
  publicBundledUrl: string | null,
): GraphicItem | null {
  if (found.kind === 'icon') {
    const style =
      section === 'shapes'
        ? found.styles.includes('filled')
          ? 'filled'
          : found.styles.includes('fill')
            ? 'fill'
            : (found.styles[0] ?? 'outline')
        : (found.styles[0] ?? 'outline')
    return {
      id: found.id,
      name: prettyName(found.name),
      set: found.set,
      style,
      section,
      source: 'svg',
      format: 'svg',
      tags: found.tags,
      monochrome: true,
    }
  }
  if (found.kind === 'sticker') {
    const preferStyle =
      found.set === 'fluent-emoji'
        ? bundledAvailable && section === '3d'
          ? '3d'
          : 'flat'
        : (found.styles[0] ?? 'drawing')
    try {
      const file = stickerFile(found.set, found.name, preferStyle)
      if (file.format === 'drawing') {
        return {
          id: found.id,
          name: prettyName(found.name),
          set: found.set,
          style: preferStyle,
          section,
          source: 'svg',
          format: 'svg',
          tags: found.tags,
          monochrome: found.set === 'open-doodles',
        }
      }
      if (!bundledAvailable) return null
      const previewUrl = bundledPreviewUrl(file.sha256, publicBundledUrl)
      return {
        id: found.id,
        name: prettyName(found.name),
        set: found.set,
        style: preferStyle,
        section,
        source: 'bundle',
        sha256: file.sha256,
        format: 'png',
        ...(previewUrl ? { previewUrl } : {}),
        tags: found.tags,
        monochrome: false,
      }
    } catch {
      return null
    }
  }
  if (found.kind === 'illustration') {
    if (!bundledAvailable) return null
    const ill = illustrationOf(found.set, found.name)
    const style = found.styles[0]
    if (!ill || !style) return null
    const previewUrl = bundledPreviewUrl(ill.sha256, publicBundledUrl)
    return {
      id: found.id,
      name: prettyName(found.name),
      set: found.set,
      style,
      section,
      source: 'bundle',
      sha256: ill.sha256,
      format: 'svg',
      ...(previewUrl ? { previewUrl } : {}),
      tags: found.tags,
      monochrome: false,
    }
  }
  if (found.set in ARTWORK_SETS) {
    if (!bundledAvailable) return null
    const artwork = artworkOf(found.set as keyof typeof ARTWORK_SETS, found.name)
    const style = found.styles[0]
    const file = style ? artwork?.files[style] : undefined
    if (!artwork || !style || !file) return null
    const setMeta = ARTWORK_SETS[found.set as keyof typeof ARTWORK_SETS]
    const previewUrl = bundledPreviewUrl(file.sha256, publicBundledUrl)
    return {
      id: found.id,
      name: prettyName(found.name),
      set: found.set,
      style,
      section,
      source: 'bundle',
      sha256: file.sha256,
      format: setMeta.format,
      ...(previewUrl ? { previewUrl } : {}),
      tags: found.tags,
      monochrome: Boolean(setMeta.paints && setMeta.paints.length > 0 && setMeta.format === 'svg'),
    }
  }
  return null
}

function curatedIdsFor(section: GraphicSectionKey, bundledAvailable: boolean): readonly string[] {
  if (section === 'shapes') return bundledAvailable ? CURATED_BUNDLED_SHAPES : CURATED_LOCAL_SHAPES
  if (section === 'stickers') return CURATED_STICKERS
  if (section === '3d') return bundledAvailable ? CURATED_3D : []
  if (section === 'doodles') return bundledAvailable ? CURATED_DOODLES_BUNDLED : CURATED_DOODLES_LOCAL
  if (section === 'illustrations') return bundledAvailable ? CURATED_ILLUSTRATIONS : []
  return CURATED_ICONS
}

function categoryPool(
  section: GraphicSectionKey,
  bundledAvailable: boolean,
  publicBundledUrl: string | null,
): readonly GraphicItem[] {
  const key = `${section}|${bundledAvailable ? '1' : '0'}|${publicBundledUrl ?? ''}`
  const cached = categoryCache.get(key)
  if (cached) return cached

  const seen = new Set<string>()
  const out: GraphicItem[] = []
  const add = (found: FoundGraphic | undefined) => {
    if (!found || seen.has(found.id)) return
    const item = toItem(found, section, bundledAvailable, publicBundledUrl)
    if (!item) return
    seen.add(found.id)
    out.push(item)
  }

  for (const id of curatedIdsFor(section, bundledAvailable)) add(findGraphic(id))

  if (section === 'shapes') {
    if (bundledAvailable) {
      for (const found of listGraphics({ kind: 'shape', limit: MAX_LIST }).items) add(found)
    }
    const shapeIcons = listGraphics({ kind: 'icon', limit: MAX_LIST }).items.filter(isShapeIcon)
    const filledFirst = shapeIcons.filter((g) => g.styles.includes('filled') || g.styles.includes('fill'))
    const outlineRest = shapeIcons.filter((g) => !g.styles.includes('filled') && !g.styles.includes('fill'))
    for (const found of [...filledFirst, ...outlineRest]) add(found)
  } else if (section === 'stickers') {
    const sets = bundledAvailable
      ? ([
          'fluent-emoji',
          'open-peeps',
          'humaaans',
          'streamline-stickies',
          'streamline-kameleon',
          'streamline-plump',
          'streamline-freehand',
        ] as const)
      : (['fluent-emoji', 'open-peeps', 'humaaans'] as const)
    for (const found of listGraphics({ sets, limit: MAX_LIST }).items) add(found)
  } else if (section === '3d') {
    if (bundledAvailable) {
      for (const found of listGraphics({ sets: ['3dicons', 'fluent-emoji'], limit: MAX_LIST }).items) add(found)
    }
  } else if (section === 'doodles') {
    const sets = bundledAvailable ? (['dddoodle', 'open-doodles'] as const) : (['open-doodles'] as const)
    for (const found of listGraphics({ sets, limit: MAX_LIST }).items) add(found)
  } else if (section === 'illustrations') {
    if (bundledAvailable) {
      for (const found of listGraphics({ kind: 'illustration', limit: MAX_LIST }).items) add(found)
    }
  } else {
    for (const found of listGraphics({ kind: 'icon', limit: MAX_LIST }).items) add(found)
  }

  categoryCache.set(key, out)
  return out
}

function searchCategory(
  query: string,
  kind: GraphicCategory,
  bundledAvailable: boolean,
  publicBundledUrl: string | null,
): GraphicItem[] {
  const seen = new Set<string>()
  const out: GraphicItem[] = []
  const push = (list: readonly FoundGraphic[], fixedSection?: GraphicSectionKey) => {
    for (const found of list) {
      if (seen.has(found.id)) continue
      const item = toItem(found, fixedSection ?? sectionFor(found), bundledAvailable, publicBundledUrl)
      if (!item) continue
      seen.add(found.id)
      out.push(item)
    }
  }

  if (kind === 'all') {
    push(searchGraphicsPage(query, { limit: MAX_LIST }).items)
    return out
  }
  if (kind === 'shapes') {
    if (bundledAvailable) push(searchGraphicsPage(query, { kind: 'shape', limit: MAX_LIST }).items, 'shapes')
    push(searchGraphicsPage(query, { kind: 'icon', limit: MAX_LIST }).items.filter(isShapeIcon), 'shapes')
    return out
  }
  if (kind === 'stickers') {
    const sets = bundledAvailable
      ? ([
          'fluent-emoji',
          'open-peeps',
          'humaaans',
          'streamline-stickies',
          'streamline-kameleon',
          'streamline-plump',
          'streamline-freehand',
        ] as const)
      : (['fluent-emoji', 'open-peeps', 'humaaans'] as const)
    push(searchGraphicsPage(query, { sets, limit: MAX_LIST }).items, 'stickers')
    return out
  }
  if (kind === '3d') {
    if (bundledAvailable)
      push(searchGraphicsPage(query, { sets: ['3dicons', 'fluent-emoji'], limit: MAX_LIST }).items, '3d')
    return out
  }
  if (kind === 'doodles') {
    const sets = bundledAvailable ? (['dddoodle', 'open-doodles'] as const) : (['open-doodles'] as const)
    push(searchGraphicsPage(query, { sets, limit: MAX_LIST }).items, 'doodles')
    return out
  }
  if (kind === 'illustrations') {
    if (bundledAvailable)
      push(searchGraphicsPage(query, { kind: 'illustration', limit: MAX_LIST }).items, 'illustrations')
    return out
  }
  push(searchGraphicsPage(query, { kind: 'icon', limit: MAX_LIST }).items, 'icons')
  return out
}
