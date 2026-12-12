// Read-only DB lookups and owner resolution shared by asset recording, updates, and deletion.
import { and, eq, isNull, type SQL, sql } from 'drizzle-orm'

import { assetFolders, assets, boards, brandKits, type Db, designJournal, designs, designSaves, projects, templates } from '@dazbee/db'
import { type AssetUse, designAssetIds, parseDesign } from '@dazbee/schema'

import { storedDesign } from '../workspace/designs.ts'

/** Target ownership of an asset: Brand (all null), Project (`projectId`), loose Draft (`designId` / `boardId`), plus optional `folderId`. */
export interface AssetOwner {
  projectId?: string | null | undefined
  designId?: string | null | undefined
  boardId?: string | null | undefined
  folderId?: string | null | undefined
}

/** Normalized mutually-exclusive scope columns plus optional folder stored on `assets`. */
export interface NormalizedOwner {
  projectId: string | null
  designId: string | null
  boardId: string | null
  folderId: string | null
}

/** Normalizes optional owner fields so at most one scope column is populated (Project > Design > Board > Brand). */
export function normalizeOwner(owner?: AssetOwner): NormalizedOwner {
  if (owner?.projectId)
    return { projectId: owner.projectId, designId: null, boardId: null, folderId: owner.folderId ?? null }
  if (owner?.designId) return { projectId: null, designId: owner.designId, boardId: null, folderId: null }
  if (owner?.boardId) return { projectId: null, designId: null, boardId: owner.boardId, folderId: null }
  return { projectId: null, designId: null, boardId: null, folderId: owner?.folderId ?? null }
}

export function ownerCondition(owner: NormalizedOwner): SQL | undefined {
  if (owner.projectId) return eq(assets.projectId, owner.projectId)
  if (owner.designId) return eq(assets.designId, owner.designId)
  if (owner.boardId) return eq(assets.boardId, owner.boardId)
  return and(isNull(assets.projectId), isNull(assets.designId), isNull(assets.boardId))
}

export function ownerKey(owner: NormalizedOwner): string {
  if (owner.projectId) return `p:${owner.projectId}`
  if (owner.designId) return `d:${owner.designId}`
  if (owner.boardId) return `b:${owner.boardId}`
  return 'brand'
}

/**
 * Verifies that every non-null scope/folder target exists in `(workspaceId, brandId)` and that
 * `folderId` matches the scope, returning the resolved normalized owner (inheriting `projectId`
 * from `folderId` when `projectId` is omitted).
 */
export async function resolveAssetOwner(
  db: Db,
  workspaceId: string,
  brandId: string,
  owner: AssetOwner | undefined,
  onInvalid: (message: string) => Error,
): Promise<NormalizedOwner> {
  if (!owner) return normalizeOwner()
  let resolvedProjectId = owner.projectId ?? null
  let resolvedFolderId = owner.folderId ?? null

  if (owner.folderId) {
    if (owner.designId || owner.boardId) throw onInvalid('Draft assets cannot belong to a folder')
    const [folder] = await db
      .select({ id: assetFolders.id, projectId: assetFolders.projectId })
      .from(assetFolders)
      .where(
        and(
          eq(assetFolders.id, owner.folderId),
          eq(assetFolders.workspaceId, workspaceId),
          eq(assetFolders.brandId, brandId),
        ),
      )
    if (!folder) throw onInvalid('No such folder in this brand')
    if (owner.projectId && owner.projectId !== folder.projectId) {
      throw onInvalid('Folder does not belong to that project')
    }
    resolvedProjectId = folder.projectId
    resolvedFolderId = folder.id
  }

  if (resolvedProjectId) {
    const [row] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(eq(projects.id, resolvedProjectId), eq(projects.workspaceId, workspaceId), eq(projects.brandId, brandId)),
      )
    if (!row) throw onInvalid('No such project in this brand')
  }
  if (owner.designId) {
    const [row] = await db
      .select({ id: designs.id })
      .from(designs)
      .where(and(eq(designs.id, owner.designId), eq(designs.workspaceId, workspaceId), eq(designs.brandId, brandId)))
    if (!row) throw onInvalid('No such design in this brand')
  }
  if (owner.boardId) {
    const [row] = await db
      .select({ id: boards.id })
      .from(boards)
      .where(and(eq(boards.id, owner.boardId), eq(boards.workspaceId, workspaceId), eq(boards.brandId, brandId)))
    if (!row) throw onInvalid('No such board in this brand')
  }

  return normalizeOwner({
    projectId: resolvedProjectId,
    designId: owner.designId,
    boardId: owner.boardId,
    folderId: resolvedFolderId,
  })
}

/** Whether the brand has the asset in its library: recorded and not deleted. */
export async function isListedAsset(db: Db, workspaceId: string, brandId: string, id: string): Promise<boolean> {
  const [row] = await db
    .select({ id: assets.id })
    .from(assets)
    .where(
      and(
        eq(assets.id, id),
        eq(assets.workspaceId, workspaceId),
        eq(assets.brandId, brandId),
        isNull(assets.deletedAt),
      ),
    )
  return Boolean(row)
}

/** What of the brand shows the asset: its designs, templates, and logo. */
export async function assetUses(db: Db, workspaceId: string, brandId: string, id: string): Promise<AssetUse[]> {
  const uses: AssetUse[] = []
  const bytes = Buffer.from(id, 'utf8')
  const brandDesigns = await db
    .select({ id: designs.id, name: designs.name })
    .from(designs)
    .innerJoin(designSaves, eq(designSaves.designId, designs.id))
    .where(
      and(
        eq(designs.workspaceId, workspaceId),
        eq(designs.brandId, brandId),
        sql`(position(${bytes} in ${designSaves.state}) > 0 or exists (select 1 from ${designJournal} where ${designJournal.designId} = ${designs.id} and ${designJournal.kind} = 'accepted' and position(${bytes} in ${designJournal.body}) > 0))`,
      ),
    )
    .orderBy(designs.name, designs.id)
  for (const design of brandDesigns) {
    const content = await storedDesign(db, design.id)
    if (content && designAssetIds(content).includes(id)) uses.push({ kind: 'design', id: design.id, name: design.name })
  }
  const saved = await db
    .select({ id: templates.id, name: templates.name, content: templates.content })
    .from(templates)
    .where(and(eq(templates.workspaceId, workspaceId), eq(templates.fromBrandId, brandId)))
    .orderBy(templates.name, templates.id)
  for (const template of saved) {
    const parsed = parseDesign(template.content)
    if (parsed.success && designAssetIds(parsed.design).includes(id))
      uses.push({ kind: 'template', id: template.id, name: template.name })
  }
  const [kit] = await db
    .select({ logo: brandKits.logoAssetId })
    .from(brandKits)
    .where(and(eq(brandKits.workspaceId, workspaceId), eq(brandKits.brandId, brandId)))
  if (kit?.logo === id) uses.push({ kind: 'logo', id: brandId, name: '' })
  return uses
}

/** Looks up previously probed media dimensions, duration, or poster for `sha256` across scopes in `workspaceId`. */
export async function storedMediaMeta(db: Db, workspaceId: string, sha256: string) {
  const rows = await db
    .select({
      width: assets.width,
      height: assets.height,
      durationMs: assets.durationMs,
      posterAssetId: assets.posterAssetId,
    })
    .from(assets)
    .where(and(eq(assets.workspaceId, workspaceId), eq(assets.sha256, sha256)))
  return {
    width: rows.find((r) => r.width > 0)?.width ?? 0,
    height: rows.find((r) => r.height > 0)?.height ?? 0,
    durationMs: rows.find((r) => r.durationMs !== null)?.durationMs ?? null,
    posterAssetId: rows.find((r) => r.posterAssetId !== null)?.posterAssetId ?? null,
  }
}
