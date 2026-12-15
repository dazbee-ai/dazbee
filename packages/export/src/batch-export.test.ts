import { describe, expect, it } from 'vitest'

import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import { loadCanvasKit } from '@dazbee/renderer/node'

import { exportVariantBatch, readZip } from './index.ts'

const ck = await loadCanvasKit()
const bytes = {
  fonts: loadFontFiles().map((f) => ({ family: f.family, bytes: f.bytes })),
  fallbackFamilies: [...FALLBACK_FAMILIES],
  images: {},
}

const design = {
  meta: { designId: 'd', name: 'Spring Launch' },
  pages: { p1: { name: 'Main', order: 'a0' } },
  frames: {
    sq: {
      pageId: 'p1',
      name: 'Square',
      width: 40,
      height: 40,
      x: 0,
      y: 0,
      fills: [{ type: 'solid', color: '#FFFFFFFF' }],
      bindings: { fill: 'var:bg' },
      order: 'a0',
    },
    story: {
      pageId: 'p1',
      name: 'Story 9:16',
      width: 40,
      height: 60,
      x: 100,
      y: 0,
      fills: [{ type: 'solid', color: '#FFFFFFFF' }],
      bindings: { fill: 'var:bg' },
      order: 'a1',
    },
  },
  nodes: {},
}

const pixelAt = (encoded: Uint8Array, x: number, y: number) => {
  const image = ck.MakeImageFromEncoded(encoded)
  if (!image) throw new Error('could not decode')
  try {
    const px = image.readPixels(x, y, {
      width: 1,
      height: 1,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB,
    })
    return px ? [...px] : null
  } finally {
    image.delete()
  }
}

describe('exportVariantBatch', () => {
  it('renders Sizes × Variants with per-frame variable overrides and packs into one zip', async () => {
    const progress: [number, number][] = []
    const file = await exportVariantBatch(
      ck,
      design,
      {
        frameIds: ['sq', 'story'],
        variants: [
          {
            id: 'v1',
            label: 'Matcha Latte',
            frameVariables: {
              sq: { 'var:bg': '#00FF00FF' },
              story: { 'var:bg': '#FF00FFFF' }, // Frame override on Story
            },
          },
          {
            id: 'v2',
            label: 'Cold Brew',
            frameVariables: {
              sq: { 'var:bg': '#0000FFFF' },
              story: { 'var:bg': '#0000FFFF' },
            },
          },
        ],
        type: 'png',
        folderStructure: 'by-variant',
      },
      bytes,
      { onProgress: (done, total) => progress.push([done, total]) },
    )

    expect(file.name).toBe('Spring Launch-variants.zip')
    expect(file.type).toBe('application/zip')
    expect(progress).toEqual([
      [1, 4],
      [2, 4],
      [3, 4],
      [4, 4],
    ])

    const entries = new Map(readZip(file.bytes).map((e) => [e.path, e.bytes]))
    expect([...entries.keys()]).toEqual([
      'Matcha Latte/Square.png',
      'Matcha Latte/Story 9-16.png',
      'Cold Brew/Square.png',
      'Cold Brew/Story 9-16.png',
    ])

    expect(pixelAt(entries.get('Matcha Latte/Square.png') as Uint8Array, 10, 10)).toEqual([0, 255, 0, 255])
    expect(pixelAt(entries.get('Matcha Latte/Story 9-16.png') as Uint8Array, 10, 10)).toEqual([255, 0, 255, 255])
    expect(pixelAt(entries.get('Cold Brew/Square.png') as Uint8Array, 10, 10)).toEqual([0, 0, 255, 255])
  })

  it('supports by-size and flat folder structures and cancels on AbortSignal', async () => {
    const bySize = await exportVariantBatch(
      ck,
      design,
      {
        frameIds: ['sq'],
        variants: [{ id: 'v1', label: 'Matcha', frameVariables: { sq: { 'var:bg': '#112233FF' } } }],
        type: 'png',
        folderStructure: 'by-size',
      },
      bytes,
    )
    expect(readZip(bySize.bytes).map((e) => e.path)).toEqual(['Square/Matcha.png'])

    const flat = await exportVariantBatch(
      ck,
      design,
      {
        frameIds: ['sq'],
        variants: [{ id: 'v1', label: 'Matcha', frameVariables: { sq: { 'var:bg': '#112233FF' } } }],
        type: 'png',
        folderStructure: 'flat',
      },
      bytes,
    )
    expect(readZip(flat.bytes).map((e) => e.path)).toEqual(['Square_Matcha.png'])

    const controller = new AbortController()
    controller.abort()
    await expect(
      exportVariantBatch(
        ck,
        design,
        {
          frameIds: ['sq'],
          variants: [{ id: 'v1', label: 'Matcha', frameVariables: { sq: { 'var:bg': '#112233FF' } } }],
          type: 'png',
        },
        bytes,
        { signal: controller.signal },
      ),
    ).rejects.toThrow('export cancelled')
  })
})
