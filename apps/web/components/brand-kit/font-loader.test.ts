// Brand fonts through the app: permanent URLs for Google faces, brand routes for uploads, batching, and offline fallback.
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { FontFamily } from '@dazbee/schema'

import * as fontCatalog from './font-catalog.ts'
import { fontLoader } from './font-loader.ts'

const family = (name: string, id: string, source: 'google' | 'upload'): FontFamily => ({
  family: name,
  source,
  category: source === 'google' ? 'serif' : null,
  faces: [{ id, family: name, weight: 400, style: 'normal', source, byteSize: 3 }],
})
const CATALOG = [family('Lora', 'lora00000400', 'google'), family('House Sans', 'house0000400', 'upload')]

function fakeFetch(catalog = CATALOG) {
  const asked: string[] = []
  vi.stubGlobal('fetch', (url: string) => {
    asked.push(url)
    const { pathname, searchParams } = new URL(url, 'https://app.example')
    if (pathname.endsWith('/kit/data')) return Promise.resolve(new Response('No kit', { status: 404 }))
    if (!pathname.endsWith('/fonts')) return Promise.resolve(new Response(new Uint8Array([1, 2, 3]), { status: 200 }))
    const families = searchParams.getAll('family')
    return Promise.resolve(Response.json(catalog.filter((f) => families.includes(f.family))))
  })
  return asked
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('fontLoader', () => {
  it('routes Google faces to permanent URLs, brand uploads through the brand route, and re-fetches newly uploaded families', async () => {
    const asked = fakeFetch()
    const { fontFaces, fontFile } = fontLoader('w1', 'b1')
    const [google, upload] = await fontFaces(['Lora', 'House Sans', 'Gone Sans'])
    if (!google || !upload) throw new Error('missing faces')
    expect(await fontFile(google)).toEqual(new Uint8Array([1, 2, 3]))
    await fontFile(upload)
    expect(asked).toEqual([
      '/w/w1/brands/b1/fonts?family=Lora&family=House+Sans&family=Gone+Sans',
      '/fonts/google/faces/lora00000400.ttf',
      '/w/w1/brands/b1/fonts/house0000400',
    ])

    fakeFetch([...CATALOG, family('New Upload', 'newup0000400', 'upload')])
    expect((await fontFaces(['New Upload'])).map((f) => f.id)).toEqual(['newup0000400'])
  })

  it('batches large family queries under the API cap and falls back to the cached catalog when offline', async () => {
    const asked = fakeFetch()
    const { fontFaces } = fontLoader('w1', 'b1')
    const families = [...Array.from({ length: 119 }, (_, i) => `Family ${i}`), 'Lora']
    expect((await fontFaces(families)).map((f) => f.id)).toEqual(['lora00000400'])
    expect(asked.map((url) => new URL(url, 'https://app.example').searchParams.getAll('family').length)).toEqual([
      100, 20,
    ])

    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    const offline = fontLoader('w1', 'b1')
    await expect(offline.fontFaces(['Lora'])).rejects.toThrow('Failed to fetch')
    vi.spyOn(fontCatalog, 'loadedCatalog').mockReturnValue(CATALOG)
    expect((await offline.fontFaces(['Lora', 'Gone Sans'])).map((f) => f.id)).toEqual(['lora00000400'])
  })
})
