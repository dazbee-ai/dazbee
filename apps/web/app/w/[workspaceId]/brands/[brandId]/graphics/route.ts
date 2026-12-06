// Curated rows and search over @dazbee/graphics for the editor's Graphics tab.
// Local SVG sets (Tabler, Phosphor, Fluent Emoji flat, Open Doodles, Open Peeps, Humaaans) are always
// available on disk; storage-bundled packs (Coolshapes, 3dicons, dddoodle, Fluent Emoji 3D) are included
// whenever storage holds them.
import { ARTWORK_SETS, artworkOf, findGraphic, type FoundGraphic, searchGraphics, stickerFile } from '@dazbee/graphics'

import {
  GRAPHIC_CATEGORIES,
  type GraphicCategory,
  type GraphicItem,
  type GraphicSection,
  type GraphicSectionKey,
  type GraphicsResponse,
} from '@/lib/editor/graphics-catalog.ts'
import { bundledLink } from '@/lib/server/api.ts'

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
const CURATED_ICONS = ['tabler/shopping-bag', 'tabler/cup', 'tabler/arrow-right', 'tabler/sparkles']

function prettyName(name: string): string {
  return name.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

function toItem(found: FoundGraphic, section: GraphicSectionKey, bundledAvailable: boolean): GraphicItem | null {
  if (found.kind === 'icon') {
    const style = section === 'shapes' && found.styles.includes('filled') ? 'filled' : (found.styles[0] ?? 'outline')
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
    // Prefer local flat drawing when bundled pictures aren't in storage (or for Stickers flat look).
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
      return {
        id: found.id,
        name: prettyName(found.name),
        set: found.set,
        style: preferStyle,
        section,
        source: 'bundle',
        sha256: file.sha256,
        format: 'png',
        tags: found.tags,
        monochrome: false,
      }
    } catch {
      return null
    }
  }
  if (found.set in ARTWORK_SETS) {
    if (!bundledAvailable) return null
    const artwork = artworkOf(found.set as keyof typeof ARTWORK_SETS, found.name)
    const style = found.styles[0]
    const file = style ? artwork?.files[style] : undefined
    if (!artwork || !style || !file) return null
    const setMeta = ARTWORK_SETS[found.set as keyof typeof ARTWORK_SETS]
    return {
      id: found.id,
      name: prettyName(found.name),
      set: found.set,
      style,
      section,
      source: 'bundle',
      sha256: file.sha256,
      format: setMeta.format,
      tags: found.tags,
      monochrome: Boolean(setMeta.paints && setMeta.paints.length > 0 && setMeta.format === 'svg'),
    }
  }
  return null
}

function sectionFor(found: FoundGraphic): GraphicSectionKey {
  if (found.kind === 'shape') return 'shapes'
  if (found.kind === '3d') return '3d'
  if (found.kind === 'accent' || found.set === 'open-doodles') return 'doodles'
  if (found.kind === 'sticker') return 'stickers'
  return 'icons'
}

function pickCurated(ids: readonly string[], section: GraphicSectionKey, bundledAvailable: boolean): GraphicItem[] {
  const out: GraphicItem[] = []
  for (const id of ids) {
    const found = findGraphic(id)
    if (!found) continue
    const item = toItem(found, section, bundledAvailable)
    if (item) out.push(item)
  }
  return out
}

function fallbackSearch(
  query: string,
  section: GraphicSectionKey,
  bundledAvailable: boolean,
  limit: number,
): GraphicItem[] {
  const seen = new Set<string>()
  const out: GraphicItem[] = []
  const push = (list: FoundGraphic[]) => {
    for (const found of list) {
      if (out.length >= limit || seen.has(found.id)) continue
      const item = toItem(found, section, bundledAvailable)
      if (!item) continue
      seen.add(found.id)
      out.push(item)
    }
  }
  if (section === 'shapes') {
    if (bundledAvailable) push(searchGraphics(query, { kind: 'shape', limit }))
    if (out.length < limit) push(searchGraphics(query, { kind: 'icon', limit: limit * 2 }))
  } else if (section === 'stickers') {
    push(searchGraphics(query, { set: 'fluent-emoji', limit }))
    if (out.length < limit) push(searchGraphics(query, { set: 'open-peeps', limit }))
  } else if (section === '3d') {
    if (bundledAvailable) push(searchGraphics(query, { kind: '3d', limit }))
  } else if (section === 'doodles') {
    if (bundledAvailable) push(searchGraphics(query, { kind: 'accent', limit }))
    if (out.length < limit) push(searchGraphics(query, { set: 'open-doodles', limit }))
  } else {
    push(searchGraphics(query, { kind: 'icon', limit }))
  }
  return out
}

async function hasBundledStorage(workspaceId: string): Promise<boolean> {
  const probe = artworkOf('coolshapes', 'star-1')?.files.solid?.sha256
  if (!probe) return false
  try {
    return (await bundledLink(workspaceId, probe)) !== null
  } catch {
    return false
  }
}

export async function GET(request: Request, { params }: { params: Promise<{ workspaceId: string; brandId: string }> }) {
  const { workspaceId } = await params
  const url = new URL(request.url)
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100)
  const rawKind = (url.searchParams.get('kind') ?? 'all') as GraphicCategory
  const kind: GraphicCategory = GRAPHIC_CATEGORIES.includes(rawKind) ? rawKind : 'all'
  const limit = Math.min(48, Math.max(4, Number(url.searchParams.get('limit')) || 24))
  const bundledAvailable = await hasBundledStorage(workspaceId)

  if (q) {
    let items: GraphicItem[] = []
    if (kind === 'all') {
      const matches = searchGraphics(q, { limit: limit * 2 })
      for (const found of matches) {
        if (items.length >= limit) break
        const item = toItem(found, sectionFor(found), bundledAvailable)
        if (item) items.push(item)
      }
    } else {
      items = fallbackSearch(q, kind, bundledAvailable, limit)
    }
    const answer: GraphicsResponse = { sections: [], items, bundledAvailable }
    return Response.json(answer, { headers: { 'cache-control': 'private, max-age=120' } })
  }

  if (kind !== 'all') {
    const seedQuery =
      kind === 'shapes'
        ? 'star'
        : kind === 'stickers'
          ? 'smile'
          : kind === '3d'
            ? '3d'
            : kind === 'doodles'
              ? 'doodle'
              : 'arrow'
    const curated =
      kind === 'shapes'
        ? pickCurated(bundledAvailable ? CURATED_BUNDLED_SHAPES : CURATED_LOCAL_SHAPES, 'shapes', bundledAvailable)
        : kind === 'stickers'
          ? pickCurated(CURATED_STICKERS, 'stickers', bundledAvailable)
          : kind === '3d'
            ? pickCurated(CURATED_3D, '3d', bundledAvailable)
            : kind === 'doodles'
              ? pickCurated(
                  bundledAvailable ? CURATED_DOODLES_BUNDLED : CURATED_DOODLES_LOCAL,
                  'doodles',
                  bundledAvailable,
                )
              : pickCurated(CURATED_ICONS, 'icons', bundledAvailable)
    const extra = fallbackSearch(seedQuery, kind, bundledAvailable, limit)
    const seen = new Set(curated.map((c) => c.id))
    const items = [...curated, ...extra.filter((e) => !seen.has(e.id))].slice(0, limit)
    const answer: GraphicsResponse = { sections: [], items, bundledAvailable }
    return Response.json(answer, { headers: { 'cache-control': 'private, max-age=120' } })
  }

  const sections: GraphicSection[] = [
    {
      key: 'shapes' as const,
      items: pickCurated(bundledAvailable ? CURATED_BUNDLED_SHAPES : CURATED_LOCAL_SHAPES, 'shapes', bundledAvailable),
    },
    {
      key: 'stickers' as const,
      items: pickCurated(CURATED_STICKERS, 'stickers', bundledAvailable),
    },
    ...(bundledAvailable ? [{ key: '3d' as const, items: pickCurated(CURATED_3D, '3d', bundledAvailable) }] : []),
    {
      key: 'doodles' as const,
      items: pickCurated(
        bundledAvailable ? CURATED_DOODLES_BUNDLED : CURATED_DOODLES_LOCAL,
        'doodles',
        bundledAvailable,
      ),
    },
    {
      key: 'icons' as const,
      items: pickCurated(CURATED_ICONS, 'icons', bundledAvailable),
    },
  ].filter((section) => section.items.length > 0)

  const answer: GraphicsResponse = { sections, items: [], bundledAvailable }
  return Response.json(answer, { headers: { 'cache-control': 'private, max-age=120' } })
}
