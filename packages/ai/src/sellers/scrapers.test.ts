// The scrapers' adapters, Firecrawl and ScrapeCreators, on recorded and made-up answers: what each sends, the
// usage it reports in seller credits, its price from the migration's price list, and what its errors mean. No call
// leaves the machine.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { CallInput } from '@dazbee/schema'

import { shop, shopItemsOf } from '../functions/shop.ts'
import { siteReadOf } from '../functions/site-scrape.ts'
import { PUBLIC_ADDRESS, type TestSites, testSites } from '../outside/test-sites.ts'
import { priceUsage } from '../price-list.ts'
import { db } from '../test-ai.ts'
import { firecrawlSeller } from './firecrawl.ts'
import { scrapecreatorsSeller } from './scrapecreators.ts'
import { sellerFailure, type SellerRequest } from './seller.ts'
import { expectDeclared, fakeFetch, fixture } from './test-fetch.ts'

const SITE: CallInput = { kind: 'scrape', target: 'https://www.rocketlane.com' }

/** A shop read of a site that links two shop pages, and the settings of the preset that reads it. */
const SHOP: CallInput = {
  kind: 'scrape',
  target: 'http://shop.example/',
  pages: ['https://shop.example/collections/all', 'https://shop.example/shop'],
}
const SHOP_SETTINGS = shop.presets['shopify-firecrawl-v2']?.settings ?? {}

/** A Shopify product list of one product, as a shop serves it, with parts a shop read leaves out. */
const PRODUCTS = {
  products: [
    {
      id: 7,
      title: 'Cold Brew',
      handle: 'cold-brew',
      body_html: '<p>Smooth.</p>',
      vendor: 'Brand',
      tags: ['coffee'],
      images: [{ id: 1, src: 'https://cdn.example/7.jpg', variant_ids: [], width: 1080 }],
      variants: [{ id: 70, title: '5 Packs', price: '749.00', available: true, sku: 'CB-5', featured_image: null }],
    },
  ],
}

let sites: TestSites

beforeAll(async () => {
  sites = await testSites()
  sites.resolveTo('shop.example', [PUBLIC_ADDRESS])
})
afterAll(() => sites.close())

function requestOf(input: CallInput, options: Record<string, unknown>): SellerRequest {
  return {
    call: { job: 'job', function: 'site-scrape', preset: 'firecrawl-v2', index: 0 },
    model: 'firecrawl-scrape-v2',
    input,
    options,
    signal: new AbortController().signal,
    readPicture: async () => new Uint8Array(),
    references: async () => [],
    keepRequestId: async () => undefined,
  }
}

describe('firecrawlSeller', () => {
  it('scrapes the page in the preset’s formats and reports the credits it used, at their real cost', async () => {
    const { fetch, sent } = fakeFetch([['/v2/scrape', { body: fixture('firecrawl-scrape.json') }]])
    const options = { formats: ['markdown', 'branding'], onlyMainContent: false }
    const answer = await firecrawlSeller('test-key', { fetch }).call(requestOf(SITE, options))
    expect(sent.map((s) => [s.url, s.method, JSON.parse(String(s.body))])).toEqual([
      ['https://api.firecrawl.dev/v2/scrape', 'POST', { ...options, url: 'https://www.rocketlane.com' }],
    ])
    expect(answer.usage).toEqual({ 'seller-credit': 1 })
    expectDeclared('firecrawl', 'scrape', 'firecrawl-scrape-v2', answer.usage)
    if (answer.output.kind !== 'text') throw new Error('Firecrawl answered no text output')
    expect(siteReadOf({ kind: 'text', text: '', json: answer.output.json })).toMatchObject({
      brandName: 'Rocketlane',
      colors: { primary: '#0F62FE' },
      language: 'en-US',
    })
    // US$19 for 5,000 credits, with 18% GST at ₹96.31.
    expect(await priceUsage(db, 'firecrawl', 'firecrawl-scrape-v2', answer.usage)).toEqual({
      currency: 'USD',
      sellerCost: 3800n,
      realCost: 431_854n,
    })
  })

  it('reads a site’s branding that gives no personality', () => {
    const json = { markdown: '', branding: { brandName: 'Harbour', logo: 'https://harbour.example/logo.svg' } }
    expect(siteReadOf({ kind: 'text', text: '', json })).toMatchObject({
      brandName: 'Harbour',
      logo: 'https://harbour.example/logo.svg',
    })
  })

  it('goes to the next seller when its credits are used up, tries again past its rate limit, and fails a page it timed out', async () => {
    const answers = [402, 429, 408].map((status) =>
      firecrawlSeller('test-key', {
        fetch: fakeFetch([['/v2/scrape', { status, body: JSON.stringify({ success: false, error: 'no' }) }]]).fetch,
      })
        .call(requestOf(SITE, {}))
        .catch((error: unknown) => sellerFailure(error)),
    )
    expect(await Promise.all(answers)).toEqual(['next-seller', 'retry', 'fail'])
  })
})

describe('firecrawlSeller reading a shop', () => {
  it('reads a Shopify shop’s product list and currency through the safe fetch, at no credit', async () => {
    sites.serve('shop.example', '/products.json?limit=50', (_request, response) =>
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(PRODUCTS)),
    )
    sites.serve('shop.example', '/meta.json', (_request, response) =>
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ currency: 'INR' })),
    )
    const { fetch, sent } = fakeFetch([])
    const seller = firecrawlSeller('test-key', { fetch, outside: sites.settings })
    const answer = await seller.call(requestOf(SHOP, SHOP_SETTINGS))
    expect(sent).toEqual([])
    expect(answer.usage).toEqual({ 'seller-credit': 0 })
    if (answer.output.kind !== 'text') throw new Error('the shop read answered no text output')
    expect(answer.output.json).toEqual({
      source: 'shopify',
      url: 'https://shop.example',
      currency: 'INR',
      products: [
        {
          id: 7,
          title: 'Cold Brew',
          handle: 'cold-brew',
          body_html: '<p>Smooth.</p>',
          images: [{ src: 'https://cdn.example/7.jpg', variant_ids: [] }],
          variants: [{ id: 70, title: '5 Packs', price: '749.00', available: true, featured_image: null }],
        },
      ],
    })
    expect(shopItemsOf(answer.output).map((item) => [item.option, item.price])).toEqual([['5 Packs', '₹749']])
    expect(await priceUsage(db, 'firecrawl', 'firecrawl-scrape-v2', answer.usage)).toMatchObject({ realCost: 0n })
  })

  it('reads the shop pages through Firecrawl when the site has no Shopify list, until one lists products', async () => {
    sites.serve('shop.example', '/products.json?limit=50', (_request, response) => response.writeHead(404).end())
    const page = (products: unknown[]) => ({
      body: JSON.stringify({ success: true, data: { json: { products }, metadata: { creditsUsed: 5 } } }),
    })
    const { fetch, sent } = fakeFetch([['/v2/scrape', page([]), page([{ product: 'Peanut Butter', price: 399 }])]])
    const answer = await firecrawlSeller('test-key', { fetch, outside: sites.settings }).call(
      requestOf({ ...SHOP, pages: [...(SHOP.pages ?? []), 'https://shop.example/store'] }, SHOP_SETTINGS),
    )
    const options = Object.fromEntries(Object.entries(SHOP_SETTINGS).filter(([name]) => name !== 'shopify'))
    expect(sent.map((s) => JSON.parse(String(s.body)) as unknown)).toEqual([
      { ...options, url: 'https://shop.example/collections/all' },
      { ...options, url: 'https://shop.example/shop' },
    ])
    expect(answer.usage).toEqual({ 'seller-credit': 10 })
    if (answer.output.kind !== 'text') throw new Error('the shop read answered no text output')
    expect(answer.output.json).toMatchObject({ source: 'pages', pages: [{ json: { products: [] } }, {}] })
    expect(shopItemsOf(answer.output).map((item) => item.product)).toEqual(['Peanut Butter'])
  })

  it('answers that it found no shop, at no credit, for a site with no Shopify list and no shop pages', async () => {
    const { fetch, sent } = fakeFetch([])
    const answer = await firecrawlSeller('test-key', { fetch, outside: sites.settings }).call(
      requestOf({ kind: 'scrape', target: 'https://nowhere.example/', pages: [] }, SHOP_SETTINGS),
    )
    expect([sent, answer.usage, answer.output]).toEqual([
      [],
      { 'seller-credit': 0 },
      { kind: 'text', text: '', json: { source: 'none' } },
    ])
  })
})

describe('scrapecreatorsSeller', () => {
  it('reads the preset’s endpoint with the target as its parameter, one credit a request, at its real cost', async () => {
    const { fetch, sent } = fakeFetch([['/v2/instagram/user/posts', { body: JSON.stringify({ items: [] }) }]])
    const options = { path: '/v2/instagram/user/posts', param: 'handle', query: { trim: 'true' } }
    const input: CallInput = { kind: 'scrape', target: 'sleepyowlcoffee' }
    const answer = await scrapecreatorsSeller('test-key', { fetch }).call(requestOf(input, options))
    expect(sent.map((s) => s.url)).toEqual([
      'https://api.scrapecreators.com/v2/instagram/user/posts?trim=true&handle=sleepyowlcoffee',
    ])
    expect(answer).toMatchObject({ output: { kind: 'text', json: { items: [] } }, usage: { 'seller-credit': 1 } })
    expectDeclared('scrapecreators', 'scrape', 'scrapecreators-api', answer.usage)
    // US$47 for 25,000 credits, with 18% GST at ₹96.31.
    expect((await priceUsage(db, 'scrapecreators', 'scrapecreators-api', answer.usage)).realCost).toBe(213_654n)
  })

  it('reads the endpoint the call names among the preset’s, billed the credits the answer says it charged', async () => {
    const { fetch, sent } = fakeFetch([
      ['/v1/facebook/adLibrary/company/ads', { body: JSON.stringify({ results: [], credits_charged: 0 }) }],
    ])
    const options = {
      endpoints: {
        search: { path: '/v1/facebook/adLibrary/search/companies', param: 'query' },
        ads: { path: '/v1/facebook/adLibrary/company/ads', param: 'pageId', query: { status: 'ACTIVE' } },
      },
    }
    const seller = scrapecreatorsSeller('test-key', { fetch })
    const answer = await seller.call(requestOf({ kind: 'scrape', target: '6314', endpoint: 'ads' }, options))
    expect(sent.map((s) => s.url)).toEqual([
      'https://api.scrapecreators.com/v1/facebook/adLibrary/company/ads?status=ACTIVE&pageId=6314',
    ])
    expect(answer.usage).toEqual({ 'seller-credit': 0 })
    const unnamed = seller.call(requestOf({ kind: 'scrape', target: 'x', endpoint: 'posts' }, options))
    await expect(unnamed).rejects.toThrow('the preset names no endpoint posts')
  })

  it('refuses a preset that names no endpoint, and goes to the next seller when its credits are used up', async () => {
    const seller = (status: number) =>
      scrapecreatorsSeller('test-key', {
        fetch: fakeFetch([['scrapecreators', { status, body: JSON.stringify({ message: 'no' }) }]]).fetch,
      })
    const input: CallInput = { kind: 'scrape', target: 'x' }
    await expect(seller(200).call(requestOf(input, {}))).rejects.toThrow('the preset names no ScrapeCreators endpoint')
    const spent = seller(402).call(requestOf(input, { path: '/v1/x', param: 'q' }))
    expect(await spent.catch((error: unknown) => sellerFailure(error))).toBe('next-seller')
  })

  it('reads an endpoint in pages by its cursor, joining their items and adding up their credits', async () => {
    const pageOf = (items: string[], cursor: string | null) =>
      JSON.stringify({ items, next_max_id: cursor, more_available: cursor !== null })
    const { fetch, sent } = fakeFetch([
      ['next_max_id=c2', { body: pageOf(['c'], null) }],
      ['next_max_id=c1', { body: pageOf(['b'], 'c2') }],
      ['/v2/instagram/user/posts', { body: pageOf(['a'], 'c1') }],
    ])
    const pages = { most: 8, items: 'items', cursor: 'next_max_id', more: 'more_available' }
    const options = { path: '/v2/instagram/user/posts', param: 'handle', pages }
    const seller = scrapecreatorsSeller('test-key', { fetch })
    const answer = await seller.call(requestOf({ kind: 'scrape', target: 'brand' }, options))
    expect(sent.map((s) => new URL(s.url).search)).toEqual([
      '?handle=brand',
      '?handle=brand&next_max_id=c1',
      '?handle=brand&next_max_id=c2',
    ])
    expect(answer.output).toMatchObject({ json: { items: ['a', 'b', 'c'] } })
    expect(answer.usage).toEqual({ 'seller-credit': 3 })
    const two = await seller.call(
      requestOf({ kind: 'scrape', target: 'brand' }, { ...options, pages: { ...pages, most: 2 } }),
    )
    expect(two.output).toMatchObject({ json: { items: ['a', 'b'] } })
  })

  it('reads an endpoint with no flag for more while a page gives a cursor and holds items', async () => {
    const { fetch, sent } = fakeFetch([
      ['cursor=c2', { body: JSON.stringify({ results: [], cursor: 'c3' }) }],
      ['cursor=c1', { body: JSON.stringify({ results: ['b'], cursor: 'c2' }) }],
      ['/v1/facebook/adLibrary/company/ads', { body: JSON.stringify({ results: ['a'], cursor: 'c1' }) }],
    ])
    const options = {
      path: '/v1/facebook/adLibrary/company/ads',
      param: 'pageId',
      pages: { most: 10, items: 'results', cursor: 'cursor' },
    }
    const answer = await scrapecreatorsSeller('test-key', { fetch }).call(
      requestOf({ kind: 'scrape', target: '6314' }, options),
    )
    expect(sent.map((s) => new URL(s.url).search)).toEqual([
      '?pageId=6314',
      '?pageId=6314&cursor=c1',
      '?pageId=6314&cursor=c2',
    ])
    expect(answer.output).toMatchObject({ json: { results: ['a', 'b'], cursor: 'c1' } })
    expect(answer.usage).toEqual({ 'seller-credit': 3 })
  })

  it('keeps the pages read when a later page fails', async () => {
    const { fetch } = fakeFetch([
      ['next_max_id=c1', { status: 500, body: JSON.stringify({ message: 'down' }) }],
      ['/v2/instagram/user/posts', { body: JSON.stringify({ items: ['a'], next_max_id: 'c1', more_available: true }) }],
    ])
    const pages = { most: 8, items: 'items', cursor: 'next_max_id', more: 'more_available' }
    const options = { path: '/v2/instagram/user/posts', param: 'handle', pages }
    const answer = await scrapecreatorsSeller('test-key', { fetch }).call(
      requestOf({ kind: 'scrape', target: 'brand' }, options),
    )
    expect(answer.output).toMatchObject({ json: { items: ['a'] } })
    expect(answer.usage).toEqual({ 'seller-credit': 1 })
  })

  it('stops reading pages once a page’s last item is older than the call’s since, a pinned old one not counting', async () => {
    const pageOf = (items: { taken_at: number }[], cursor: string | null) =>
      JSON.stringify({ items, next_max_id: cursor, more_available: cursor !== null })
    const { fetch, sent } = fakeFetch([
      ['next_max_id=c2', { body: pageOf([{ taken_at: 100 }], null) }],
      ['next_max_id=c1', { body: pageOf([{ taken_at: 900 }, { taken_at: 400 }], 'c2') }],
      ['/v2/instagram/user/posts', { body: pageOf([{ taken_at: 10 }, { taken_at: 1000 }], 'c1') }],
    ])
    const pages = { most: 8, items: 'items', cursor: 'next_max_id', more: 'more_available', time: 'taken_at' }
    const options = { path: '/v2/instagram/user/posts', param: 'handle', pages }
    const seller = scrapecreatorsSeller('test-key', { fetch })
    const answer = await seller.call(requestOf({ kind: 'scrape', target: 'brand', since: 500 }, options))
    expect(sent).toHaveLength(2)
    expect(answer.output).toMatchObject({
      json: { items: [{ taken_at: 10 }, { taken_at: 1000 }, { taken_at: 900 }, { taken_at: 400 }] },
    })
    expect(answer.usage).toEqual({ 'seller-credit': 2 })
  })

  it('fails a call whose answer says it found nothing, without trying again', async () => {
    const seller = scrapecreatorsSeller('test-key', {
      fetch: fakeFetch([['scrapecreators', { body: JSON.stringify({ success: false, message: 'No such account' }) }]])
        .fetch,
    })
    const answer = seller.call(requestOf({ kind: 'scrape', target: 'x' }, { path: '/v1/x', param: 'q' }))
    const error = await answer.catch((caught: unknown) => caught)
    expect([(error as Error).message, sellerFailure(error)]).toEqual(['No such account', 'fail'])
  })
})
