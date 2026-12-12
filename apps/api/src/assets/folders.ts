// User-created nested asset folders and auto-folder summaries (Projects, AI, Drafts) per brand.
import { and, asc, desc, eq, inArray, isNull, type SQL, sql } from 'drizzle-orm'

import { assetFolders, assets, type Db, newId, projects } from '@dazbee/db'
import {
  AI_PART_TAG,
  AI_TAG,
  type AssetFolderSummary,
  type AssetFolderTree,
  type CreateAssetFolder,
  LINK_PICTURE_TAG,
  MAX_ASSET_FOLDER_DEPTH,
  type ProjectAssetFolderSummary,
  type UpdateAssetFolder,
} from '@dazbee/schema'

import { type DbOrTx, isUniqueViolation } from './asset-queries.ts'
import {
  buildFolderSummaries,
  depthOf,
  descendantsOf,
  disambiguateFolderName,
  type FolderRow,
  hasSiblingConflict,
  PREVIEW_LIMIT,
  subtreeHeight,
} from './folder-tree.ts'

export class FolderRefusal extends Error {
  readonly status: 400 | 404 | 409
  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

const DUPLICATE_FOLDER_MSG = 'A folder with that name already exists here'

/** Returns the complete folder tree and auto-folder summaries (Projects, AI, Drafts) for a brand. */
export async function listAssetFolders(db: Db, workspaceId: string, brandId: string): Promise<AssetFolderTree> {
  const [folderRows, projectRows, assetRows] = await Promise.all([
    loadBrandFolders(db, workspaceId, brandId),
    db
      .select({
        id: projects.id,
        name: projects.name,
        archivedAt: projects.archivedAt,
        updatedAt: projects.updatedAt,
      })
      .from(projects)
      .where(and(eq(projects.workspaceId, workspaceId), eq(projects.brandId, brandId)))
      .orderBy(desc(projects.updatedAt), asc(projects.id)),
    db
      .select({
        id: assets.id,
        projectId: assets.projectId,
        designId: assets.designId,
        boardId: assets.boardId,
        folderId: assets.folderId,
        tags: assets.tags,
      })
      .from(assets)
      .where(
        and(
          eq(assets.workspaceId, workspaceId),
          eq(assets.brandId, brandId),
          isNull(assets.deletedAt),
          sql`not (${AI_PART_TAG} = any(${assets.tags}))`,
          sql`not (${LINK_PICTURE_TAG} = any(${assets.tags}))`,
        ),
      )
      .orderBy(desc(assets.createdAt), desc(assets.id)),
  ])

  const folders = buildFolderSummaries(folderRows, assetRows)

  const projectAssets = new Map<string, string[]>()
  const projectSubfolders = new Map<string, number>()
  const aiAssetIds: string[] = []
  const draftAssetIds: string[] = []

  for (const f of folderRows) {
    if (f.projectId && !f.parentId) {
      projectSubfolders.set(f.projectId, (projectSubfolders.get(f.projectId) ?? 0) + 1)
    }
  }

  for (const a of assetRows) {
    if (a.tags.includes(AI_TAG)) aiAssetIds.push(a.id)
    if (a.projectId) {
      const list = projectAssets.get(a.projectId) ?? []
      list.push(a.id)
      projectAssets.set(a.projectId, list)
    } else if (a.designId || a.boardId) {
      draftAssetIds.push(a.id)
    }
  }

  const projectFolders: ProjectAssetFolderSummary[] = projectRows.map((p) => {
    const ids = projectAssets.get(p.id) ?? []
    return {
      projectId: p.id,
      name: p.name,
      archived: p.archivedAt !== null,
      assetCount: ids.length,
      subfolderCount: projectSubfolders.get(p.id) ?? 0,
      previewAssetIds: ids.slice(0, PREVIEW_LIMIT),
    }
  })

  return {
    folders,
    projects: projectFolders,
    aiCount: aiAssetIds.length,
    aiPreviewAssetIds: aiAssetIds.slice(0, PREVIEW_LIMIT),
    draftCount: draftAssetIds.length,
    draftPreviewAssetIds: draftAssetIds.slice(0, PREVIEW_LIMIT),
  }
}

export async function createAssetFolder(
  db: Db,
  workspaceId: string,
  brandId: string,
  input: CreateAssetFolder,
): Promise<AssetFolderSummary> {
  try {
    return await db.transaction(async (tx) => {
      await lockBrandFolders(tx, brandId)
      const existing = await loadBrandFolders(tx, workspaceId, brandId)
      const byId = new Map(existing.map((f) => [f.id, f]))

      const parentId = input.parentId ?? null
      let projectId = input.projectId ?? null

      if (parentId) {
        const parent = byId.get(parentId)
        if (!parent) throw new FolderRefusal(404, 'No such parent folder in this brand')
        if (input.projectId !== undefined && (input.projectId ?? null) !== parent.projectId) {
          throw new FolderRefusal(400, 'Subfolder must belong to the same project as its parent folder')
        }
        projectId = parent.projectId
        if (depthOf(byId, parentId) + 1 > MAX_ASSET_FOLDER_DEPTH) {
          throw new FolderRefusal(400, `Folders can be nested at most ${MAX_ASSET_FOLDER_DEPTH} levels deep`)
        }
      } else if (projectId) {
        await assertProjectInBrand(tx, workspaceId, brandId, projectId)
      }

      if (hasSiblingConflict(existing, { projectId, parentId, name: input.name })) {
        throw new FolderRefusal(409, DUPLICATE_FOLDER_MSG)
      }

      const [created] = await tx
        .insert(assetFolders)
        .values({
          id: newId(),
          workspaceId,
          brandId,
          projectId,
          parentId,
          name: input.name,
        })
        .returning()

      if (!created) throw new Error('insert returned no asset folder')
      return {
        id: created.id,
        brandId: created.brandId,
        projectId: created.projectId,
        parentId: created.parentId,
        name: created.name,
        assetCount: 0,
        subfolderCount: 0,
        previewAssetIds: [],
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      }
    })
  } catch (err) {
    if (isUniqueViolation(err)) throw new FolderRefusal(409, DUPLICATE_FOLDER_MSG)
    throw err
  }
}

export async function updateAssetFolder(
  db: Db,
  workspaceId: string,
  brandId: string,
  folderId: string,
  input: UpdateAssetFolder,
): Promise<AssetFolderSummary | null> {
  let updated: boolean
  try {
    updated = await db.transaction(async (tx) => {
      await lockBrandFolders(tx, brandId)
      const existing = await loadBrandFolders(tx, workspaceId, brandId)
      const byId = new Map(existing.map((f) => [f.id, f]))
      const current = byId.get(folderId)
      if (!current) return false

      const nextName = input.name ?? current.name
      let targetParentId = input.parentId !== undefined ? input.parentId : current.parentId
      let targetProjectId = input.projectId !== undefined ? input.projectId : current.projectId

      // Moving to another project without specifying parentId lands at the target project's root.
      if (input.projectId !== undefined && input.parentId === undefined && targetProjectId !== current.projectId) {
        targetParentId = null
      }

      if (targetParentId) {
        const parent = byId.get(targetParentId)
        if (!parent) throw new FolderRefusal(404, 'No such parent folder in this brand')
        if (targetParentId === folderId || descendantsOf(existing, folderId).includes(targetParentId)) {
          throw new FolderRefusal(400, 'A folder cannot be moved into itself or one of its subfolders')
        }
        if (input.projectId !== undefined && (input.projectId ?? null) !== parent.projectId) {
          throw new FolderRefusal(400, 'Target parent folder belongs to a different project')
        }
        targetProjectId = parent.projectId
        const newDepth = depthOf(byId, targetParentId) + subtreeHeight(existing, folderId)
        if (newDepth > MAX_ASSET_FOLDER_DEPTH) {
          throw new FolderRefusal(400, `Folders can be nested at most ${MAX_ASSET_FOLDER_DEPTH} levels deep`)
        }
      } else if (targetProjectId) {
        await assertProjectInBrand(tx, workspaceId, brandId, targetProjectId)
      }

      if (
        hasSiblingConflict(existing, { projectId: targetProjectId, parentId: targetParentId, name: nextName }, folderId)
      ) {
        throw new FolderRefusal(409, DUPLICATE_FOLDER_MSG)
      }

      const scopeChanged = targetProjectId !== current.projectId
      const subtreeIds = scopeChanged ? [folderId, ...descendantsOf(existing, folderId)] : [folderId]

      await tx
        .update(assetFolders)
        .set({
          name: nextName,
          parentId: targetParentId,
          projectId: targetProjectId,
          updatedAt: sql`now()`,
        })
        .where(
          and(
            eq(assetFolders.id, folderId),
            eq(assetFolders.workspaceId, workspaceId),
            eq(assetFolders.brandId, brandId),
          ),
        )

      if (scopeChanged) {
        await moveSubtreeScope(tx, workspaceId, brandId, subtreeIds, targetProjectId)
      }
      return true
    })
  } catch (err) {
    if (isUniqueViolation(err)) throw new FolderRefusal(409, DUPLICATE_FOLDER_MSG)
    throw err
  }

  if (!updated) return null
  const tree = await listAssetFolders(db, workspaceId, brandId)
  return tree.folders.find((f) => f.id === folderId) ?? null
}

/**
 * Deletes a folder without deleting any assets: direct assets and direct child folders move up to
 * the deleted folder's parent (or root). Returns false when no such folder exists.
 */
export async function deleteAssetFolder(
  db: Db,
  workspaceId: string,
  brandId: string,
  folderId: string,
): Promise<boolean> {
  try {
    return await db.transaction(async (tx) => {
      await lockBrandFolders(tx, brandId)
      const existing = await loadBrandFolders(tx, workspaceId, brandId)
      const target = existing.find((f) => f.id === folderId)
      if (!target) return false

      const takenNames = new Set(
        existing
          .filter((f) => f.id !== folderId && f.projectId === target.projectId && f.parentId === target.parentId)
          .map((f) => f.name.toLowerCase()),
      )

      // Move direct child folders up to target.parentId, disambiguating names only if a sibling collides.
      // Temporarily rename the target row first so a child with the exact same name as target never hits 23505.
      const children = existing.filter((f) => f.parentId === folderId)
      if (children.length > 0) {
        await tx
          .update(assetFolders)
          .set({ name: `__deleting_${folderId}_${newId()}` })
          .where(
            and(
              eq(assetFolders.id, folderId),
              eq(assetFolders.workspaceId, workspaceId),
              eq(assetFolders.brandId, brandId),
            ),
          )
      }
      for (const child of children) {
        const nextName = disambiguateFolderName(child.name, takenNames)
        takenNames.add(nextName.toLowerCase())
        await tx
          .update(assetFolders)
          .set({ parentId: target.parentId, name: nextName, updatedAt: sql`now()` })
          .where(
            and(
              eq(assetFolders.id, child.id),
              eq(assetFolders.workspaceId, workspaceId),
              eq(assetFolders.brandId, brandId),
            ),
          )
      }

      // Move direct assets up to target.parentId (or null for root).
      await tx
        .update(assets)
        .set({ folderId: target.parentId })
        .where(and(eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId), eq(assets.folderId, folderId)))

      await tx
        .delete(assetFolders)
        .where(
          and(
            eq(assetFolders.id, folderId),
            eq(assetFolders.workspaceId, workspaceId),
            eq(assetFolders.brandId, brandId),
          ),
        )
      return true
    })
  } catch (err) {
    if (isUniqueViolation(err)) throw new FolderRefusal(409, DUPLICATE_FOLDER_MSG)
    throw err
  }
}

/**
 * Deletes every `asset_folders` row matching `condition` bottom-up (leaves first) so self-referential
 * `ON DELETE SET NULL` on `parent_id` never triggers sibling unique-name collisions during project or
 * workspace deletion.
 */
export async function deleteAssetFoldersWhere(tx: DbOrTx, condition: SQL | undefined): Promise<void> {
  if (!condition) return
  for (let pass = 0; pass < MAX_ASSET_FOLDER_DEPTH + 4; pass++) {
    const deleted = await tx
      .delete(assetFolders)
      .where(
        and(
          condition,
          sql`not exists (select 1 from ${assetFolders} as child where child.parent_id = ${assetFolders.id})`,
        ),
      )
      .returning({ id: assetFolders.id })
    if (deleted.length === 0) return
  }
  await tx.delete(assetFolders).where(condition)
}

async function lockBrandFolders(tx: DbOrTx, brandId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`asset-folders:${brandId}`}))`)
}

async function loadBrandFolders(db: DbOrTx, workspaceId: string, brandId: string): Promise<FolderRow[]> {
  return db
    .select({
      id: assetFolders.id,
      brandId: assetFolders.brandId,
      projectId: assetFolders.projectId,
      parentId: assetFolders.parentId,
      name: assetFolders.name,
      createdAt: assetFolders.createdAt,
      updatedAt: assetFolders.updatedAt,
    })
    .from(assetFolders)
    .where(and(eq(assetFolders.workspaceId, workspaceId), eq(assetFolders.brandId, brandId)))
    .orderBy(asc(sql`lower(${assetFolders.name})`), asc(assetFolders.id))
}

async function assertProjectInBrand(
  db: DbOrTx,
  workspaceId: string,
  brandId: string,
  projectId: string,
): Promise<void> {
  const [row] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId), eq(projects.brandId, brandId)))
  if (!row) throw new FolderRefusal(404, 'No such project in this brand')
}

/** Moves descendant folders and their assets to `targetProjectId`, handling target-scope `sha256` collisions safely. */
async function moveSubtreeScope(
  tx: DbOrTx,
  workspaceId: string,
  brandId: string,
  subtreeIds: readonly string[],
  targetProjectId: string | null,
): Promise<void> {
  const childIds = subtreeIds.slice(1)
  if (childIds.length > 0) {
    await tx
      .update(assetFolders)
      .set({ projectId: targetProjectId, updatedAt: sql`now()` })
      .where(
        and(
          inArray(assetFolders.id, childIds),
          eq(assetFolders.workspaceId, workspaceId),
          eq(assetFolders.brandId, brandId),
        ),
      )
  }

  const subtreeAssets = await tx
    .select({ id: assets.id, sha256: assets.sha256, folderId: assets.folderId, deletedAt: assets.deletedAt })
    .from(assets)
    .where(
      and(eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId), inArray(assets.folderId, [...subtreeIds])),
    )

  if (subtreeAssets.length === 0) return

  const targetScopeWhere = targetProjectId
    ? eq(assets.projectId, targetProjectId)
    : and(isNull(assets.projectId), isNull(assets.designId), isNull(assets.boardId))
  const existingInTarget = await tx
    .select({ id: assets.id, sha256: assets.sha256, folderId: assets.folderId, deletedAt: assets.deletedAt })
    .from(assets)
    .where(and(eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId), targetScopeWhere))
  const existingBySha = new Map(existingInTarget.map((row) => [row.sha256, row]))

  for (const item of subtreeAssets) {
    const dup = existingBySha.get(item.sha256)
    if (dup && dup.id !== item.id) {
      // Detach the old-scope copy from the moved folder. Never steal a live duplicate out of another folder;
      // restore a soft-deleted duplicate into the moved folder only when the moved copy itself is live.
      await tx
        .update(assets)
        .set({ folderId: null })
        .where(and(eq(assets.id, item.id), eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId)))
      if (item.deletedAt === null) {
        if (dup.deletedAt !== null) {
          await tx
            .update(assets)
            .set({ deletedAt: null, folderId: item.folderId })
            .where(and(eq(assets.id, dup.id), eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId)))
        } else if (dup.folderId === null) {
          await tx
            .update(assets)
            .set({ folderId: item.folderId })
            .where(and(eq(assets.id, dup.id), eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId)))
        }
      }
    } else {
      await tx
        .update(assets)
        .set({ projectId: targetProjectId, designId: null, boardId: null })
        .where(and(eq(assets.id, item.id), eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId)))
    }
  }
}
