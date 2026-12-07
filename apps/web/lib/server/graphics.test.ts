import { describe, expect, it, vi } from 'vitest'

import { bundledPreviewUrl, publicBundledBaseUrl, queryGraphicsCatalog } from './graphics.ts'

vi.mock('server-only', () => ({}))

const query = (over: Partial<Parameters<typeof queryGraphicsCatalog>[0]> = {}) =>
  queryGraphicsCatalog({
    q: '',
    kind: 'all',
    offset: 0,
    limit: 48,
    bundledAvailable: false,
    publicBundledUrl: null,
    ...over,
  })

describe('queryGraphicsCatalog', () => {
  it('returns curated overview sections, hiding bundled sections when unavailable and attaching CDN URLs when configured', () => {
    const local = query()
    expect(local.sections.map((s) => s.key)).toEqual(['shapes', 'stickers', 'doodles', 'icons'])
    expect(local.sections.every((s) => s.items.length === 4)).toBe(true)

    const withBundled = query({ bundledAvailable: true, publicBundledUrl: 'https://graphics.dazbee.com' })
    expect(withBundled.sections.map((s) => s.key)).toEqual([
      'shapes',
      'stickers',
      '3d',
      'doodles',
      'illustrations',
      'icons',
    ])
    const threeD = withBundled.sections.find((s) => s.key === '3d')
    expect(threeD?.total).toBeGreaterThan(1000)
    expect(threeD?.items[0]?.previewUrl).toMatch(/^https:\/\/graphics\.dazbee\.com\/bundled\/[0-9a-f]{64}$/)
  })

  it('paginates full categories with no duplicates and paginates bundled search results', () => {
    const p1 = query({ kind: 'icons', offset: 0, limit: 48 })
    const p2 = query({ kind: 'icons', offset: 48, limit: 48 })
    expect([p1.items.length, p2.items.length, p1.hasMore, p2.total]).toEqual([48, 48, true, p1.total])
    const firstIds = new Set(p1.items.map((item) => item.id))
    expect(p2.items.every((item) => !firstIds.has(item.id))).toBe(true)

    const search = query({
      q: 'delivery',
      kind: 'illustrations',
      limit: 8,
      bundledAvailable: true,
      publicBundledUrl: 'https://graphics.dazbee.com',
    })
    expect(search.items.length).toBeGreaterThan(0)
    expect(search.items[0]?.source).toBe('bundle')
    expect(search.items[0]?.previewUrl).toMatch(/^https:\/\/graphics\.dazbee\.com\/bundled\//)
  })
})

describe('publicBundledBaseUrl & bundledPreviewUrl', () => {
  it('strips trailing slashes and returns null/undefined when unconfigured', () => {
    expect(publicBundledBaseUrl('https://graphics.dazbee.com///')).toBe('https://graphics.dazbee.com')
    expect(publicBundledBaseUrl('   ')).toBeNull()
    expect(publicBundledBaseUrl(undefined)).toBeNull()
    expect(bundledPreviewUrl('abc', 'https://graphics.dazbee.com')).toBe('https://graphics.dazbee.com/bundled/abc')
    expect(bundledPreviewUrl('abc', null)).toBeUndefined()
  })
})
