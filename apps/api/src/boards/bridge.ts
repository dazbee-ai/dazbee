// Bidirectional bridges between Boards and editable Designs (ADR-0026):
// - Make editable: promotes 1 Take (or a size batch of Takes) on a Board into a new editable Design
//   in the same Project, seeding `aiFrames` so `layering` can run on the new Design immediately.
// - Snapshot: renders one Frame of an editable Design on the CPU surface and appends it as a flat
//   Take on a Board.
import { createHash } from 'node:crypto'

import { and, eq, inArray } from 'drizzle-orm'

import { aiBoardTakes, aiFrames, assets, createDesignSave, type Db, designs, newId } from '@dazbee/db'
import { firstSaved } from '@dazbee/doc/sync'
import {
  blankDesign,
  type BoardContent,
  type BoardMakeEditable,
  type BoardSnapshotFromDesign,
  type BoardTake,
  byCodeUnits,
  coverFrame,
  defaultBoardPageId,
  designRecords,
  type DesignSummary,
  FRAME_GAP,
  type MakeEditableResult,
  type Member,
  type OpenedBoard,
  parseDesign,
  PICTURE_NAME,
  pictureLayerOf,
  SCHEMA_VERSION,
} from '@dazbee/schema'
import { originalKey, type Storage } from '@dazbee/storage'

import { drawCover } from '../drawing/design-thumbnails.ts'
import { inDrawingTurn } from '../drawing/drawing-turn.ts'
import { brandResourcesFor } from '../drawing/render.ts'
import { findDesign, storedDesign } from '../workspace/designs.ts'
import { BoardRefusal, findBoard, writeBoard } from './boards.ts'

const designCols = {
  id: designs.id,
  brandId: designs.brandId,
  projectId: designs.projectId,
  sourceBoardId: designs.sourceBoardId,
  sourceTakeId: designs.sourceTakeId,
  name: designs.name,
  createdAt: designs.createdAt,
  updatedAt: designs.updatedAt,
}

/**
 * Promotes one Take (or a size batch of Takes) on a Board into a new editable Design in the same
 * Project (ADR-0026). Places each selected Take as a Frame on Page 1 with its picture as a full-bleed
 * image graphic, seeds `aiFrames` so layering can start right away, stores `sourceBoardId` +
 * `sourceTakeId` on the Design, and stamps `designId` back onto each promoted Take on the Board.
 */
export async function makeEditableFromBoard(
  db: Db,
  workspaceId: string,
  brandId: string,
  boardId: string,
  member: Member,
  input: BoardMakeEditable,
): Promise<MakeEditableResult> {
  const board = await findBoard(db, workspaceId, brandId, boardId)
  if (!board) throw new BoardRefusal(404, 'No such board')

  const uniqueTakeIds = [...new Set(input.takeIds)]
  const selected: [string, BoardTake][] = []
  for (const takeId of uniqueTakeIds) {
    const take = board.content.takes[takeId]
    if (!take) throw new BoardRefusal(400, `No such take "${takeId}" on this board`)
    if (!take.assetId) throw new BoardRefusal(400, `Take "${take.name}" has no picture yet`)
    selected.push([takeId, take])
  }

  const designId = newId()
  const firstTake = selected[0]
  if (!firstTake) throw new BoardRefusal(400, 'Select at least one take')
  const designName = input.name ?? firstTake[1].name ?? 'Untitled design'
  const built = buildDesignFromTakes(designId, designName, selected)
  const parsed = parseDesign(built)
  if (!parsed.success) throw new BoardRefusal(400, `Could not build design: ${parsed.errors.slice(0, 5).join('; ')}`)
  const saved = firstSaved(designRecords(parsed.design), newId())

  const frameIds = Object.keys(parsed.design.frames)
  const assetIds = selected.flatMap(([, take]) => (take.assetId ? [take.assetId] : []))

  const design = await db.transaction(async (tx) => {
    const [designRow] = await tx
      .insert(designs)
      .values({
        id: designId,
        workspaceId,
        brandId,
        projectId: board.projectId,
        sourceBoardId: board.id,
        sourceTakeId: firstTake[0],
        name: designName,
        schemaVersion: SCHEMA_VERSION,
      })
      .returning(designCols)
    if (!designRow) throw new Error('insert returned no design')
    await createDesignSave(tx, designId, saved)

    const [aiTakes, knownAssets] = await Promise.all([
      tx
        .select()
        .from(aiBoardTakes)
        .where(and(eq(aiBoardTakes.boardId, board.id), inArray(aiBoardTakes.takeId, uniqueTakeIds))),
      assetIds.length > 0
        ? tx
            .select({ id: assets.id })
            .from(assets)
            .where(and(eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId), inArray(assets.id, assetIds)))
        : Promise.resolve([]),
    ])
    const aiTakeById = new Map(aiTakes.map((row) => [row.takeId, row]))
    const assetSet = new Set(knownAssets.map((row) => row.id))

    if (frameIds.length > 0) {
      await tx.insert(aiFrames).values(
        selected.flatMap(([takeId, take], index) => {
          const frameId = frameIds[index]
          if (!frameId) return []
          const aiTake = aiTakeById.get(takeId)
          return [
            {
              designId,
              frameId,
              briefId: aiTake?.briefId ?? null,
              jobId: aiTake?.jobId ?? 'board-promote',
              callIndex: aiTake?.callIndex ?? 0,
              kind: aiTake?.kind ?? ('draft' as const),
              state: 'arrived' as const,
              assetId: take.assetId && assetSet.has(take.assetId) ? take.assetId : null,
            },
          ]
        }),
      )
    }

    await writeBoard(tx, board.id, member, (content) => stampDesign(content, uniqueTakeIds, designId))
    return toDesignSummary(designRow)
  })
  const promoted = await findBoard(db, workspaceId, brandId, boardId)
  if (!promoted) throw new BoardRefusal(404, 'No such board')
  return { design, board: promoted }
}

/**
 * Renders one Frame of an editable Design on the CPU surface and drops the resulting PNG onto a
 * Board as a new flat Take (reverse Editor → Board brainstorm bridge).
 */
export async function snapshotDesignToBoard(
  db: Db,
  storage: Storage,
  workspaceId: string,
  brandId: string,
  boardId: string,
  { member, input }: { member: Member; input: BoardSnapshotFromDesign },
): Promise<{ takeId: string; assetId: string; board: OpenedBoard }> {
  const [board, designSummary] = await Promise.all([
    findBoard(db, workspaceId, brandId, boardId),
    findDesign(db, workspaceId, brandId, input.designId),
  ])
  if (!board) throw new BoardRefusal(404, 'No such board')
  if (!designSummary) throw new BoardRefusal(404, 'No such design')

  const design = await storedDesign(db, designSummary.id)
  if (!design) throw new BoardRefusal(409, 'This design has nothing stored yet')
  const frameId = input.frameId ?? coverFrame(design)?.[0]
  const frame = frameId ? design.frames[frameId] : undefined
  if (!frameId || !frame) throw new BoardRefusal(404, 'No such frame in this design')

  const png = await inDrawingTurn(async () =>
    drawCover(
      design,
      { frameId, width: frame.width, height: frame.height },
      Math.max(frame.width, frame.height),
      await brandResourcesFor(db, storage, workspaceId, brandId, design),
    ),
  )

  const sha256 = createHash('sha256').update(png).digest('hex')
  const key = originalKey(workspaceId, sha256)
  if (!(await storage.exists(key))) await storage.put(key, png, 'image/png')

  let takeId = newId()
  const takeName = input.name ?? `${designSummary.name} · ${frame.name}`.slice(0, 120)

  const assetId = await db.transaction(async (tx) => {
    let resolvedAssetId: string
    const [existing] = await tx
      .select({ id: assets.id, deletedAt: assets.deletedAt })
      .from(assets)
      .where(and(eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId), eq(assets.sha256, sha256)))
      .limit(1)
    if (existing) {
      resolvedAssetId = existing.id
      if (existing.deletedAt) {
        await tx.update(assets).set({ deletedAt: null }).where(eq(assets.id, existing.id))
      }
    } else {
      const candidateId = newId()
      await tx
        .insert(assets)
        .values({
          id: candidateId,
          workspaceId,
          brandId,
          sha256,
          contentType: 'image/png',
          byteSize: png.byteLength,
          width: frame.width,
          height: frame.height,
          name: takeName,
          tags: ['board-snapshot'],
        })
        .onConflictDoNothing({ target: [assets.brandId, assets.sha256] })
      const [stored] = await tx
        .select({ id: assets.id, deletedAt: assets.deletedAt })
        .from(assets)
        .where(and(eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId), eq(assets.sha256, sha256)))
        .limit(1)
      if (!stored) throw new Error('snapshot asset insert returned no row')
      resolvedAssetId = stored.id
      if (stored.deletedAt) {
        await tx.update(assets).set({ deletedAt: null }).where(eq(assets.id, stored.id))
      }
    }

    await writeBoard(tx, board.id, member, (content) => {
      const updated = input.update
        ? updatedSnapshot(content, designSummary.id, {
            assetId: resolvedAssetId,
            width: frame.width,
            height: frame.height,
            ...(input.name !== undefined && { name: takeName }),
          })
        : undefined
      if (updated) {
        takeId = updated[0]
        return { ...content, takes: { ...content.takes, [takeId]: updated[1] } }
      }
      const fallbackPageId = defaultBoardPageId(content)
      const sections = { ...content.sections }
      let targetSectionId: string | undefined
      let targetPageId: string

      const existingSection = input.sectionId ? content.sections[input.sectionId] : undefined
      if (existingSection && input.sectionId) {
        targetSectionId = input.sectionId
        targetPageId = existingSection.pageId ?? fallbackPageId
      } else {
        targetPageId = input.pageId && content.pages[input.pageId] ? input.pageId : fallbackPageId
        if (input.sectionTitle) {
          targetSectionId = newId()
          sections[targetSectionId] = {
            title: input.sectionTitle,
            order: nextOrder(Object.values(sections).map((s) => s.order)),
            pageId: targetPageId,
          }
        }
      }

      const spot = nextTakeSpot(content, targetPageId, fallbackPageId, targetSectionId)
      const take: BoardTake = {
        name: takeName,
        x: spot.x,
        y: spot.y,
        width: frame.width,
        height: frame.height,
        order: nextOrder(stackOrders(content)),
        pageId: targetPageId,
        ...(targetSectionId ? { sectionId: targetSectionId } : {}),
        state: 'ready',
        assetId: resolvedAssetId,
        versions: [],
        designId: designSummary.id,
        snapshotOf: designSummary.id,
        snapshotAt: new Date().toISOString(),
      }
      return { ...content, sections, takes: { ...content.takes, [takeId]: take } }
    })
    return resolvedAssetId
  })
  const updatedBoard = await findBoard(db, workspaceId, brandId, boardId)
  if (!updatedBoard) throw new BoardRefusal(404, 'No such board')
  return { takeId, assetId, board: updatedBoard }
}

/**
 * The snapshot Take of design `designId` an Update replaces, with its id, showing the new picture
 * in its place: the latest by when it was taken of the Takes Snapshot to board marked as the
 * design's. It keeps its name unless `picture` gives one. Undefined when the design has no snapshot
 * on the Board, or its latest is still waiting or being split, so a new Take lands instead.
 */
export function updatedSnapshot(
  content: BoardContent,
  designId: string,
  picture: { assetId: string; width: number; height: number; name?: string },
  now = new Date().toISOString(),
): [string, BoardTake] | undefined {
  let latest: [string, BoardTake] | undefined
  for (const entry of Object.entries(content.takes)) {
    if (entry[1].snapshotOf !== designId) continue
    if (!latest || byCodeUnits(entry[1].snapshotAt ?? '', latest[1].snapshotAt ?? '') > 0) latest = entry
  }
  if (!latest || latest[1].state !== 'ready') return undefined
  const [takeId, take] = latest
  return [takeId, { ...withPicture(take, { name: take.name, ...picture }, now), snapshotAt: now }]
}

/**
 * Take `take` showing a new picture in its place: its old picture and the new one join its versions,
 * as a refine's do, so the one it showed can be picked again.
 */
export function withPicture(
  take: BoardTake,
  picture: { assetId: string; name: string; width: number; height: number },
  now = new Date().toISOString(),
): BoardTake {
  const kept =
    take.assetId && take.assetId !== picture.assetId && !take.versions.some((v) => v.assetId === take.assetId)
      ? [...take.versions, { assetId: take.assetId, createdAt: now }]
      : take.versions
  const versions = kept.some((v) => v.assetId === picture.assetId)
    ? kept
    : [...kept, { assetId: picture.assetId, createdAt: now }].slice(-40)
  return { ...take, ...picture, state: 'ready', versions }
}

/** `content` with design `designId` linked on each of takes `takeIds` it still holds; null when it holds none. */
function stampDesign(content: BoardContent, takeIds: string[], designId: string): BoardContent | null {
  const takes = { ...content.takes }
  let stamped = false
  for (const takeId of takeIds) {
    const take = takes[takeId]
    if (!take) continue
    takes[takeId] = { ...take, designId }
    stamped = true
  }
  return stamped ? { ...content, takes } : null
}

function buildDesignFromTakes(designId: string, name: string, selected: [string, BoardTake][]) {
  const base = blankDesign(
    { designId, name },
    selected.map(([, take]) => ({ name: take.name, width: take.width, height: take.height })),
  )
  const frameEntries = Object.entries(base.frames)
  const nodes: Record<string, unknown> = {}
  const sharedLink = newId()
  for (let i = 0; i < frameEntries.length; i += 1) {
    const frameEntry = frameEntries[i]
    const selectedEntry = selected[i]
    if (!frameEntry || !selectedEntry) continue
    const [frameId] = frameEntry
    const [, take] = selectedEntry
    if (!take.assetId) continue
    const layerId = pictureLayerOf(frameId)
    nodes[layerId] = {
      type: 'graphic',
      parentId: frameId,
      index: 'a0',
      name: PICTURE_NAME,
      link: sharedLink,
      props: {
        x: 0,
        y: 0,
        width: take.width,
        height: take.height,
        shape: { kind: 'rect' },
        fills: [{ type: 'image', assetId: take.assetId, fit: 'fill', opacity: 1 }],
      },
    }
  }
  return { ...base, nodes }
}

function nextTakeSpot(
  content: BoardContent,
  pageId: string,
  fallbackPageId: string,
  sectionId?: string,
): { x: number; y: number } {
  if (sectionId) {
    let right = -Infinity
    let top = Infinity
    let any = false
    for (const take of Object.values(content.takes)) {
      if (take.sectionId !== sectionId || (take.pageId ?? fallbackPageId) !== pageId) continue
      right = Math.max(right, take.x + take.width)
      top = Math.min(top, take.y)
      any = true
    }
    for (const ref of Object.values(content.refs)) {
      if (ref.sectionId !== sectionId || (ref.pageId ?? fallbackPageId) !== pageId) continue
      right = Math.max(right, ref.x + ref.width)
      top = Math.min(top, ref.y)
      any = true
    }
    if (any) return { x: right + FRAME_GAP, y: Number.isFinite(top) ? top : 0 }
  }
  let right = -Infinity
  let any = false
  for (const take of Object.values(content.takes)) {
    if ((take.pageId ?? fallbackPageId) !== pageId) continue
    right = Math.max(right, take.x + take.width)
    any = true
  }
  for (const ref of Object.values(content.refs)) {
    if ((ref.pageId ?? fallbackPageId) !== pageId) continue
    right = Math.max(right, ref.x + ref.width)
    any = true
  }
  for (const note of Object.values(content.notes)) {
    if ((note.pageId ?? fallbackPageId) !== pageId) continue
    right = Math.max(right, note.x + note.width)
    any = true
  }
  return { x: any ? right + FRAME_GAP : 0, y: 0 }
}

/** Every picture's and note's order: they stack together, so a new one goes after all of them. */
function stackOrders(content: Pick<BoardContent, 'takes' | 'refs' | 'notes'>): string[] {
  return [content.takes, content.refs, content.notes].flatMap((kind) => Object.values(kind).map((item) => item.order))
}

function nextOrder(existing: string[]): string {
  if (existing.length === 0) return 'a0'
  const sorted = [...existing].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  return `${sorted[sorted.length - 1]}1`
}

function toDesignSummary(row: {
  id: string
  brandId: string
  projectId: string | null
  sourceBoardId: string | null
  sourceTakeId: string | null
  name: string
  createdAt: Date
  updatedAt: Date
}): DesignSummary {
  return {
    id: row.id,
    brandId: row.brandId,
    projectId: row.projectId,
    sourceBoardId: row.sourceBoardId,
    sourceTakeId: row.sourceTakeId,
    name: row.name,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}
