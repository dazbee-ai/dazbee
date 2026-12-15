// Starting layering jobs on a design, plus shared brand-kit and picture helpers used by Board AI flow.
import { createHash } from 'node:crypto'

import { and, eq, inArray } from 'drizzle-orm'
import type { PgBoss } from 'pg-boss'

import { layerSize } from '@dazbee/ai'
import { assets, type Db } from '@dazbee/db'
import {
  type BrandSummary,
  type BriefReference,
  type KitPicks,
  LAYERING_CALL,
  type StartAiJob,
  type StoredBrandKit,
} from '@dazbee/schema'
import { originalKey, type Storage } from '@dazbee/storage'

import { svgThumbnail } from '../assets/svg-assets.ts'
import { coverOf, drawCover } from '../drawing/design-thumbnails.ts'
import { inDrawingTurn } from '../drawing/drawing-turn.ts'
import { brandResourcesFor } from '../drawing/render.ts'
import { findDesign, storedDesign } from '../workspace/designs.ts'
import { idleFrames, pointFrames, saveFlow, type Started, type Starter, StartRefused } from './start-job.ts'

/** A picture drawn for a job, stored and recorded as an asset once the job is held. */
interface Drawn {
  key: string
  bytes: Uint8Array
  name: string
}

/** The longest side of a design drawn as a brief's reference. */
const REFERENCE_SIZE = 1024

/** The kinds of picture a model reads. */
const READABLE = ['image/png', 'image/jpeg', 'image/webp']
const SVG = 'image/svg+xml'

/**
 * Starts layering on a design for `starter`, sending its pg-boss job to `queue`. Throws `StartRefused` for
 * a design, frame or picture the brand hasn't, or a frame that isn't an idle AI frame.
 */
export async function startFlowJob(
  { db, boss, queue }: { db: Db; storage?: Storage; boss: PgBoss; queue: string },
  starter: Starter,
  request: StartAiJob,
): Promise<Started> {
  const { workspace, brand } = starter
  const design = request.designId
  if (!(await findDesign(db, workspace, brand.id, design))) throw new StartRefused('No such design', 404)
  const frameIds = request.frames.map((f) => f.frameId)
  const briefId = (await idleFrames(db, workspace, design, frameIds)).find((f) => f.briefId)?.briefId
  const pictures = await pictureKeys(
    db,
    workspace,
    brand.id,
    request.frames.map((f) => f.pictureAssetId),
  )
  const frames = request.frames.map((f, n) => ({ frameId: f.frameId, pictureKey: pictures[n] ?? '' }))
  const layering = frameIds.map((frameId, n) => ({
    frameId,
    callIndex: LAYERING_CALL.split(n),
    state: 'layering' as const,
  }))
  return saveFlow(
    { db, boss, queue, starter },
    design,
    async (tx) => {
      const input = {
        brandId: brand.id,
        designId: design,
        ...(briefId ? { briefId } : {}),
        ...(request.requester ? { requester: request.requester } : {}),
        frames,
        size: await layerSize(tx, workspace),
      }
      return { flow: { kind: 'layering', input }, rows: (job) => pointFrames(design, layering)(tx, job) }
    },
    (tx) => idleFrames(tx, workspace, design, frameIds),
  )
}

/** The parts of `kit` a brief uses: the whole kit when it names no picks, and none of it when its kit is off. */
export function kitParts(kit: StoredBrandKit, picks: KitPicks | null | undefined) {
  if (picks === undefined) return { colors: kit.colors, fonts: kit.fonts, voice: kit.voice, logo: kit.logoAssetId }
  return {
    colors: kit.colors.filter((c) => picks?.colors.includes(c.token)),
    fonts: kit.fonts.filter((f) => picks?.fonts.includes(f.token)),
    voice: picks?.voice ? kit.voice : '',
    logo: picks?.logo ? kit.logoAssetId : null,
  }
}

/** The brand's design `reference.designId` drawn as a picture of its cover, and the original key it is stored at. */
export async function drawReference(
  db: Db,
  storage: Storage,
  workspace: string,
  brand: BrandSummary,
  reference: Extract<BriefReference, { designId: string }>,
): Promise<Drawn> {
  const found = await findDesign(db, workspace, brand.id, reference.designId)
  const design = found && (await storedDesign(db, found.id))
  const cover = design && coverOf(design)
  if (!found || !design || !cover) throw new StartRefused('The reference design has nothing to show', 400)
  const bytes = await inDrawingTurn(async () =>
    drawCover(design, cover, REFERENCE_SIZE, await brandResourcesFor(db, storage, workspace, brand.id, design)),
  )
  return { key: originalKey(workspace, createHash('sha256').update(bytes).digest('hex')), bytes, name: found.name }
}

/**
 * The workspace originals of the brand's assets `ids`, in order. Refuses an id the brand has no asset of, or one a
 * model can't read (an SVG file); with `strict` off such an asset is left out instead.
 */
export async function pictureKeys(
  db: Db,
  workspace: string,
  brand: string,
  ids: string[],
  strict = true,
): Promise<string[]> {
  if (ids.length === 0) return []
  const rows = await db
    .select({ id: assets.id, sha256: assets.sha256, contentType: assets.contentType })
    .from(assets)
    .where(and(eq(assets.workspaceId, workspace), eq(assets.brandId, brand), inArray(assets.id, ids)))
  return ids.flatMap((id) => {
    const row = rows.find((r) => r.id === id)
    if (row && READABLE.includes(row.contentType)) return [originalKey(workspace, row.sha256)]
    if (strict) throw new StartRefused('Pick PNG, JPEG or WebP pictures from the brand’s images', 400)
    return []
  })
}

/** The side of the PNG an SVG logo is drawn at for a model. */
const LOGO_PNG_SIZE = 1024

/**
 * The stored original of the brand's logo asset `id` that a model can read: the original itself when it is a PNG,
 * JPEG or WebP, or the SVG drawn as a PNG and stored next to the originals. Undefined when the logo can't be read.
 */
export async function logoPictureKey(
  db: Db,
  storage: Storage,
  workspace: string,
  brand: string,
  id: string,
): Promise<string | undefined> {
  const [row] = await db
    .select({ sha256: assets.sha256, contentType: assets.contentType })
    .from(assets)
    .where(and(eq(assets.workspaceId, workspace), eq(assets.brandId, brand), eq(assets.id, id)))
  if (!row) return undefined
  const original = originalKey(workspace, row.sha256)
  if (READABLE.includes(row.contentType))
    return (await storage.exists(original).catch(() => false)) ? original : undefined
  if (row.contentType !== SVG) return undefined
  try {
    const svg = await storage.get(original)
    if (!svg) return undefined
    const png = await svgThumbnail(svg, LOGO_PNG_SIZE)
    const key = originalKey(workspace, createHash('sha256').update(png).digest('hex'))
    if (!(await storage.exists(key))) await storage.put(key, png, 'image/png')
    return key
  } catch {
    return undefined
  }
}
