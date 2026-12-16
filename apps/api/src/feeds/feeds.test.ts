// The feeds routes over a brand's Products feed, as the brand scan writes it: a save keeps each row's shop key and
// marks the rows whose values changed as edited, a later scan leaves those rows alone and adds back none the person
// removed, and deleting the feed keeps any scan from making it again.
import { and, asc, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { type ShopItem, writeProductsFeed } from '@dazbee/ai'
import { brandKits, brands, feedRows, feeds, newId } from '@dazbee/db'
import { FeedDetail, MAX_FEED_ROWS } from '@dazbee/schema'

import { call, db, workspace } from '../test-api.ts'

/** What the shop sells, as a scan reads it: two sizes of one product, without photos. */
const ITEMS: [ShopItem, ShopItem] = [
  { key: '101', product: 'Cold Brew', option: '5 Packs', price: '₹749', photo: null, link: null, description: '' },
  { key: '102', product: 'Cold Brew', option: '10 Packs', price: '₹1,279', photo: null, link: null, description: '' },
]

describe('updateFeed', () => {
  it('keeps each row’s shop key across a save, marking edited only the rows whose values changed', async () => {
    const brand = await newBrand()
    await scan(brand, ITEMS)
    const feed = await feedOf(brand)
    const [five, ten] = feed.rows
    const added = `r_${newId()}`
    const saved = await call('a', 'PATCH', `/brands/${brand}/feeds/${feed.id}`, {
      name: 'Our products',
      rows: [
        { id: ten?.id, values: { ...ten?.values, product: 'Cold Brew Big Box' } },
        { id: five?.id, values: five?.values },
        { id: added, values: { product: 'Mug' } },
      ],
    })
    expect(saved.status).toBe(200)
    const rows = await storedRows(feed.id)
    expect(rows.map((row) => [row.id, row.sourceKey, row.editedAt !== null])).toEqual([
      [ten?.id, '102', true],
      [five?.id, '101', false],
      [added, null, false],
    ])
  })

  it('leaves a row the person edited to them, and adds back no row they removed, when the shop is scanned again', async () => {
    const brand = await newBrand()
    await scan(brand, ITEMS)
    const feed = await feedOf(brand)
    const [five] = feed.rows
    await call('a', 'PATCH', `/brands/${brand}/feeds/${feed.id}`, {
      rows: [{ id: five?.id, values: { ...five?.values, price: 'Now ₹699' } }],
    })
    const newPrices = ITEMS.map((item) => ({ ...item, price: '₹999' }))
    await scan(brand, [...newPrices, { ...ITEMS[0], key: '103', option: '15 Packs', price: '₹999' }])
    const rows = await storedRows(feed.id)
    expect(rows.map((row) => [row.sourceKey, row.values.option, row.values.price])).toEqual([
      ['101', '5 Packs', 'Now ₹699'],
      ['103', '15 Packs', '₹999'],
    ])
  })
})

describe('updateFeed from a copy older than a scan', () => {
  it('keeps the rows a scan added after the copy was read, and takes them as removed by no one', async () => {
    const brand = await newBrand()
    await scan(brand, [ITEMS[0]])
    const copy = await feedOf(brand)
    await new Promise((done) => setTimeout(done, 5))
    await scan(brand, ITEMS)
    const saved = await call('a', 'PATCH', `/brands/${brand}/feeds/${copy.id}`, {
      rows: copy.rows,
      basedOn: copy.updatedAt,
    })
    expect(FeedDetail.parse(saved.json).rows).toHaveLength(2)
    const rows = await storedRows(copy.id)
    expect(rows.map((row) => [row.sourceKey, row.editedAt])).toEqual([
      ['101', null],
      ['102', null],
    ])
    const [feed] = await db.select({ removed: feeds.removedSourceKeys }).from(feeds).where(eq(feeds.id, copy.id))
    expect(feed?.removed).toEqual([])
  })
})

describe('updateFeed from a copy older than a scan’s update', () => {
  it('keeps the price a scan wrote into a row no one edited, and the most rows a feed holds', async () => {
    const brand = await newBrand()
    await scan(brand, ITEMS)
    const copy = await feedOf(brand)
    await new Promise((done) => setTimeout(done, 5))
    const more = Array.from({ length: MAX_FEED_ROWS - 2 }, (_, n) => ({ ...ITEMS[0], key: `${200 + n}` }))
    await scan(brand, [{ ...ITEMS[0], price: '₹999' }, ITEMS[1], ...more])
    const mine = [{ id: `r_${newId()}`, values: { product: 'Mug' } }]
    await call('a', 'PATCH', `/brands/${brand}/feeds/${copy.id}`, {
      rows: [...copy.rows, ...mine],
      basedOn: copy.updatedAt,
    })
    const rows = await storedRows(copy.id)
    expect(rows).toHaveLength(MAX_FEED_ROWS)
    expect([rows[0]?.values.price, rows[0]?.editedAt, rows[2]?.values.product]).toEqual(['₹999', null, 'Mug'])
  })
})

describe('deleteFeed', () => {
  it('keeps any later scan from making the Products feed again, while another feed’s delete doesn’t', async () => {
    const brand = await newBrand()
    const other = await call('a', 'POST', `/brands/${brand}/feeds`, { name: 'Prices' })
    expect((await call('a', 'DELETE', `/brands/${brand}/feeds/${FeedDetail.parse(other.json).id}`)).status).toBe(200)
    await scan(brand, ITEMS)
    const feed = await feedOf(brand)
    expect((await call('a', 'DELETE', `/brands/${brand}/feeds/${feed.id}`)).status).toBe(200)
    const [kit] = await db
      .select({ deleted: brandKits.productsFeedDeleted, updatedAt: brandKits.updatedAt })
      .from(brandKits)
      .where(eq(brandKits.brandId, brand))
    expect(kit).toEqual({ deleted: true, updatedAt: new Date(0) })
    await scan(brand, ITEMS)
    expect(await db.select().from(feeds).where(eq(feeds.brandId, brand))).toEqual([])
  })
})

/** A new brand of workspace A. */
async function newBrand(): Promise<string> {
  const id = `brand-${newId()}`
  await db.insert(brands).values({ id, workspaceId: workspace.id, name: 'Harbour Coffee' })
  return id
}

/** Writes what a scan of the brand's shop found into its Products feed, as the brand scan does. */
async function scan(brand: string, items: ShopItem[]): Promise<void> {
  const files = {
    read: async () => new Uint8Array(),
    save: async () => 'unused',
    saveTemporary: async () => 'unused',
    removeTemporary: async () => {},
    remove: async () => {},
  }
  const on = { db, files, workspace: workspace.id, outside: {}, job: `job-${newId()}` }
  await writeProductsFeed(on, { id: brand, name: 'Harbour' }, items)
}

/** The brand's Products feed, as the feeds route gives it. */
async function feedOf(brand: string): Promise<FeedDetail> {
  const [made] = await db
    .select({ id: feeds.id })
    .from(feeds)
    .where(and(eq(feeds.brandId, brand), eq(feeds.fromScan, true)))
  return FeedDetail.parse((await call('a', 'GET', `/brands/${brand}/feeds/${made?.id}`)).json)
}

/** The feed's stored rows in order, with their shop keys and when they were edited. */
function storedRows(feed: string) {
  return db
    .select({ id: feedRows.id, values: feedRows.values, sourceKey: feedRows.sourceKey, editedAt: feedRows.editedAt })
    .from(feedRows)
    .where(eq(feedRows.feedId, feed))
    .orderBy(asc(feedRows.position))
}
