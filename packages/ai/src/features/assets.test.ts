import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { assets, brands, newId, workspaces } from '@dazbee/db'
import { AI_TAG, type AiAssetTag, PAST_AD_TAG, PRODUCT_TAG } from '@dazbee/schema'
import { pngHeader } from '@dazbee/svg/test-pictures'

import { db, pngOf } from '../test-ai.ts'
import { pictureAssets, PictureRefused } from './assets.ts'

/** A logo as a shop serves it: an SVG file sized by its viewBox alone. */
const LOGO_SVG = new TextEncoder().encode(
  '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 80.5"><rect width="240" height="80"/></svg>',
)

/** A new workspace's brand, and a recorder of its pictures. */
async function brandPictures() {
  const workspace = `ws-${newId()}`
  const brand = `brand-${newId()}`
  await db.insert(workspaces).values({ id: workspace, name: 'Harbour' })
  await db.insert(brands).values({ id: brand, workspaceId: workspace, name: 'Harbour Coffee' })
  const recorder = pictureAssets({ workspace, brand, name: 'Harbour Coffee' })
  const record = (key: string, bytes: Uint8Array, tag: AiAssetTag) =>
    db.transaction((tx) => recorder.record(tx, { key, bytes }, tag))
  /** The brand's assets, as the library would list them. */
  const listed = () =>
    db
      .select({
        id: assets.id,
        contentType: assets.contentType,
        width: assets.width,
        height: assets.height,
        tags: assets.tags,
      })
      .from(assets)
      .where(eq(assets.brandId, brand))
  return { record, listed }
}

describe('pictureAssets', () => {
  it('records an outside PNG and an outside SVG with their type and size', async () => {
    const { record, listed } = await brandPictures()
    const ad = await record('ads/one.png', await pngOf(1080, 1350, [200, 120, 40, 255]), PAST_AD_TAG)
    const logo = await record('shop/logo.svg', LOGO_SVG, PRODUCT_TAG)
    expect(await listed()).toEqual(
      expect.arrayContaining([
        { id: ad, contentType: 'image/png', width: 1080, height: 1350, tags: [PAST_AD_TAG] },
        { id: logo, contentType: 'image/svg+xml', width: 240, height: 81, tags: [PRODUCT_TAG] },
      ]),
    )
    expect(await listed()).toHaveLength(2)
  })

  it('refuses an outside picture past 25 megapixels and records nothing, as it does one a link would bring', async () => {
    const { record, listed } = await brandPictures()
    const huge = pngHeader(6000, 4200)
    await expect(record('ads/huge.png', huge, PAST_AD_TAG)).rejects.toThrow(
      new PictureRefused('A picture from a link is at most 25 megapixels; ask for a smaller one'),
    )
    const refusals = [
      ['a strip wider than a picture may be', pngHeader(20_000, 1_000)],
      ['a header over a body that does not decode', pngHeader(40, 40)],
      ['a web page', new TextEncoder().encode('<html></html>')],
      [
        'an SVG file the SVG reader refuses',
        new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0"/>'),
      ],
    ] as const
    for (const [what, bytes] of refusals)
      await expect(record(`shop/${what}`, bytes, PRODUCT_TAG), what).rejects.toThrow(PictureRefused)
    expect(await listed()).toEqual([])
  })

  it('adds its tag to the brand’s asset of the same bytes', async () => {
    const { record, listed } = await brandPictures()
    const photo = await pngOf(24, 24, [10, 20, 30, 255])
    const product = await record('shop/one.png', photo, PRODUCT_TAG)
    expect(await record('ads/one.png', photo, PAST_AD_TAG)).toBe(product)
    expect(await record('ads/again.png', photo, PAST_AD_TAG)).toBe(product)
    expect(await listed()).toEqual([
      { id: product, contentType: 'image/png', width: 24, height: 24, tags: [PRODUCT_TAG, PAST_AD_TAG] },
    ])
  })

  it('leaves the pictures the AI makes to their header alone, whatever their size', async () => {
    const { record, listed } = await brandPictures()
    const made = await record('made/big.png', pngHeader(6000, 4200), AI_TAG)
    expect(await listed()).toEqual([{ id: made, contentType: 'image/png', width: 6000, height: 4200, tags: [AI_TAG] }])
    await expect(record('made/logo.svg', LOGO_SVG, AI_TAG)).rejects.toThrow('is not a PNG, JPEG or WebP image')
  })
})
