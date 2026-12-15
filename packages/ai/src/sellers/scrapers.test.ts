// The scrapers' adapters, Firecrawl and ScrapeCreators, on recorded and made-up answers: what each sends, the
// usage it reports in seller credits, its price from the migration's price list, and what its errors mean. No call
// leaves the machine.
import { describe, expect, it } from 'vitest'

import type { CallInput } from '@dazbee/schema'

import { siteReadOf } from '../functions/site-scrape.ts'
import { priceUsage } from '../price-list.ts'
import { db } from '../test-ai.ts'
import { firecrawlSeller } from './firecrawl.ts'
import { scrapecreatorsSeller } from './scrapecreators.ts'
import { sellerFailure, type SellerRequest } from './seller.ts'
import { expectDeclared, fakeFetch, fixture } from './test-fetch.ts'

const SITE: CallInput = { kind: 'scrape', target: 'https://www.rocketlane.com' }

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
