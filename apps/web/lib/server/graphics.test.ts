import { describe, expect, it } from 'vitest'

import { bundledPreviewUrl, publicBundledBaseUrl, queryGraphicsCatalog } from './graphics.ts'

describe('queryGraphicsCatalog', () => {
  it('returns curated overview sections with totals and hides bundled-only sections when unavailable', () => {
    const local = queryGraphicsCatalog({
      q: '',
      kind: 'all',
      offset: 0,
      limit: 48,
      bundledAvailable: false,
      publicBundledUrl: null,
    })
    expect(local.sections.map((s) => s.key)).toEqual(['shapes', 'stickers', 'doodles', 'icons'])
    expect(local.sections.find((s) => s.key === 'icons')?.total).toBeGreaterThan(5000)
    expect(local.sections.find((s) => s.key === 'stickers')?.total).toBeGreaterThan(1000)
    expect(local.sections.every((s) => s.items.length === 4)).toBe(true)

    const withBundled = queryGraphicsCatalog({
      q: '',
      kind: 'all',
      offset: 0,
      limit: 48,
      bundledAvailable: true,
      publicBundledUrl: 'https://graphics.dazbee.com',
    })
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

  it('paginates full categories past 24 items with no duplicates', () => {
    const page1 = queryGraphicsCatalog({
      q: '',
      kind: 'icons',
      offset: 0,
      limit: 48,
      bundledAvailable: false,
      publicBundledUrl: null,
    })
    const page2 = queryGraphicsCatalog({
      q: '',
      kind: 'icons',
      offset: 48,
      limit: 48,
      bundledAvailable: false,
      publicBundledUrl: null,
    })
    expect(page1.items).toHaveLength(48)
    expect(page2.items).toHaveLength(48)
    expect(page1.hasMore).toBe(true)
    expect(page1.total).toBeGreaterThan(5000)
    expect(page2.total).toBe(page1.total)
    const firstIds = new Set(page1.items.map((item) => item.id))
    expect(page2.items.every((item) => !firstIds.has(item.id))).toBe(true)
  })

  it('paginates search results and attaches direct CDN preview URLs when configured', () => {
    const page1 = queryGraphicsCatalog({
      q: 'delivery',
      kind: 'illustrations',
      offset: 0,
      limit: 8,
      bundledAvailable: true,
      publicBundledUrl: 'https://graphics.dazbee.com',
    })
    expect(page1.items.length).toBeGreaterThan(0)
    expect(page1.items[0]?.source).toBe('bundle')
    expect(page1.items[0]?.previewUrl).toMatch(/^https:\/\/graphics\.dazbee\.com\/bundled\//)
  })
})

describe('publicBundledBaseUrl', () => {
  it('strips trailing slashes and returns null when empty', () => {
    expect(publicBundledBaseUrl('https://graphics.dazbee.com///')).toBe('https://graphics.dazbee.com')
    expect(publicBundledBaseUrl('   ')).toBeNull()
    expect(publicBundledBaseUrl(undefined)).toBeNull()
    expect(bundledPreviewUrl('abc', 'https://graphics.dazbee.com')).toBe('https://graphics.dazbee.com/bundled/abc')
    expect(bundledPreviewUrl('abc', null)).toBeUndefined()
  })
})
