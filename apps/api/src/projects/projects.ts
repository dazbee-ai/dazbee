// A brand's projects (ADR-0026): campaign folders holding a brief, attachments, at most one Board,
// and any number of Designs.
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'

import { assetFolders, assets, boards, type Db, designs, newId, projects } from '@dazbee/db'
import { type CreateProject, type ProjectSummary, summarizeBoardContent, type UpdateProject } from '@dazbee/schema'

import { deleteAssetFoldersWhere } from '../assets/folders.ts'

/** Refusal with an HTTP status for project references (e.g. assigning a design to a missing project). */
export class ProjectRefusal extends Error {
  readonly status: 400 | 404 | 409
  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

export interface ListProjectsFilter {
  /** `'false'` (default) returns active projects, `'true'` archived projects, `'all'` both. */
  archived?: 'false' | 'true' | 'all'
}

interface ProjectRow {
  id: string
  brandId: string
  name: string
  brief: string
  attachmentAssetIds: string[]
  archivedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

const projectCols = {
  id: projects.id,
  brandId: projects.brandId,
  name: projects.name,
  brief: projects.brief,
  attachmentAssetIds: projects.attachmentAssetIds,
  archivedAt: projects.archivedAt,
  createdAt: projects.createdAt,
  updatedAt: projects.updatedAt,
}

/** Lists projects of a brand, newest updated first, filtered by archive state (active by default). */
export async function listProjects(
  db: Db,
  workspaceId: string,
  brandId: string,
  filter: ListProjectsFilter = {},
): Promise<ProjectSummary[]> {
  const conditions = [eq(projects.workspaceId, workspaceId), eq(projects.brandId, brandId)]
  const archived = filter.archived ?? 'false'
  if (archived === 'true') conditions.push(isNotNull(projects.archivedAt))
  else if (archived === 'false') conditions.push(isNull(projects.archivedAt))
  const rows = await db
    .select(projectCols)
    .from(projects)
    .where(and(...conditions))
    .orderBy(desc(projects.updatedAt), asc(projects.id))
  return attachSummaries(db, workspaceId, brandId, rows)
}

/** Finds one project of a brand; null when it does not exist in that workspace and brand. */
export async function findProject(
  db: Db,
  workspaceId: string,
  brandId: string,
  projectId: string,
): Promise<ProjectSummary | null> {
  const [row] = await db
    .select(projectCols)
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId), eq(projects.brandId, brandId)))
  if (!row) return null
  const [summary] = await attachSummaries(db, workspaceId, brandId, [row])
  return summary ?? null
}

/** Whether `projectId` exists in `workspaceId` and `brandId`. */
export async function hasProject(db: Db, workspaceId: string, brandId: string, projectId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId), eq(projects.brandId, brandId)))
  return Boolean(row)
}

/** Creates a project in the brand. */
export async function createProject(
  db: Db,
  workspaceId: string,
  brandId: string,
  input: CreateProject,
): Promise<ProjectSummary> {
  await assertBrandAssets(db, workspaceId, brandId, input.attachmentAssetIds)
  const id = newId()
  const [row] = await db
    .insert(projects)
    .values({
      id,
      workspaceId,
      brandId,
      name: input.name,
      brief: input.brief,
      attachmentAssetIds: input.attachmentAssetIds,
    })
    .returning(projectCols)
  if (!row) throw new Error('insert returned no project')
  return toSummary(row, null, 0, [])
}

/** Updates a project's name, brief or attachments; null when no such project exists. */
export async function updateProject(
  db: Db,
  workspaceId: string,
  brandId: string,
  projectId: string,
  input: UpdateProject,
): Promise<ProjectSummary | null> {
  if (input.attachmentAssetIds !== undefined) {
    await assertBrandAssets(db, workspaceId, brandId, input.attachmentAssetIds)
  }
  const patch: Record<string, unknown> = { updatedAt: new Date() }
  if (input.name !== undefined) patch.name = input.name
  if (input.brief !== undefined) patch.brief = input.brief
  if (input.attachmentAssetIds !== undefined) patch.attachmentAssetIds = input.attachmentAssetIds
  if (input.archived !== undefined) {
    patch.archivedAt = input.archived ? sql`coalesce(${projects.archivedAt}, now())` : null
  }
  const [row] = await db
    .update(projects)
    .set(patch)
    .where(and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId), eq(projects.brandId, brandId)))
    .returning(projectCols)
  if (!row) return null
  const [summary] = await attachSummaries(db, workspaceId, brandId, [row])
  return summary ?? null
}

/** Deletes a project and its project-scoped assets; its board and designs stay in the brand as drafts (`project_id` set null). */
export async function deleteProject(db: Db, workspaceId: string, brandId: string, projectId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId), eq(projects.brandId, brandId)))
      .for('update')
    if (!existing) return false
    await tx
      .delete(assets)
      .where(and(eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId), eq(assets.projectId, projectId)))
    await deleteAssetFoldersWhere(
      tx,
      and(
        eq(assetFolders.workspaceId, workspaceId),
        eq(assetFolders.brandId, brandId),
        eq(assetFolders.projectId, projectId),
      ),
    )
    await tx
      .delete(projects)
      .where(and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId), eq(projects.brandId, brandId)))
    return true
  })
}

async function assertBrandAssets(
  db: Db,
  workspaceId: string,
  brandId: string,
  assetIds: readonly string[],
): Promise<void> {
  const unique = [...new Set(assetIds)]
  if (unique.length === 0) return
  const rows = await db
    .select({ id: assets.id })
    .from(assets)
    .where(and(eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId), inArray(assets.id, unique)))
  if (rows.length !== unique.length) {
    throw new ProjectRefusal(400, 'Every project attachment must belong to this brand')
  }
}

async function attachSummaries(
  db: Db,
  workspaceId: string,
  brandId: string,
  rows: ProjectRow[],
): Promise<ProjectSummary[]> {
  if (rows.length === 0) return []
  const ids = rows.map((row) => row.id)
  const [boardRows, countRows] = await Promise.all([
    db
      .select({ id: boards.id, projectId: boards.projectId, content: boards.content })
      .from(boards)
      .where(and(eq(boards.workspaceId, workspaceId), eq(boards.brandId, brandId), inArray(boards.projectId, ids))),
    db
      .select({ projectId: designs.projectId, count: sql<number>`count(*)::int` })
      .from(designs)
      .where(and(eq(designs.workspaceId, workspaceId), eq(designs.brandId, brandId), inArray(designs.projectId, ids)))
      .groupBy(designs.projectId),
  ])
  const boardByProject = new Map<string, { id: string; previewAssetIds: string[] }>()
  for (const b of boardRows) {
    if (b.projectId) {
      boardByProject.set(b.projectId, {
        id: b.id,
        previewAssetIds: summarizeBoardContent(b.content).previewAssetIds,
      })
    }
  }
  const countByProject = new Map<string, number>()
  for (const c of countRows) if (c.projectId) countByProject.set(c.projectId, c.count)
  return rows.map((row) => {
    const board = boardByProject.get(row.id)
    return toSummary(row, board?.id ?? null, countByProject.get(row.id) ?? 0, board?.previewAssetIds ?? [])
  })
}

function toSummary(
  row: ProjectRow,
  boardId: string | null,
  designCount: number,
  previewAssetIds: string[],
): ProjectSummary {
  return {
    id: row.id,
    brandId: row.brandId,
    name: row.name,
    brief: row.brief,
    attachmentAssetIds: row.attachmentAssetIds,
    boardId,
    designCount,
    previewAssetIds,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}
