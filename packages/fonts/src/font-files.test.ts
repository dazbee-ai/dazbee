import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { withBrandFonts } from './brand-fonts.ts'
import { fileStyle } from './file-style.ts'
import { characterGlyphs, tableDirectory } from './font-tables.ts'
import { FONT_FACES } from './index.ts'
import { coversAll, MATCH_CHARACTERS, MATCH_COPY_VERSION } from './match-characters.ts'
import { matchCopy } from './match-copy.ts'
import { loadFontFiles } from './node.ts'
import { restyledTestFont, variableTestFont } from './test-fonts.ts'

const shippedFaces = loadFontFiles()
const shipped = (file: string): Uint8Array => {
  const face = shippedFaces.find((f) => f.file === file)
  if (!face) throw new Error(`missing shipped font ${file}`)
  return face.bytes
}

const styleOf = (bytes: Uint8Array) => fileStyle(async (offset, length) => bytes.subarray(offset, offset + length))

function tables(font: Uint8Array): string[] {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength)
  return Array.from({ length: view.getUint16(4) }, (_, i) =>
    String.fromCharCode(...font.subarray(12 + i * 16, 16 + i * 16)),
  ).sort()
}

function charactersOf(font: Uint8Array): Set<number> {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength)
  const cmap = tableDirectory(view)?.find((table) => table.tag === 'cmap')
  return new Set(cmap ? characterGlyphs(view, cmap.at, cmap.length).keys() : [])
}

describe('shipped & brand font loading', () => {
  it('loads every shipped face once as TrueType bytes and overrides shipped families with brand fonts', () => {
    expect(shippedFaces.map((f) => f.file)).toEqual(FONT_FACES.map((f) => f.file))
    for (const face of shippedFaces) expect([...face.bytes.subarray(0, 4)]).toEqual([0, 1, 0, 0])
    expect(loadFontFiles()).toBe(shippedFaces)

    const sampleShipped = [
      { family: 'Noto Sans', bytes: new Uint8Array([1]) },
      { family: 'Noto Naskh Arabic', bytes: new Uint8Array([2]) },
      { family: 'Noto Naskh Arabic', bytes: new Uint8Array([3]) },
    ]
    const brand = [
      { family: 'Brand Sans', bytes: new Uint8Array([4]) },
      { family: 'Noto Naskh Arabic', bytes: new Uint8Array([5]) },
    ]
    expect(withBrandFonts(sampleShipped, brand)).toEqual([sampleShipped[0], ...brand])
    expect(withBrandFonts(sampleShipped, [])).toEqual(sampleShipped)
  })

  it('reads static, OS/2 italic, and variable font styles from font bytes', async () => {
    expect(await styleOf(shipped('NotoSans-Regular.ttf'))).toEqual({ weight: 400, width: 5, slant: 0 })
    expect(await styleOf(shipped('NotoSans-Bold.ttf'))).toEqual({ weight: 700, width: 5, slant: 0 })
    const italic = restyledTestFont(shipped('NotoSans-Regular.ttf'), { weight: 250, italic: true })
    expect(await styleOf(italic)).toEqual({ weight: 250, width: 5, slant: 1 })
    expect(await styleOf(variableTestFont())).toEqual({ weight: 400, width: 5, slant: 0 })
  })
})

describe('match characters & subsetting', () => {
  it('holds the 1,855 ordered unique match characters and checks script coverage', () => {
    expect(MATCH_CHARACTERS).toHaveLength(1855)
    expect(new Set(MATCH_CHARACTERS).size).toBe(1855)
    expect(MATCH_CHARACTERS.slice(0, 2)).toEqual([0x20, 0x21])
    expect(MATCH_CHARACTERS.at(-1)).toBe(0x214f)

    expect(coversAll('Summer Sale — 50% off, €9.99!\nÇa coûte peu')).toBe(true)
    expect(coversAll('नमस्ते दुनिया')).toBe(true)
    expect(coversAll('مرحبا بالعالم')).toBe(true)
    expect(coversAll('→')).toBe(false)
    expect(coversAll('Go → now')).toBe(false)
  })

  it('subsets static, variable, and custom-character fonts while keeping layout and variation tables', () => {
    const arabic = shipped('NotoNaskhArabic-Regular.ttf')
    const arabicCopy = matchCopy(arabic)
    expect(arabicCopy?.length).toBeLessThan(arabic.length)
    expect(tables(arabicCopy ?? new Uint8Array())).toEqual(tables(arabic))
    expect(tables(arabic)).toEqual(expect.arrayContaining(['GPOS', 'GSUB']))

    const variable = variableTestFont()
    expect(tables(matchCopy(variable) ?? new Uint8Array())).toEqual(tables(variable))
    expect(tables(variable)).toEqual(expect.arrayContaining(['fvar', 'gvar']))

    const latin = shipped('NotoSans-Regular.ttf')
    const cut = matchCopy(
      latin,
      [...'Sale '].map((char) => char.codePointAt(0) ?? 0),
    )
    expect(cut?.length).toBeLessThan(latin.length)
    expect(tables(cut ?? new Uint8Array())).toEqual(tables(latin))
    const mapped = charactersOf(cut ?? new Uint8Array())
    expect([...'Sale '].every((char) => mapped.has(char.codePointAt(0) ?? 0))).toBe(true)
    expect(mapped.has('Z'.codePointAt(0) ?? 0)).toBe(false)
  })

  it('returns null for non-font bytes and pins MATCH_COPY_VERSION to harfbuzzjs', () => {
    expect(matchCopy(new TextEncoder().encode('not a font at all'))).toBeNull()
    expect(matchCopy(new Uint8Array())).toBeNull()

    const pinned = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
    }
    expect({ version: MATCH_COPY_VERSION, harfbuzzjs: pinned.dependencies.harfbuzzjs }).toEqual({
      version: 1,
      harfbuzzjs: '1.6.4',
    })
  })
})
