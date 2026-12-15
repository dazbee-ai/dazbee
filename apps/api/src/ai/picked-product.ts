// Resolves a feed product row picked for a Board round (Spec B, F6/F7): verifies workspace and
// brand ownership, extracts text facts from the row's columns, and resolves its photo asset into
// a storage key so it can be sent only to `shows_product: true` drafts.
import { and, eq } from 'drizzle-orm'

import { type Db, feedRows, feeds } from '@dazbee/db'
import type { PickedFeedProduct, RoundProduct } from '@dazbee/schema'

import { pictureKeys } from './flow.ts'
import { StartRefused } from './start-job.ts'

/**
 * Resolves `{ feedId, rowId }` inside `(workspace, brandId)`. Throws `StartRefused(404)` when the
 * feed or row does not exist in that brand.
 */
export async function resolvePickedProduct(
  db: Db,
  workspace: string,
  brandId: string,
  picked: PickedFeedProduct,
): Promise<RoundProduct> {
  const [found] = await db
    .select({ variables: feeds.variables, values: feedRows.values })
    .from(feedRows)
    .innerJoin(feeds, eq(feeds.id, feedRows.feedId))
    .where(
      and(
        eq(feeds.id, picked.feedId),
        eq(feeds.workspaceId, workspace),
        eq(feeds.brandId, brandId),
        eq(feedRows.id, picked.rowId),
      ),
    )
    .limit(1)
  if (!found) throw new StartRefused('No such product in this brand’s feeds', 404)

  const facts: string[] = []
  let primaryName = ''
  const imageCols = found.variables.filter((v) => v.type === 'image')
  imageCols.sort((a, b) => imageColumnRank(a) - imageColumnRank(b))

  let photoAssetId: string | null = null
  for (const col of imageCols) {
    const raw = found.values[col.id]
    if (typeof raw === 'string' && raw.trim()) {
      photoAssetId = raw.trim()
      break
    }
  }
  for (const col of found.variables) {
    if (col.type === 'image') continue
    const raw = found.values[col.id]
    if (raw === null || raw === undefined) continue
    const str = String(raw).trim()
    if (!str) continue
    if (!primaryName && (col.id === 'product' || col.type === 'text')) primaryName = str
    facts.push(`${col.name}: ${str}`.slice(0, 1000))
    if (facts.length >= 20) break
  }
  const [photoKey] = photoAssetId ? await pictureKeys(db, workspace, brandId, [photoAssetId], false) : []
  return {
    name: (primaryName || 'Picked product').slice(0, 300),
    facts,
    ...(photoKey ? { photoKey } : {}),
  }
}

function imageColumnRank(col: { id: string; name: string }): number {
  if (col.id === 'photo') return 0
  if (/photo|image/i.test(col.name)) return 1
  return 2
}
