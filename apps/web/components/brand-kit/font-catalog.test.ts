// Brand font catalog & loader invariants: SHA-256 cache integrity reload/fallback, strict-mode dedup,
// permanent Google URL vs brand upload routing, 100-family API batching cap, and offline fallback.
import { createHash } from 'node:crypto'

import { afterEach, describe, expect, it, vi } from 'vitest'

import type { FontFamily } from '@dazbee/schema'

import * as fontCatalog from './font-catalog.ts'
import { faceFor, loadCatalog, loadedCatalog, sharedCatalogRead, weightsOf } from './font-catalog.ts'
import { fontLoader } from './font-loader.ts'

const listed = (
  name: string,
  source: FontFamily['source'],
  id: string,
  category: string | null = null,
): FontFamily => ({
  family: name,
  source,
  category,
  faces: [{ id, family: name, weight: 400, style: 'normal', source, byteSize: 3 }],
})
const lora = listed('Lora', 'google', 'lora00000400', 'serif')
const raleway = listed('Raleway', 'google', 'rale00000400')
const myLora = listed('Lora', 'upload', 'mylora000400')
const house = listed('House Sans', 'upload', 'house0000400')

function googleList(families: FontFamily[]) {
  const body = JSON.stringify(families)
  const hash = createHash('sha256').update(body).digest('hex').slice(0, 32)
  return { body, path: `/fonts/google/lists/${hash}.js` }
}

function fakeFetch(answers: Record<string, (init?: RequestInit) => Response>) {
  const asked: string[] = []
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    asked.push(init?.cache === 'reload' ? `${url} (reload)` : url)
    const answer = answers[url]
    return answer ? Promise.resolve(answer(init)) : Promise.reject(new TypeError('Failed to fetch'))
  })
  return asked
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('font-catalog integrity, caching, and face lookup', () => {
  it('merges Google list + uploads, deduplicates concurrent strict-mode reads, and retains last catalog offline', async () => {
    const list = googleList([lora, raleway])
    const asked = fakeFetch({
      '/w/w1/brands/b1/fonts/catalog': () => Response.json({ google: list.path, uploads: [myLora, house] }),
      [list.path]: () => new Response(list.body),
    })
    const [first, second] = await Promise.all([sharedCatalogRead('w1', 'b1'), sharedCatalogRead('w1', 'b1')])
    expect(second).toBe(first)
    expect(first?.map((f) => [f.family, f.source])).toEqual([
      ['House Sans', 'upload'],
      ['Lora', 'upload'],
      ['Raleway', 'google'],
    ])
    expect(asked).toEqual(['/w/w1/brands/b1/fonts/catalog', list.path])

    fakeFetch({})
    expect(await loadCatalog('w1', 'b1')).toBeNull()
    expect(loadedCatalog('w1', 'b1')?.map((f) => f.family)).toEqual(['House Sans', 'Lora', 'Raleway'])
  })

  it('verifies Google list SHA-256 bytes, reloads past corrupt browser cache, and falls back to full brand catalog', async () => {
    const bad = googleList([lora, house])
    const asked = fakeFetch({
      '/w/w2/brands/b2/fonts/catalog': () => Response.json({ google: bad.path, uploads: [] }),
      [bad.path]: () => new Response('[]'),
      '/w/w2/brands/b2/fonts': () => Response.json([house, raleway]),
    })
    expect((await loadCatalog('w2', 'b2'))?.map((f) => f.family)).toEqual(['House Sans', 'Raleway'])
    expect(asked).toEqual(['/w/w2/brands/b2/fonts/catalog', bad.path, `${bad.path} (reload)`, '/w/w2/brands/b2/fonts'])

    const recovered = googleList([raleway, lora])
    fakeFetch({
      '/w/w2/brands/b2/fonts/catalog': () => Response.json({ google: recovered.path, uploads: [house] }),
      [recovered.path]: (init) => new Response(init?.cache === 'reload' ? recovered.body : ''),
    })
    expect((await loadCatalog('w2', 'b2'))?.map((f) => f.family)).toEqual(['House Sans', 'Lora', 'Raleway'])
  })

  it('picks nearest face weight/style and expands variable weight ranges', () => {
    const family: FontFamily = {
      family: 'Vary',
      source: 'upload',
      category: null,
      faces: [
        {
          id: 'v-400',
          family: 'Vary',
          weight: 400,
          weights: { min: 300, max: 700 },
          style: 'normal',
          source: 'upload',
          byteSize: 1,
        },
        { id: 'v-400i', family: 'Vary', weight: 400, style: 'italic', source: 'upload', byteSize: 1 },
      ],
    }
    expect(weightsOf(family)).toEqual([300, 400, 500, 600, 700])
    expect(faceFor(family, 600, 'italic')?.id).toBe('v-400i')
    expect(faceFor(undefined, 400, 'normal')).toBeUndefined()
  })
})

describe('fontLoader routing, batching, and offline fallback', () => {
  it('routes Google faces to permanent URLs, uploads through brand routes, batches >100 families, and falls back offline', async () => {
    const catalog = [lora, house]
    const asked: string[] = []
    vi.stubGlobal('fetch', (url: string) => {
      asked.push(url)
      const { pathname, searchParams } = new URL(url, 'https://app.example')
      if (!pathname.endsWith('/fonts')) return Promise.resolve(new Response(new Uint8Array([1, 2, 3]), { status: 200 }))
      const families = searchParams.getAll('family')
      return Promise.resolve(Response.json(catalog.filter((f) => families.includes(f.family))))
    })

    const { fontFaces, fontFile } = fontLoader('w3', 'b3')
    const [g, u] = await fontFaces(['Lora', 'House Sans', 'Gone'])
    if (!g || !u) throw new Error('missing faces')
    expect(await fontFile(g)).toEqual(new Uint8Array([1, 2, 3]))
    await fontFile(u)
    expect(asked).toEqual([
      '/w/w3/brands/b3/fonts?family=Lora&family=House+Sans&family=Gone',
      '/fonts/google/faces/lora00000400.ttf',
      '/w/w3/brands/b3/fonts/house0000400',
    ])

    asked.length = 0
    const many = [...Array.from({ length: 119 }, (_, i) => `Family ${i}`), 'Lora']
    expect((await fontFaces(many)).map((f) => f.id)).toEqual(['lora00000400'])
    expect(asked.map((url) => new URL(url, 'https://app.example').searchParams.getAll('family').length)).toEqual([
      100, 20,
    ])

    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    const offline = fontLoader('w3', 'b3')
    await expect(offline.fontFaces(['Lora'])).rejects.toThrow('Failed to fetch')
    vi.spyOn(fontCatalog, 'loadedCatalog').mockReturnValue(catalog)
    expect((await offline.fontFaces(['Lora', 'Gone'])).map((f) => f.id)).toEqual(['lora00000400'])
  })
})
