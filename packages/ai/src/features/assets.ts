// The pictures a flow job makes, and the ones the AI brings in from outside, become assets of its brand: the worker
// records each on the original's own key, with its SHA-256 and image header, named from the brief. A picture from
// outside passes the checks a picture from a link gets, and may be an SVG file. Thumbnails are made when the images
// first ask.
import { createHash } from 'node:crypto'

import { and, eq } from 'drizzle-orm'

import { aiBriefs, assets, type Db, newId, type Tx } from '@dazbee/db'
import {
  type AiAssetTag,
  briefTitle,
  type ImageHeader,
  PAST_AD_TAG,
  PRODUCT_TAG,
  readImageHeader,
} from '@dazbee/schema'
import { SVG_TYPE, svgSize } from '@dazbee/svg'

import type { PictureAssets } from '../call.ts'
import { outsidePictureType } from '../outside/outside-picture.ts'

/** A picture from outside that fails the checks a picture from a link gets, with a sentence that says why. */
export class PictureRefused extends Error {}

/** The tags of the pictures the AI brings in from outside. */
const OUTSIDE_TAGS: ReadonlySet<AiAssetTag> = new Set([PAST_AD_TAG, PRODUCT_TAG])

/**
 * Records pictures as assets of `brand` in `workspace`, named `name`; a brand of another workspace is refused by the
 * assets table's own key. The same bytes give back the brand's asset of
 * them, brought back to its images if it was deleted. A picture tagged as one from outside is refused with
 * `PictureRefused` when it fails the checks a picture from a link gets.
 */
export function pictureAssets({ workspace, brand, name }: { workspace: string; brand: string; name: string }) {
  const record: PictureAssets['record'] = async (tx, { key, bytes }, tag) => {
    const header = OUTSIDE_TAGS.has(tag) ? outsideHeader(bytes) : readImageHeader(bytes)
    if (!header) throw new Error(`the picture ${key} is not a PNG, JPEG or WebP image`)
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    await tx
      .insert(assets)
      .values({
        id: newId(),
        workspaceId: workspace,
        brandId: brand,
        sha256,
        byteSize: bytes.length,
        name,
        tags: [tag],
        ...header,
      })
      .onConflictDoNothing()
    const [row] = await tx
      .update(assets)
      .set({ deletedAt: null })
      .where(and(eq(assets.workspaceId, workspace), eq(assets.brandId, brand), eq(assets.sha256, sha256)))
      .returning({ id: assets.id })
    if (!row) throw new Error(`the asset of ${key} was not recorded`)
    return row.id
  }
  return { record } satisfies PictureAssets
}

/** What a job's pictures are named: the title of the workspace's brief `briefId`, or of `words` without one. */
export async function pictureName(
  db: Db | Tx,
  workspace: string,
  briefId: string | undefined,
  words: string,
): Promise<string> {
  if (!briefId) return briefTitle(words)
  const [row] = await db
    .select({ words: aiBriefs.words })
    .from(aiBriefs)
    .where(and(eq(aiBriefs.id, briefId), eq(aiBriefs.workspaceId, workspace)))
  return briefTitle(row?.words ?? words)
}

/**
 * The header of a picture from outside: a PNG, JPEG or WebP's own, or an SVG file's type and its size in whole
 * pixels. It throws `PictureRefused` for one that fails the checks a picture from a link gets, and for an SVG file
 * whose size can't be read.
 */
function outsideHeader(bytes: Uint8Array): ImageHeader {
  const contentType = outsidePictureType({ bytes, contentType: null }, (message) => new PictureRefused(message))
  const header = contentType === SVG_TYPE ? null : readImageHeader(bytes)
  if (header) return header
  const size = svgSize(new TextDecoder().decode(bytes))
  if (!size) throw new PictureRefused('The SVG file could not be read, or draws nothing')
  return { contentType, width: Math.max(1, Math.ceil(size.width)), height: Math.max(1, Math.ceil(size.height)) }
}
