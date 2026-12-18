// Consolidated CSV parsing/inference and Products feed routes tests against Postgres.
import { and, asc, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { type ShopItem, writeProductsFeed } from '@dazbee/ai'
import { brandKits, brands, feedRows, feeds, newId } from '@dazbee/db'
import { FeedDetail, MAX_FEED_ROWS } from '@dazbee/schema'

import { call, db, workspace } from '../test-api.ts'
import { inferColumnType, normalizeHexColor, parseBooleanCell, parseCsv, slugVariableId } from './csv.ts'

const ITEMS: [ShopItem, ShopItem] = [
  { key: '101', product: 'Cold Brew', option: '5 Packs', price: '₹749', photo: null, link: null, description: '' },
  { key: '102', product: 'Cold Brew', option: '10 Packs', price: '₹1,279', photo: null, link: null, description: '' },
]

describe('csv helpers', () => {
  it('parses RFC 4180 CSV with BOM/quotes/CRLF and rejects malformed rows', () => {
    const raw =
      '\uFEFFProduct Name,Price,Note\r\n"Matcha, Iced","$5.20","Best ""summer"" drink"\r\nYuzu Tonic,$4.50,Citrus\r\n\r\n'
    expect(parseCsv(raw)).toEqual([
      ['Product Name', 'Price', 'Note'],
      ['Matcha, Iced', '$5.20', 'Best "summer" drink'],
      ['Yuzu Tonic', '$4.50', 'Citrus'],
    ])
    expect(() => parseCsv('Name,Price\n"Unclosed,3')).toThrow('unclosed')
    expect(() => parseCsv('Name,Price\nCoffee,3,50')).toThrow('Row 2')
  })

  it('infers column types, normalizes hex/booleans, and generates safe unique variable slugs', () => {
    expect(inferColumnType('Brand Color', ['#3BD188', '#F4B844', '#123'])).toBe('color')
    expect(inferColumnType('Sale Badge', ['true', 'false', 'yes', 'no'])).toBe('boolean')
    expect(inferColumnType('show_badge', ['1', '0'])).toBe('boolean')
    expect(inferColumnType('Price', ['1', '0'])).toBe('text')
    expect(inferColumnType('Landing page', ['https://example.com/drinks'])).toBe('text')
    expect(inferColumnType('product_image', ['https://example.com/media/1'])).toBe('image')
    expect(normalizeHexColor('#3bd188')).toBe('#3BD188FF')
    expect(normalizeHexColor('#abc')).toBe('#AABBCCFF')
    expect(normalizeHexColor('green')).toBeNull()
    expect([parseBooleanCell('YES'), parseBooleanCell('Hide'), parseBooleanCell('maybe')]).toEqual([true, false, null])
    const used = new Set<string>()
    expect([
      slugVariableId('Product Name', used),
      slugVariableId('Product Name', used),
      slugVariableId('__proto__', used),
    ]).toEqual(['product_name', 'product_name_2', 'col_1'])
  })
})

describe('feeds routes', () => {
  it('preserves shop keys on edit and respects edited and deleted rows across rescans', async () => {
    const brand = await newBrand()
    await scan(brand, ITEMS)
    const feed = await feedOf(brand)
    const [five, ten] = feed.rows
    const added = `r_${newId()}`
    const saved = await call('a', 'PATCH', `/brands/${brand}/feeds/${feed.id}`, {
      name: 'Our products',
      rows: [
        { id: five?.id, values: { ...five?.values, price: 'Now ₹699' } },
        { id: added, values: { product: 'Mug' } },
      ],
    })
    expect(saved.status).toBe(200)
    expect((await storedRows(feed.id)).map((r) => [r.id, r.sourceKey, r.editedAt !== null])).toEqual([
      [five?.id, '101', true],
      [added, null, false],
    ])
    expect(ten?.id).toBeTruthy()

    // Rescan keeps edited row 101, does not restore deleted 102, and appends new 103
    const newPrices = ITEMS.map((item) => ({ ...item, price: '₹999' }))
    await scan(brand, [...newPrices, { ...ITEMS[0], key: '103', option: '15 Packs', price: '₹999' }])
    expect((await storedRows(feed.id)).map((r) => [r.sourceKey, r.values.option, r.values.price])).toEqual([
      ['101', '5 Packs', 'Now ₹699'],
      [null, undefined, undefined],
      ['103', '15 Packs', '₹999'],
    ])
  })

  it('merges saves based on stale copies without dropping scan additions/updates and respects MAX_FEED_ROWS', async () => {
    const brand = await newBrand()
    await scan(brand, [ITEMS[0]])
    const copy = await feedOf(brand)
    await new Promise((done) => setTimeout(done, 5))
    const more = Array.from({ length: MAX_FEED_ROWS - 1 }, (_, n) => ({ ...ITEMS[0], key: `${200 + n}` }))
    await scan(brand, [{ ...ITEMS[0], price: '₹999' }, ...more])
    const mine = [{ id: `r_${newId()}`, values: { product: 'Mug' } }]
    const saved = await call('a', 'PATCH', `/brands/${brand}/feeds/${copy.id}`, {
      rows: [...copy.rows, ...mine],
      basedOn: copy.updatedAt,
    })
    expect(FeedDetail.parse(saved.json).rows).toHaveLength(MAX_FEED_ROWS)
    const rows = await storedRows(copy.id)
    expect([rows[0]?.values.price, rows[0]?.editedAt, rows[1]?.values.product]).toEqual(['₹999', null, 'Mug'])
    const [feed] = await db.select({ removed: feeds.removedSourceKeys }).from(feeds).where(eq(feeds.id, copy.id))
    // Only the scanned row past the most a feed holds is left out.
    expect(feed?.removed).toHaveLength(1)
  })

  it('prevents future scans from recreating a deleted Products feed while allowing other feed deletes', async () => {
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

async function newBrand(): Promise<string> {
  const id = `brand-${newId()}`
  await db.insert(brands).values({ id, workspaceId: workspace.id, name: 'Harbour Coffee' })
  return id
}

async function scan(brand: string, items: ShopItem[]): Promise<void> {
  const files = {
    read: async () => new Uint8Array(),
    save: async () => 'unused',
    saveTemporary: async () => 'unused',
    removeTemporary: async () => {},
    remove: async () => {},
  }
  await writeProductsFeed(
    { db, files, workspace: workspace.id, outside: {}, job: `job-${newId()}` },
    { id: brand, name: 'Harbour' },
    items,
  )
}

async function feedOf(brand: string): Promise<FeedDetail> {
  const [made] = await db
    .select({ id: feeds.id })
    .from(feeds)
    .where(and(eq(feeds.brandId, brand), eq(feeds.fromScan, true)))
  return FeedDetail.parse((await call('a', 'GET', `/brands/${brand}/feeds/${made?.id}`)).json)
}

function storedRows(feed: string) {
  return db
    .select({ id: feedRows.id, values: feedRows.values, sourceKey: feedRows.sourceKey, editedAt: feedRows.editedAt })
    .from(feedRows)
    .where(eq(feedRows.feedId, feed))
    .orderBy(asc(feedRows.position))
}
