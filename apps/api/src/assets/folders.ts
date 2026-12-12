// User-created nested asset folders and auto-folder summaries (Projects, AI, Drafts) per brand.
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'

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

export class FolderRefusal extends Error {
  readonly status: 400 | 404 | 409
  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

interface FolderRow {
  id: string
  brandId: string
  projectId: string | null
  parentId: string | null
  name: string
  createdAt: Date
  updatedAt: Date
}

interface ListedAssetLight {
  id: string
  projectId: string | null
  designId: string | null
  boardId: string | null
  folderId: string | null
  tags: string[]
}

const PREVIEW_LIMIT = 4

function depthOf(byId: ReadonlyMap<string, FolderRow>, folderId: string | null): number {
  let depth = 0
  let cur = folderId
  const seen = new Set<string>()
  while (cur) {
    if (seen.has(cur)) break
    seen.add(cur)
    const row = byId.get(cur)
    if (!row) break
    depth++
    cur = row.parentId
  }
  return depth
}

function descendantsOf(folders: readonly FolderRow[], rootId: string): string[] {
  const childrenByParent = new Map<string, string[]>()
  for (const f of folders) {
    if (!f.parentId) continue
    const list = childrenByParent.get(f.parentId) ?? []
    list.push(f.id)
    childrenByParent.set(f.parentId, list)
  }
  const result: string[] = []
  const stack = [...(childrenByParent.get(rootId) ?? [])]
  while (stack.length > 0) {
    const id = stack.pop()
    if (!id) continue
    result.push(id)
    for (const child of childrenByParent.get(id) ?? []) stack.push(child)
  }
  return result
}

function subtreeHeight(folders: readonly FolderRow[], rootId: string): number {
  const childrenByParent = new Map<string, string[]>()
  for (const f of folders) {
    if (!f.parentId) continue
    const list = childrenByParent.get(f.parentId) ?? []
    list.push(f.id)
    childrenByParent.set(f.parentId, list)
  }
  const walk = (id: string, seen = new Set<string>()): number => {
    if (seen.has(id)) return 0
    seen.add(id)
    const children = childrenByParent.get(id) ?? []
    if (children.length === 0) return 1
    return 1 + Math.max(...children.map((c) => walk(c, seen)))
  }
  return walk(rootId)
}

async function loadBrandFolders(db: Db, workspaceId: string, brandId: string): Promise<FolderRow[]> {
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

async function assertProjectInBrand(db: Db, workspaceId: string, brandId: string, projectId: string): Promise<void> {
  const [row] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId), eq(projects.brandId, brandId)))
  if (!row) throw new FolderRefusal(404, 'No such project in this brand')
}

function hasSiblingConflict(
  folders: readonly FolderRow[],
  target: { projectId: string | null; parentId: string | null; name: string },
  excludeId?: string,
): boolean {
  const lower = target.name.trim().toLowerCase()
  return folders.some(
    (f) =>
      f.id !== excludeId &&
      f.projectId === target.projectId &&
      f.parentId === target.parentId &&
      f.name.toLowerCase() === lower,
  )
}

function buildFolderSummaries(folders: readonly FolderRow[], brandAssets: readonly ListedAssetLight[]): AssetFolderSummary[] {
  const directAssets = new Map<string, string[]>()
  const childrenByParent = new Map<string, string[]>()

  for (const f of folders) {
    if (!f.parentId) continue
    const list = childrenByParent.get(f.parentId) ?? []
    list.push(f.id)
    childrenByParent.set(f.parentId, list)
  }

  for (const a of brandAssets) {
    if (!a.folderId) continue
    const list = directAssets.get(a.folderId) ?? []
    list.push(a.id)
    directAssets.set(a.folderId, list)
  }

  // Fallback previews from descendant folders so folders containing only subfolders still look alive.
  const previewCache = new Map<string, string[]>()
  const previewsFor = (id: string, seen = new Set<string>()): string[] => {
    const cached = previewCache.get(id)
    if (cached) return cached
    if (seen.has(id)) return []
    seen.add(id)
    const picks = [...(directAssets.get(id) ?? []).slice(0, PREVIEW_LIMIT)]
    if (picks.length < PREVIEW_LIMIT) {
      for (const childId of childrenByParent.get(id) ?? []) {
        for (const assetId of previewsFor(childId, seen)) {
          if (picks.length >= PREVIEW_LIMIT) break
          picks.push(assetId)
        }
        if (picks.length >= PREVIEW_LIMIT) break
      }
    }
    previewCache.set(id, picks)
    return picks
  }

  return folders.map((f) => ({
    id: f.id,
    brandId: f.brandId,
    projectId: f.projectId,
    parentId: f.parentId,
    name: f.name,
    assetCount: (directAssets.get(f.id) ?? []).length,
    subfolderCount: (childrenByParent.get(f.id) ?? []).length,
    previewAssetIds: previewsFor(f.id),
    createdAt: f.createdAt.toISOString(),
    updatedAt: f.updatedAt.toISOString(),
  }))
}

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
  const existing = await loadBrandFolders(db, workspaceId, brandId)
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
    await assertProjectInBrand(db, workspaceId, brandId, projectId)
  }

  if (hasSiblingConflict(existing, { projectId, parentId, name: input.name })) {
    throw new FolderRefusal(409, 'A folder with that name already exists here')
  }

  const [created] = await db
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
}

export async function updateAssetFolder(
  db: Db,
  workspaceId: string,
  brandId: string,
  folderId: string,
  input: UpdateAssetFolder,
): Promise<AssetFolderSummary | null> {
  const existing = await loadBrandFolders(db, workspaceId, brandId)
  const byId = new Map(existing.map((f) => [f.id, f]))
  const current = byId.get(folderId)
  if (!current) return null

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
    await assertProjectInBrand(db, workspaceId, brandId, targetProjectId)
  }

  if (hasSiblingConflict(existing, { projectId: targetProjectId, parentId: targetParentId, name: nextName }, folderId)) {
    throw new FolderRefusal(409, 'A folder with that name already exists here')
  }

  const scopeChanged = targetProjectId !== current.projectId
  const subtreeIds = scopeChanged ? [folderId, ...descendantsOf(existing, folderId)] : [folderId]

  await db.transaction(async (tx) => {
    await tx
      .update(assetFolders)
      .set({
        name: nextName,
        parentId: targetParentId,
        projectId: targetProjectId,
        updatedAt: sql`now()`,
      })
      .where(and(eq(assetFolders.id, folderId), eq(assetFolders.workspaceId, workspaceId), eq(assetFolders.brandId, brandId)))

    if (scopeChanged) {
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

      // Move assets inside the moved subtree to the target project/brand scope, handling sha256 collisions safely.
      const subtreeAssets = await tx
        .select({ id: assets.id, sha256: assets.sha256, folderId: assets.folderId })
        .from(assets)
        .where(
          and(
            eq(assets.workspaceId, workspaceId),
            eq(assets.brandId, brandId),
            inArray(assets.folderId, subtreeIds),
          ),
        )

      if (subtreeAssets.length > 0) {
        const targetScopeWhere = targetProjectId
          ? eq(assets.projectId, targetProjectId)
          : and(isNull(assets.projectId), isNull(assets.designId), isNull(assets.boardId))
        const existingInTarget = await tx
          .select({ id: assets.id, sha256: assets.sha256 })
          .from(assets)
          .where(and(eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId), targetScopeWhere))
        const existingBySha = new Map(existingInTarget.map((row) => [row.sha256, row.id]))

        for (const item of subtreeAssets) {
          const dupId = existingBySha.get(item.sha256)
          if (dupId && dupId !== item.id) {
            // Keep the existing asset in target scope and detach the old copy from the moved folder.
            await tx.update(assets).set({ folderId: null }).where(eq(assets.id, item.id))
            await tx.update(assets).set({ folderId: item.folderId }).where(eq(assets.id, dupId))
          } else {
            await tx
              .update(assets)
              .set({ projectId: targetProjectId, designId: null, boardId: null })
              .where(eq(assets.id, item.id))
          }
        }
      }
    }
  })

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
  return db.transaction(async (tx) => {
    const existing = await tx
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
    const target = existing.find((f) => f.id === folderId)
    if (!target) return false

    const takenNames = new Set(
      existing
        .filter((f) => f.id !== folderId && f.projectId === target.projectId && f.parentId === target.parentId)
        .map((f) => f.name.toLowerCase()),
    )

    // Move direct child folders up to target.parentId, disambiguating names only if a sibling collides.
    const children = existing.filter((f) => f.parentId === folderId)
    for (const child of children) {
      let nextName = child.name
      if (takenNames.has(nextName.toLowerCase())) {
        let suffix = 2
        while (takenNames.has(`${child.name} (${suffix})`.toLowerCase())) suffix++
        nextName = `${child.name} (${suffix})`.slice(0, 80)
      }
      takenNames.add(nextName.toLowerCase())
      await tx
        .update(assetFolders)
        .set({ parentId: target.parentId, name: nextName, updatedAt: sql`now()` })
        .where(eq(assetFolders.id, child.id))
    }

    // Move direct assets up to target.parentId (or null for root).
    await tx
      .update(assets)
      .set({ folderId: target.parentId })
      .where(
        and(eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId), eq(assets.folderId, folderId)),
      )

    await tx
      .delete(assetFolders)
      .where(and(eq(assetFolders.id, folderId), eq(assetFolders.workspaceId, workspaceId), eq(assetFolders.brandId, brandId)))
    return true
  })
}
