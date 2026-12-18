import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { loadFontFiles } from '@dazbee/fonts/node'
import { loadCanvasKit } from '@dazbee/renderer/node'

import type { ReleaseFile } from '../src/release-files.ts'
import { parseFontKey } from '../src/text/font-key.ts'
import type { Script } from '../src/text/scripts.ts'
import { drawsLetters, drawsOnlyCapitals, isColourFace, letterShapes } from './face-kinds.ts'
import { fetchFiles } from './fetch-files.ts'

const ck = await loadCanvasKit()
const FIXTURES = join(import.meta.dirname, '..', 'fixtures', 'face-kinds')
const shippedList = loadFontFiles()

const fixture = (file: string): Uint8Array => new Uint8Array(readFileSync(join(FIXTURES, file)))
const shipped = (file: string): Uint8Array => {
  const found = shippedList.find((face) => face.file === file)
  if (!found) throw new Error(`${file} is not shipped`)
  return found.bytes
}

const FACES: Record<string, () => Uint8Array> = {
  'Wavefont|600|normal': () => fixture('Wavefont.ttf'),
  'Linefont|600|normal': () => fixture('Linefont.ttf'),
  'Libre Barcode 128|400|normal': () => fixture('LibreBarcode128-Regular.ttf'),
  'Six Caps|400|normal': () => fixture('SixCaps.ttf'),
  'Noto Sans|400|normal': () => shipped('NotoSans-Regular.ttf'),
  'Noto Naskh Arabic|400|normal': () => shipped('NotoNaskhArabic-Regular.ttf'),
  'Noto Sans Devanagari|400|normal': () => shipped('NotoSansDevanagari-Regular.ttf'),
}

const shapesCache = new Map<string, ReturnType<typeof letterShapes>>()
function shapesOf(key: string, script: Script = 'latin') {
  const cacheKey = `${key}:${script}`
  const cached = shapesCache.get(cacheKey)
  if (cached) return cached
  const face = parseFontKey(key)
  const bytes = FACES[key]?.()
  if (!face || !bytes) throw new Error(`no face for ${key}`)
  const typeface = ck.Typeface.MakeTypefaceFromData(bytes.slice().buffer)
  if (!typeface) throw new Error(`CanvasKit can't read ${key}`)
  const font = new ck.Font(typeface, 20)
  try {
    const result = letterShapes(ck, bytes, face, script, (character) => font.getGlyphIDs(character)[0] !== 0)
    shapesCache.set(cacheKey, result)
    return result
  } finally {
    font.delete()
    typeface.delete()
  }
}

function withTables(...tags: string[]): Uint8Array {
  const bytes = new Uint8Array(12 + tags.length * 16)
  const view = new DataView(bytes.buffer)
  view.setUint16(4, tags.length)
  tags.forEach((tag, i) => {
    bytes.set(new TextEncoder().encode(tag), 12 + i * 16)
    view.setUint32(12 + i * 16 + 8, bytes.length)
  })
  return bytes
}

describe('face-kinds', () => {
  it('distinguishes non-letter decorative/barcode faces from Latin, Arabic, and Devanagari letter faces', () => {
    for (const key of ['Wavefont|600|normal', 'Linefont|600|normal', 'Libre Barcode 128|400|normal'])
      expect(drawsLetters(shapesOf(key)), key).toBe(false)

    expect(drawsLetters(shapesOf('Noto Sans|400|normal'))).toBe(true)
    expect(drawsLetters(shapesOf('Six Caps|400|normal'))).toBe(true)

    const arabic = shapesOf('Noto Naskh Arabic|400|normal', 'arabic')
    expect(arabic.measured).toBeGreaterThan(20)
    expect(drawsLetters(arabic)).toBe(true)

    const devanagari = shapesOf('Noto Sans Devanagari|400|normal', 'devanagari')
    expect(devanagari.measured).toBeGreaterThan(20)
    expect(drawsLetters(devanagari)).toBe(true)
  })

  it('detects all-caps faces and OpenType colour tables', () => {
    expect(drawsOnlyCapitals(shapesOf('Six Caps|400|normal'))).toBe(true)
    expect(drawsOnlyCapitals(shapesOf('Noto Sans|400|normal'))).toBe(false)

    expect(isColourFace(withTables('glyf', 'COLR'))).toBe(true)
    expect(isColourFace(withTables('sbix'))).toBe(true)
    expect(isColourFace(withTables('glyf', 'CFF '))).toBe(false)
    expect(isColourFace(FACES['Noto Sans|400|normal']?.() ?? new Uint8Array())).toBe(false)
  })
})

describe('fetchFiles', () => {
  const BYTES: Record<string, Uint8Array> = {
    'text-model.onnx': new TextEncoder().encode('a stand-in model'),
    'text-keys.json': new TextEncoder().encode('["Roboto|400|normal"]\n'),
  }
  const FILES: ReleaseFile[] = Object.entries(BYTES).map(([name, bytes]) => ({
    name,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    size: bytes.length,
  }))

  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  function setUp() {
    const dir = mkdtempSync(join(tmpdir(), 'matcher-files-'))
    dirs.push(dir)
    const asked: string[] = []
    const download = async (file: ReleaseFile) => {
      asked.push(file.name)
      return BYTES[file.name] ?? new Uint8Array()
    }
    return { dir, asked, download }
  }

  it('downloads once, reuses verified cached files, and re-fetches tampered files', async () => {
    const { dir, asked, download } = setUp()
    expect(await fetchFiles({ dir, files: FILES, download })).toEqual({
      fetched: ['text-model.onnx', 'text-keys.json'],
      kept: [],
    })
    expect(await fetchFiles({ dir, files: FILES, download })).toEqual({
      fetched: [],
      kept: ['text-model.onnx', 'text-keys.json'],
    })
    expect(asked).toEqual(['text-model.onnx', 'text-keys.json'])

    writeFileSync(join(dir, 'text-model.onnx'), 'a stand-in modem')
    expect(await fetchFiles({ dir, files: FILES, download })).toEqual({
      fetched: ['text-model.onnx'],
      kept: ['text-keys.json'],
    })
    expect(new Uint8Array(readFileSync(join(dir, 'text-model.onnx')))).toEqual(BYTES['text-model.onnx'])
  })

  it('fails with descriptive errors when offline or when downloaded bytes fail hash verification', async () => {
    const { dir } = setUp()
    const offline = () => Promise.reject(new Error('fetch failed'))
    await expect(fetchFiles({ dir, files: FILES, download: offline })).rejects.toThrow(
      /^Couldn't download text-model\.onnx, a matcher file, from the release matchers-\w+ \(fetch failed\)/,
    )
    const wrong = () => Promise.resolve(new TextEncoder().encode('something else'))
    await expect(fetchFiles({ dir, files: FILES, download: wrong })).rejects.toThrow(
      /^text-model\.onnx as downloaded from the release matchers-\w+ is not the file release\.json lists$/,
    )
  })
})
