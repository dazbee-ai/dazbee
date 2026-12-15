// The pictures a flow job makes, and the ones the AI brings in from outside, become assets of its brand: the worker
// records each on the original's own key, with its SHA-256 and image header, named from the brief. A picture from
// outside passes the checks a picture from a link gets (its type, size and decode, or for an SVG file the SVG
// reader's limits), and may be an SVG file. Thumbnails are made when the images first ask.
import { createHash } from 'node:crypto'

import { and, eq, sql } from 'drizzle-orm'

import { aiBriefs, assets, type Db, newId, type Tx } from '@dazbee/db'
import { loadCanvasKit } from '@dazbee/renderer/node'
import {
  type AiAssetTag,
  briefTitle,
  imageFits,
  type ImageHeader,
  LOGO_TAG,
  MAX_ASSET_TAGS,
  PAST_AD_TAG,
  PRODUCT_TAG,
  readImageHeader,
} from '@dazbee/schema'
import { SVG_TYPE, SvgError, svgToLayers } from '@dazbee/svg'

import type { PictureAssets } from '../call.ts'
import { outsidePictureType } from '../outside/outside-picture.ts'

/** A picture from outside that fails the checks a picture from a link gets, with a sentence that says why. */
export class PictureRefused extends Error {}

/** The tags of the pictures the AI brings in from outside. */
const OUTSIDE_TAGS: ReadonlySet<AiAssetTag> = new Set([PAST_AD_TAG, PRODUCT_TAG, LOGO_TAG])
/** The longest side an SVG file's asset may say it has, as the assets table stores a side: a whole 32-bit number. */
const MAX_STORED_SIDE = 2 ** 31 - 1

/**
 * Records pictures as assets of `brand` in `workspace`, named `name`; a brand of another workspace is refused by the
 * assets table's own key. The same bytes give back the brand's asset of
 * them, brought back to its images if it was deleted. A picture tagged as one from outside is refused with
 * `PictureRefused` when it fails the checks a picture from a link gets, and its tag joins the tags of the brand's
 * asset of the same bytes, as a picture added from a link's do.
 */
export function pictureAssets({ workspace, brand, name }: { workspace: string; brand: string; name: string }) {
  const record: PictureAssets['record'] = async (tx, { key, bytes }, tag) => {
    const outside = OUTSIDE_TAGS.has(tag)
    const header = outside ? await outsideHeader(bytes) : readImageHeader(bytes)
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
      .set({ deletedAt: null, ...(outside ? { tags: withTag(tag) } : {}) })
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
 * The header of a picture from outside, checked as a picture from a link is: a PNG, JPEG or WebP at most
 * `MAX_OUTSIDE_PIXELS`, at most `MAX_IMAGE_SIDE` a side, that CanvasKit decodes; or an SVG file the SVG reader reads,
 * its type and its own size in whole pixels. It throws `PictureRefused` with a sentence for anything else.
 */
async function outsideHeader(bytes: Uint8Array): Promise<ImageHeader> {
  const refused = (message: string) => new PictureRefused(message)
  const contentType = outsidePictureType({ bytes, contentType: null }, refused)
  const ck = await loadCanvasKit()
  if (contentType === SVG_TYPE) {
    let read: ReturnType<typeof svgToLayers>
    try {
      read = svgToLayers(ck, new TextDecoder().decode(bytes))
    } catch (error) {
      if (error instanceof SvgError) throw refused(`This SVG file can’t be read: ${error.detail ?? error.problem}`)
      throw error
    }
    const width = Math.max(1, Math.ceil(read.width))
    const height = Math.max(1, Math.ceil(read.height))
    if (!(width <= MAX_STORED_SIDE && height <= MAX_STORED_SIDE)) throw refused('This SVG file says it is too big')
    return { contentType, width, height }
  }
  const header = readImageHeader(bytes)
  if (!header || !imageFits(header))
    throw refused('This image is too big: at most 16,384 pixels a side and 100 megapixels')
  const image = ck.MakeImageFromEncoded(bytes)
  if (!image) throw refused('The picture could not be decoded')
  image.delete()
  return header
}

/** The asset's tags with `tag` among them, unless it has it or has `MAX_ASSET_TAGS` already. */
function withTag(tag: string) {
  return sql<string[]>`case when ${tag} = any(${assets.tags}) or cardinality(${assets.tags}) >= ${MAX_ASSET_TAGS}
    then ${assets.tags} else array_append(${assets.tags}, ${tag}::text) end`
}
