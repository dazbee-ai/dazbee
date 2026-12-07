// A brand's designs, always read and written within one workspace.
import { and, asc, desc, eq, isNull } from 'drizzle-orm'

import { assets, boards, createDesignSave, type Db, designs, loadDesignRows, newId } from '@dazbee/db'
import { firstSaved, storedDesign as readStoredDesign } from '@dazbee/doc/sync'
import {
  BLANK_SIZE,
  blankDesign,
  type Design,
  type DesignInput,
  designRecords,
  type DesignSummary,
  parseDesign,
  SCHEMA_VERSION,
  type UpdateDesign,
} from '@dazbee/schema'

import { rollDraftAssetsToProject } from '../assets/scope-roll.ts'
import { hasProject, ProjectRefusal } from '../projects/projects.ts'

export class InvalidContent extends Error {}

export interface ListDesignsFilter {
  /** Filter to one project, or `null` for loose Draft designs; omit for every design of the brand. */
  projectId?: string | null
}

export interface CreateDesignMeta {
  projectId?: string | null | undefined
  sourceBoardId?: string | null | undefined
  sourceTakeId?: string | null | undefined
}

const summary = {
  id: designs.id,
  brandId: designs.brandId,
  projectId: designs.projectId,
  sourceBoardId: designs.sourceBoardId,
  sourceTakeId: designs.sourceTakeId,
  name: designs.name,
  createdAt: designs.createdAt,
  updatedAt: designs.updatedAt,
}
const toSummary = (row: {
  id: string
  brandId: string
  projectId: string | null
  sourceBoardId: string | null
  sourceTakeId: string | null
  name: string
  createdAt: Date
  updatedAt: Date
}): DesignSummary => ({ ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() })

/** What a design starts as when nothing else is given: one page holding one empty Feed square frame. */
const startingDesign = (designId: string, name: string): DesignInput =>
  blankDesign({ designId, name }, [{ name: 'Feed square', width: BLANK_SIZE.width, height: BLANK_SIZE.height }])

export async function listDesigns(
  db: Db,
  workspaceId: string,
  brandId: string,
  filter: ListDesignsFilter = {},
): Promise<DesignSummary[]> {
  const conditions = [eq(designs.workspaceId, workspaceId), eq(designs.brandId, brandId)]
  if (filter.projectId === null) conditions.push(isNull(designs.projectId))
  else if (filter.projectId !== undefined) conditions.push(eq(designs.projectId, filter.projectId))
  const rows = await db
    .select(summary)
    .from(designs)
    .where(and(...conditions))
    .orderBy(desc(designs.updatedAt), asc(designs.id))
  return rows.map(toSummary)
}

export async function findDesign(
  db: Db,
  workspaceId: string,
  brandId: string,
  designId: string,
): Promise<DesignSummary | null> {
  const [row] = await db
    .select(summary)
    .from(designs)
    .where(and(eq(designs.id, designId), eq(designs.workspaceId, workspaceId), eq(designs.brandId, brandId)))
  return row ? toSummary(row) : null
}

/** Updates a design's name and/or project assignment; null when there is no such design. */
export async function updateDesign(
  db: Db,
  workspaceId: string,
  brandId: string,
  designId: string,
  input: UpdateDesign,
): Promise<DesignSummary | null> {
  const patch: Partial<typeof designs.$inferInsert> = {}
  if (input.name !== undefined) patch.name = input.name
  if (input.projectId !== undefined) {
    if (input.projectId !== null && !(await hasProject(db, workspaceId, brandId, input.projectId))) {
      throw new ProjectRefusal(404, 'No such project')
    }
    patch.projectId = input.projectId
    patch.updatedAt = new Date()
  }
  const [row] = await db
    .update(designs)
    .set(patch)
    .where(and(eq(designs.id, designId), eq(designs.workspaceId, workspaceId), eq(designs.brandId, brandId)))
    .returning(summary)
  if (row && input.projectId) {
    await rollDraftAssetsToProject(db, workspaceId, brandId, { designId }, input.projectId)
  }
  return row ? toSummary(row) : null
}

/** Renames a design of the brand; null when there is no such design. */
export async function renameDesign(
  db: Db,
  workspaceId: string,
  brandId: string,
  designId: string,
  name: string,
): Promise<DesignSummary | null> {
  return updateDesign(db, workspaceId, brandId, designId, { name })
}

/** Deletes a design of the brand, its design-scoped assets, and its stored state; false when there is no such design. */
export async function deleteDesign(db: Db, workspaceId: string, brandId: string, designId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: designs.id })
      .from(designs)
      .where(and(eq(designs.id, designId), eq(designs.workspaceId, workspaceId), eq(designs.brandId, brandId)))
      .for('update')
    if (!existing) return false
    await tx
      .delete(assets)
      .where(and(eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId), eq(assets.designId, designId)))
    await tx
      .delete(designs)
      .where(and(eq(designs.id, designId), eq(designs.workspaceId, workspaceId), eq(designs.brandId, brandId)))
    return true
  })
}

/**
 * Creates a design and its first stored state together (D8), so the sync server never opens a design
 * with nothing in it. `content` is checked like any design; its id and name become the new design's,
 * and everything else it holds is stored, its sections and connectors too (`designRecords`). The
 * design's record is at the schema version of now, and its state under a sync id of its own.
 */
export async function createDesign(
  db: Db,
  workspaceId: string,
  brandId: string,
  name: string,
  content?: unknown,
  meta: CreateDesignMeta = {},
): Promise<DesignSummary> {
  const projectId = meta.projectId ?? null
  if (projectId !== null && !(await hasProject(db, workspaceId, brandId, projectId))) {
    throw new ProjectRefusal(404, 'No such project')
  }
  const sourceBoardId = meta.sourceBoardId ?? null
  if (sourceBoardId !== null) {
    const [board] = await db
      .select({ id: boards.id })
      .from(boards)
      .where(and(eq(boards.id, sourceBoardId), eq(boards.workspaceId, workspaceId), eq(boards.brandId, brandId)))
    if (!board) throw new InvalidContent('No such source board in this brand')
  }
  const id = newId()
  const input = withMeta(content ?? startingDesign(id, name), id, name)
  const parsed = parseDesign(input)
  if (!parsed.success) throw new InvalidContent(parsed.errors.slice(0, 5).join('; '))
  const saved = firstSaved(designRecords(parsed.design), newId())
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(designs)
      .values({
        id,
        workspaceId,
        brandId,
        projectId,
        sourceBoardId,
        sourceTakeId: meta.sourceTakeId ?? null,
        name,
        schemaVersion: SCHEMA_VERSION,
      })
      .returning(summary)
    if (!row) throw new Error('insert returned no design')
    await createDesignSave(tx, id, saved)
    return toSummary(row)
  })
}

/** The schema version a design of the brand is at, or null when the workspace has no such design. */
export async function designSchemaVersion(
  db: Db,
  workspaceId: string,
  brandId: string,
  designId: string,
): Promise<number | null> {
  const [row] = await db
    .select({ schemaVersion: designs.schemaVersion })
    .from(designs)
    .where(and(eq(designs.id, designId), eq(designs.workspaceId, workspaceId), eq(designs.brandId, brandId)))
  return row?.schemaVersion ?? null
}

/**
 * The design as the sync server stores it (D8): its folded state with its journal replayed, read in
 * one snapshot, so it is what a tab opening it now would get; null when it has none. What the read
 * leaves out is logged.
 */
export async function storedDesign(db: Db, designId: string): Promise<Design | null> {
  const rows = await loadDesignRows(db, designId)
  if (!rows) return null
  const { design, leftOut } = readStoredDesign(rows)
  if (leftOut.length > 0) console.warn(`design ${designId}: the stored design leaves out ${JSON.stringify(leftOut)}`)
  return design
}

function withMeta(content: unknown, designId: string, name: string): unknown {
  if (typeof content !== 'object' || content === null || !('meta' in content)) return content
  const { meta } = content as { meta: unknown }
  return {
    ...content,
    meta: typeof meta === 'object' && meta !== null ? { ...meta, designId, name } : meta,
  }
}
