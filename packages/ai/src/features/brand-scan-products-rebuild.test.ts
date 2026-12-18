// Consolidated brand-scan Products feed and kit-rebuild / plannerLooks tests.
import { readdirSync, readFileSync } from 'node:fs'

import { and, asc, eq, or, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { assets, brandKits, feedRows, feeds, pastAds } from '@dazbee/db'
import { PRODUCT_TAG } from '@dazbee/schema'

import { shopItemsOf } from '../functions/shop.ts'
import { PUBLIC_ADDRESS, type TestSites, testSites } from '../outside/test-sites.ts'
import type { ShopAnswer, ShopifyProduct } from '../sellers/firecrawl.ts'
import type { RecordedCall } from '../sellers/recording.ts'
import type { SellerOutput } from '../sellers/seller.ts'
import { db, memoryFiles, pngOf } from '../test-ai.ts'
import { NO_LOOKS } from './kit-rebuild.ts'
import { plannerLooks } from './planner-looks.ts'
import { markProductsFeedDeleted, PRODUCT_COLUMNS } from './products-feed.ts'
import { besideKit, familiesAnswer, rebuild, recordedOutput, runOf, scan } from './test-brand-scan.ts'
import { type FlowWorkspace, flowWorkspace } from './test-features.ts'

let sites: TestSites

const RECORDED = new URL('./fixtures/brand-scan/', import.meta.url)
function wholetruthShop(): Extract<SellerOutput, { kind: 'text' }> {
  const dir = new URL('shop/', RECORDED)
  for (const preset of readdirSync(dir)) {
    for (const folder of readdirSync(new URL(`${preset}/`, dir))) {
      const call = JSON.parse(readFileSync(new URL(`${preset}/${folder}/call.json`, dir), 'utf8')) as RecordedCall
      if (call.job === 'recorded-wholetruth' && call.output.kind === 'text') return call.output
    }
  }
  throw new Error('no wholetruth shop recording')
}

const sleepyowlShop = () => recordedOutput('sleepyowl', 'shop')
const scanFeeds = (who: FlowWorkspace) =>
  db
    .select()
    .from(feeds)
    .where(and(eq(feeds.brandId, who.brand), eq(feeds.fromScan, true)))
const rowsOf = (feed: string | undefined) =>
  db
    .select({ values: feedRows.values, sourceKey: feedRows.sourceKey, editedAt: feedRows.editedAt })
    .from(feedRows)
    .where(eq(feedRows.feedId, feed ?? ''))
    .orderBy(asc(feedRows.position))

beforeAll(async () => {
  sites = await testSites()
  const png = await pngOf(8, 8, [60, 80, 160, 255])
  const links = [sleepyowlShop(), wholetruthShop()].flatMap((o) =>
    shopItemsOf(o).flatMap((item) => (item.photo ? [item.photo] : [])),
  )
  for (const link of new Set(links)) {
    const url = new URL(link)
    sites.resolveTo(url.hostname, [PUBLIC_ADDRESS])
    sites.serve(url.hostname, url.pathname + url.search, (_req, res) =>
      res.writeHead(200, { 'content-type': 'image/png' }).end(png),
    )
  }
})
afterAll(() => sites.close())

describe('brand scan Products feed', () => {
  it('builds Shopify feed, updates unedited rows while preserving user edits, and respects deleted-feed tombstone', async () => {
    const who = await flowWorkspace()
    expect(
      (await scan(who, 'sleepyowl', { 'ad-library': 'fail', posts: 'fail' }, { outside: sites.settings })).ended.state,
    ).toBe('done')
    const [feed] = await scanFeeds(who)
    expect(feed).toMatchObject({ name: 'Products', fromScan: true, variables: PRODUCT_COLUMNS })
    const first = await rowsOf(feed?.id)
    expect(first).toHaveLength(9)
    expect(first.every((r) => r.editedAt === null)).toBe(true)

    const tumbler = first.find((r) => r.values.product === 'Tumbler')
    if (!feed || !tumbler?.sourceKey) throw new Error('expected feed and tumbler')
    await db
      .update(feedRows)
      .set({ values: { ...tumbler.values, product: 'Our Tumbler' }, editedAt: new Date() })
      .where(and(eq(feedRows.feedId, feed.id), eq(feedRows.sourceKey, tumbler.sourceKey)))

    const shopJson = sleepyowlShop().json as Extract<ShopAnswer, { source: 'shopify' }>
    const updatedShop = {
      kind: 'text' as const,
      text: '',
      json: {
        ...shopJson,
        products: shopJson.products.map((p: ShopifyProduct) => ({
          ...p,
          variants: [
            ...p.variants.map((v) => ({ ...v, price: '1000.00' })),
            ...(p.title === 'Hot Brew Bags / Dark Roast'
              ? [{ id: 1, title: '40 Bags', price: '1499.00', available: true, featured_image: null }]
              : []),
          ],
        })),
      },
    }
    expect(
      (
        await scan(
          who,
          'sleepyowl',
          { 'ad-library': 'fail', posts: 'fail', shop: updatedShop },
          { outside: sites.settings },
        )
      ).ended.state,
    ).toBe('done')
    const again = await rowsOf(feed?.id)
    expect(again.at(-1)?.values).toMatchObject({ option: '40 Bags' })
    expect(again.find((r) => r.values.product === 'Strawberry Iced Matcha Premix')?.values.price).toBe('₹1,000')
    expect(again.find((r) => r.values.product === 'Our Tumbler')?.values.price).toBe(tumbler.values.price)

    await db.transaction(async (tx) => {
      await tx.delete(feeds).where(and(eq(feeds.brandId, who.brand), eq(feeds.fromScan, true)))
      await markProductsFeedDeleted(tx, who.workspace, who.brand)
    })
    expect(
      (await scan(who, 'sleepyowl', { 'ad-library': 'fail', posts: 'fail' }, { outside: sites.settings })).ended.state,
    ).toBe('done')
    expect(await scanFeeds(who)).toEqual([])
  })

  it('builds feed from Firecrawl-read shop pages and succeeds with no feed when shop is missing or fails', async () => {
    const who = await flowWorkspace()
    expect(
      (
        await scan(
          who,
          'sleepyowl',
          { 'ad-library': 'fail', posts: 'fail', shop: wholetruthShop() },
          { outside: sites.settings },
        )
      ).ended.state,
    ).toBe('done')
    const [feed] = await scanFeeds(who)
    expect((await rowsOf(feed?.id)).length).toBe(6)
    const [photoAsset] = await db
      .select({ tags: assets.tags })
      .from(assets)
      .where(and(eq(assets.brandId, who.brand), sql`${PRODUCT_TAG} = ANY(${assets.tags})`))
    expect(photoAsset?.tags).toContain(PRODUCT_TAG)

    const noShopWho = await flowWorkspace()
    expect(
      (
        await scan(noShopWho, 'rocketlane', {
          'ad-library': 'fail',
          'linkedin-ads': 'fail',
          posts: 'fail',
          shop: 'fail',
        })
      ).ended.state,
    ).toBe('done')
    expect(await scanFeeds(noShopWho)).toEqual([])
  })
})

describe('kit-rebuild & plannerLooks', () => {
  const removeLead = (lead: string) =>
    db
      .update(pastAds)
      .set({ removedAt: new Date() })
      .where(or(eq(pastAds.id, lead), eq(pastAds.leadId, lead)))

  it('rebuilds looks without removed past ads keeping core, preserves off-looks/stale flag, and updates plannerLooks immediately', async () => {
    const who = await flowWorkspace()
    const files = memoryFiles()
    await scan(who, 'rocketlane', {}, { files })
    const first = (await besideKit(who)).looks
    const [look1, look2] = first?.looks ?? []
    const gone = look1?.layouts[0]?.pastAds[0]
    if (!first || !look1 || !look2 || !gone) throw new Error('expected looks')

    // Immediate plannerLooks view excludes switched-off look & removed ad without mutating kit.
    await removeLead(gone)
    await db
      .update(brandKits)
      .set({ looks: { ...first, off: [look2.id], stale: true } })
      .where(eq(brandKits.brandId, who.brand))
    const preview = await plannerLooks({ ...runOf(who), files }, who.brand)
    expect(preview?.looks.map((l) => l.id)).toEqual([look1.id])
    expect(preview?.looks[0]?.leads).not.toContain(gone)

    // Rebuild runs only look calls, keeps core, clears stale, and drops removed ad.
    const { ended, requests } = await rebuild(who, 'rocketlane', {}, { files })
    expect(ended.state).toBe('done')
    const lookCalls = new Set(['design-families', 'looks-group', 'looks-assign', 'look-card'])
    expect(requests.every((r) => lookCalls.has(r.call.function))).toBe(true)
    const after = (await besideKit(who)).looks
    if (!after) throw new Error('expected rebuilt looks')
    expect(after.core).toEqual(first.core)
    expect(after.stale).toBe(false)
    expect(after.looks.every((l) => !l.leads.includes(gone))).toBe(true)

    // Concurrent removal while look-card runs leaves stale: true.
    const another = after.looks[0]?.leads[0]
    if (!another) throw new Error('expected lead')
    let marked = false
    await rebuild(
      who,
      'rocketlane',
      {},
      {
        files,
        onCall: async (fn) => {
          if (fn !== 'look-card' || marked) return
          marked = true
          await removeLead(another)
          await db
            .update(brandKits)
            .set({
              looks: sql`${brandKits.looks} || jsonb_build_object('stale', true, 'adsChangedAt', ${new Date().toISOString()}::text)`,
            })
            .where(eq(brandKits.brandId, who.brand))
        },
      },
    )
    expect((await besideKit(who)).looks?.stale).toBe(true)
  })

  it('preserves prior looks when rebuild finds none and fails without calls for a brand with no looks', async () => {
    const emptyWho = await flowWorkspace()
    const failed = await rebuild(emptyWho, 'rocketlane')
    expect(failed.ended).toMatchObject({ state: 'failed', error: NO_LOOKS })
    expect(failed.requests).toEqual([])

    const who = await flowWorkspace()
    const files = memoryFiles()
    await scan(who, 'rocketlane', {}, { files })
    const before = (await besideKit(who)).looks?.looks
    expect(
      (
        await rebuild(
          who,
          'rocketlane',
          { 'design-families': familiesAnswer([[1, 2, 3, 4, 5]]), 'looks-group': 'fail' },
          { files },
        )
      ).ended.state,
    ).toBe('done')
    expect((await besideKit(who)).looks?.looks).toEqual(before)
  })
})
