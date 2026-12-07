// Rolls assets scoped to a loose Draft Design or Draft Board into a Project when the draft moves into it.
import { and, eq } from 'drizzle-orm'

import { assets, type Db } from '@dazbee/db'

/**
 * Moves any assets scoped to a loose Draft Design or Draft Board into `projectId` when that draft
 * is moved into a Project, skipping any bytes already present in the target project.
 */
export async function rollDraftAssetsToProject(
  db: Db,
  workspaceId: string,
  brandId: string,
  draft: { designId?: string; boardId?: string },
  projectId: string,
): Promise<void> {
  const draftWhere = draft.designId
    ? eq(assets.designId, draft.designId)
    : draft.boardId
      ? eq(assets.boardId, draft.boardId)
      : null
  if (!draftWhere) return
  const draftRows = await db
    .select({ id: assets.id, sha256: assets.sha256 })
    .from(assets)
    .where(and(eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId), draftWhere))
  for (const row of draftRows) {
    const [duplicate] = await db
      .select({ id: assets.id, deletedAt: assets.deletedAt })
      .from(assets)
      .where(
        and(
          eq(assets.workspaceId, workspaceId),
          eq(assets.brandId, brandId),
          eq(assets.projectId, projectId),
          eq(assets.sha256, row.sha256),
        ),
      )
      .limit(1)
    if (duplicate) {
      if (duplicate.deletedAt) {
        await db.update(assets).set({ deletedAt: null }).where(eq(assets.id, duplicate.id))
      }
      continue
    }
    await db
      .update(assets)
      .set({ projectId, designId: null, boardId: null })
      .where(and(eq(assets.id, row.id), eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId)))
  }
}
