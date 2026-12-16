import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, describe, expect, it } from 'vitest'

import { type TestServer, testServer, textOf } from '../test-client.ts'
import { TEST_NEXT_SCAN_AT, TEST_WAITING_SCAN } from '../test-scans-api.ts'

let server: TestServer

afterEach(async () => {
  await server.endpoint.close()
})

/** A client of an access with `options`, connected to a new server. */
async function agentOf(options?: Parameters<TestServer['api']['addAccess']>[0]) {
  server = testServer()
  return server.connect(server.api.addAccess(options).token())
}

/** Every text block of a result after the first: its notes. */
function notesOf(result: CallToolResult): string[] {
  return result.content.slice(1).flatMap((block) => (block.type === 'text' ? [block.text] : []))
}

describe('brand_from_website', () => {
  it('saves the link and starts a scan, answering how it goes and when to look again', async () => {
    const agent = await agentOf()
    const result = await agent.call('brand_from_website', { brand: 'brand-summer', link: 'summer.example' })
    expect(result.isError).toBeFalsy()
    expect(JSON.parse(textOf(result))).toEqual({
      state: 'waiting',
      stages: { site: 'waiting', core: 'waiting' },
      failure: null,
      startedAt: '2026-11-22T10:00:00.000Z',
      endedAt: null,
      nextScanAt: TEST_NEXT_SCAN_AT,
    })
    expect(notesOf(result)).toEqual([
      'The scan reads the site and the brand’s ads and posts, fills the kit’s empty roles, sorts the brand’s designs into looks and writes its brand core. Call brand_from_website again for this brand, without the link, in a few minutes to see how it went.',
    ])
    expect(server.api.scans.started).toEqual([{ brandId: 'brand-summer', website: 'summer.example' }])
  })

  it('scans the website the brand has when no link is given and it was never scanned', async () => {
    const agent = await agentOf()
    expect((await agent.call('brand_from_website', { brand: 'brand-winter' })).isError).toBeFalsy()
    expect(server.api.scans.started).toEqual([{ brandId: 'brand-winter' }])
  })

  it('answers the latest scan without a link, and refuses a link given again the same day', async () => {
    const agent = await agentOf()
    await agent.call('brand_from_website', { brand: 'brand-winter' })
    server.api.scans.latest.set('brand-winter', {
      ...TEST_WAITING_SCAN,
      state: 'done',
      stages: [
        { stage: 'site', state: 'done' },
        { stage: 'core', state: 'done' },
      ],
      endedAt: '2026-11-22T10:01:00.000Z',
    })
    const done =
      'The scan is done: the brand kit’s empty roles were filled from the site, and the brand’s looks and brand core were written.'
    const read = await agent.call('brand_from_website', { brand: 'brand-winter' })
    expect(JSON.parse(textOf(read))).toMatchObject({ state: 'done', stages: { site: 'done', core: 'done' } })
    expect(notesOf(read)).toEqual([done])
    const again = await agent.call('brand_from_website', { brand: 'brand-winter', link: 'winter.example' })
    expect(again.isError).toBe(true)
    expect(textOf(again)).toBe(
      `This brand was scanned today; scan it again tomorrow. The link wasn’t saved and no scan was started; the next scan may start at ${TEST_NEXT_SCAN_AT}. Call brand_from_website without the link to see the latest scan.`,
    )
    expect(server.api.scans.started).toHaveLength(1)
  })

  it('tells a site that could not be read, starts a failed scan again only with its link, and needs a website', async () => {
    const agent = await agentOf()
    await agent.call('brand_from_website', { brand: 'brand-winter' })
    server.api.scans.latest.set('brand-winter', {
      ...TEST_WAITING_SCAN,
      state: 'failed',
      stages: [
        { stage: 'site', state: 'failed' },
        { stage: 'core', state: 'failed' },
      ],
      failure: 'site',
    })
    const failed = await agent.call('brand_from_website', { brand: 'brand-winter' })
    expect(JSON.parse(textOf(failed))).toMatchObject({ state: 'failed', failure: 'site' })
    expect(notesOf(failed)).toEqual([
      'Dazbee couldn’t read the site; ask the person for their logo, brand colours and fonts instead.',
    ])
    expect(server.api.scans.started).toHaveLength(1)
    const again = await agent.call('brand_from_website', { brand: 'brand-winter', link: 'winter.example' })
    expect(JSON.parse(textOf(again))).toMatchObject({ state: 'waiting' })
    expect(server.api.scans.started).toHaveLength(2)
    const none = await agent.call('brand_from_website', { brand: 'brand-summer' })
    expect(none.isError).toBe(true)
    expect(textOf(none)).toBe('Give the brand’s website, such as example.com.')
    expect(server.api.scans.started).toHaveLength(2)
  })

  it('tells that scans are off on a server without the scrapers’ keys', async () => {
    const agent = await agentOf()
    server.api.scans.latest.set('brand-winter', { ...TEST_WAITING_SCAN, state: 'off', job: null, stages: [] })
    const result = await agent.call('brand_from_website', { brand: 'brand-winter' })
    expect(JSON.parse(textOf(result))).toMatchObject({ state: 'off' })
    expect(notesOf(result)).toEqual([
      'Website scans are off on this Dazbee server, so trying again won’t help; ask the person for their logo, brand colours and fonts instead.',
    ])
  })

  it('tells an access that only views that it can’t scan, starting nothing', async () => {
    const agent = await agentOf({ writes: false })
    const result = await agent.call('brand_from_website', { brand: 'brand-winter', link: 'northwind.example' })
    expect(result.isError).toBe(true)
    expect(textOf(result)).toMatch(/^This agent may only view designs, so it can’t scan the brand’s website/)
    expect(server.api.scans.started).toEqual([])
  })

  it('refuses an unknown argument, naming the ones it takes', async () => {
    const agent = await agentOf()
    const result = await agent.call('brand_from_website', { brand: 'brand-winter', url: 'northwind.example' })
    expect(textOf(result)).toBe('Unknown argument `url` (brand_from_website takes brand, link).')
  })
})
