// Bidirectional bridges between Boards and editable Designs (ADR-0026):
// - Make editable: promotes 1 Take (or a size batch of Takes) on a Board into a new editable Design
//   in the same Project, seeding `aiFrames` so `layering` can run on the new Design immediately.
// - Snapshot: renders one Frame of an editable Design on the CPU surface and places it on a Board as
//   a picture with an AI part linking the design.
import { createHash } from 'node:crypto'

import { and, eq, inArray } from 'drizzle-orm'

import { aiBoardTakes, aiFrames, assets, createDesignSave, type Db, designs, newId } from '@dazbee/db'
import { boardOrderBetween } from '@dazbee/doc/board-sync'
import { firstSaved } from '@dazbee/doc/sync'
import {
  blankDesign,
  type BoardContent,
  type BoardMakeEditable,
  type BoardPicture,
  type BoardSnapshotFromDesign,
  byCodeUnits,
  coverFrame,
  defaultBoardPageId,
  designRecords,
  type DesignSummary,
  grownToFit,
  type MakeEditableResult,
  type Member,
  type OpenedBoard,
  parseDesign,
  PICTURE_NAME,
  pictureLayerOf,
  type Rect,
  rowInEmptySpace,
  rowInSection,
  SCHEMA_VERSION,
  wholeBox,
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
  const selected: [string, BoardPicture][] = []
  for (const takeId of uniqueTakeIds) {
    const take = board.content.pictures[takeId]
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
 * Board as a new picture (reverse Editor → Board brainstorm bridge): into section `sectionId` when
 * the Board has it, growing it to fit, otherwise in empty space, in a new section when titled.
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
    const scopeWhere = board.projectId ? eq(assets.projectId, board.projectId) : eq(assets.boardId, board.id)
    let resolvedAssetId: string
    const [existing] = await tx
      .select({ id: assets.id, deletedAt: assets.deletedAt })
      .from(assets)
      .where(
        and(eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId), eq(assets.sha256, sha256), scopeWhere),
      )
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
          projectId: board.projectId,
          designId: null,
          boardId: board.projectId ? null : board.id,
          sha256,
          contentType: 'image/png',
          byteSize: png.byteLength,
          width: frame.width,
          height: frame.height,
          name: takeName,
          tags: ['board-snapshot'],
        })
        .onConflictDoNothing()
      const [stored] = await tx
        .select({ id: assets.id, deletedAt: assets.deletedAt })
        .from(assets)
        .where(
          and(eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId), eq(assets.sha256, sha256), scopeWhere),
        )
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
        return { ...content, pictures: { ...content.pictures, [takeId]: updated[1] } }
      }
      const fallbackPageId = defaultBoardPageId(content)
      const sections = { ...content.sections }
      const size = { width: frame.width, height: frame.height }
      let targetSectionId: string | undefined
      let targetPageId: string
      let spot: Rect

      const existingSection = input.sectionId ? content.sections[input.sectionId] : undefined
      if (existingSection && input.sectionId) {
        targetSectionId = input.sectionId
        targetPageId = existingSection.pageId ?? fallbackPageId
        spot = rowInSection(content, existingSection, targetSectionId, [size])[0] ?? { x: 0, y: 0, ...size }
        sections[targetSectionId] = { ...existingSection, ...wholeBox(grownToFit(existingSection, [spot])) }
      } else {
        targetPageId = input.pageId && content.pages[input.pageId] ? input.pageId : fallbackPageId
        const placed = rowInEmptySpace(content, targetPageId, [size])
        spot = placed.items[0] ?? { x: 0, y: 0, ...size }
        if (input.sectionTitle) {
          targetSectionId = newId()
          sections[targetSectionId] = {
            title: input.sectionTitle,
            ...wholeBox(placed.section),
            order: nextOrder(Object.values(sections).map((s) => s.order)),
            pageId: targetPageId,
          }
        }
      }

      const take: BoardPicture = {
        name: takeName,
        x: Math.round(spot.x),
        y: Math.round(spot.y),
        width: frame.width,
        height: frame.height,
        order: nextOrder(stackOrders(content)),
        pageId: targetPageId,
        ...(targetSectionId ? { sectionId: targetSectionId } : {}),
        assetId: resolvedAssetId,
        ai: {
          state: 'ready',
          versions: [],
          designId: designSummary.id,
          snapshotOf: designSummary.id,
          snapshotAt: new Date().toISOString(),
        },
      }
      return { ...content, sections, pictures: { ...content.pictures, [takeId]: take } }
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
): [string, BoardPicture] | undefined {
  let latest: [string, BoardPicture] | undefined
  for (const entry of Object.entries(content.pictures)) {
    if (entry[1].ai?.snapshotOf !== designId) continue
    if (!latest || byCodeUnits(entry[1].ai.snapshotAt ?? '', latest[1].ai?.snapshotAt ?? '') > 0) latest = entry
  }
  if (!latest || latest[1].ai?.state !== 'ready') return undefined
  const [takeId, take] = latest
  const shown = withPicture(take, { name: take.name, ...picture }, now)
  return [takeId, { ...shown, ai: { ...(shown.ai ?? { state: 'ready', versions: [] }), snapshotAt: now } }]
}

/**
 * Picture `take` showing a new picture in its place: its old picture and the new one join its AI
 * part's versions, as a refine's do, so the one it showed can be picked again.
 */
export function withPicture(
  take: BoardPicture,
  picture: { assetId: string; name: string; width: number; height: number },
  now = new Date().toISOString(),
): BoardPicture {
  const ai = take.ai ?? { state: 'ready' as const, versions: [] }
  const kept =
    take.assetId && take.assetId !== picture.assetId && !ai.versions.some((v) => v.assetId === take.assetId)
      ? [...ai.versions, { assetId: take.assetId, createdAt: now }]
      : ai.versions
  const versions = kept.some((v) => v.assetId === picture.assetId)
    ? kept
    : [...kept, { assetId: picture.assetId, createdAt: now }].slice(-40)
  return { ...take, ...picture, ai: { ...ai, state: 'ready', versions } }
}

/** `content` with design `designId` linked on each of pictures `takeIds` it still holds; null when it holds none. */
function stampDesign(content: BoardContent, takeIds: string[], designId: string): BoardContent | null {
  const pictures = { ...content.pictures }
  let stamped = false
  for (const takeId of takeIds) {
    const take = pictures[takeId]
    if (!take) continue
    pictures[takeId] = { ...take, ai: { ...(take.ai ?? { state: 'ready', versions: [] }), designId } }
    stamped = true
  }
  return stamped ? { ...content, pictures } : null
}

function buildDesignFromTakes(designId: string, name: string, selected: [string, BoardPicture][]) {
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

/** Every picture's and note's order: they stack together, so a new one goes after all of them. */
function stackOrders(content: Pick<BoardContent, 'pictures' | 'notes'>): string[] {
  return [content.pictures, content.notes].flatMap((kind) => Object.values(kind).map((item) => item.order))
}

function nextOrder(existing: string[]): string {
  if (existing.length === 0) return boardOrderBetween(null, null)
  let last = existing[0] as string
  for (let i = 1; i < existing.length; i += 1) {
    const item = existing[i] as string
    if (item > last) last = item
  }
  return boardOrderBetween(last, null)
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
