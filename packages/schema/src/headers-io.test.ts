import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { FIGMA_REPORT_LINES, FigmaImport, FigmaReport } from './figma-import.ts'
import { imageFits, readImageHeader } from './image-header.ts'
import { deepFreeze, isRecord } from './json.ts'
import { readMediaHeader } from './media-header.ts'
import { serverSettings, serverText } from './server-settings.ts'
import { cleanNote, designRecords, readTabVersion, SYNC_CLOSE, TabMessage } from './sync.ts'

const pngBytes = (width: number, height: number) => {
  const bytes = new Uint8Array(33)
  const view = new DataView(bytes.buffer)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  view.setUint32(8, 13)
  bytes.set(
    [...'IHDR'].map((c) => c.charCodeAt(0)),
    12,
  )
  view.setUint32(16, width)
  view.setUint32(20, height)
  bytes.set([8, 6, 0, 0, 0], 24)
  return bytes
}

function wavBytes(sampleRate: number, numSamples: number): Uint8Array {
  const channels = 2
  const bits = 16
  const byteRate = (sampleRate * channels * bits) / 8
  const dataSize = numSamples * channels * (bits / 8)
  const buf = new Uint8Array(44 + dataSize)
  const view = new DataView(buf.buffer)
  const writeAscii = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) buf[at + i] = s.charCodeAt(i)
  }
  writeAscii(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeAscii(8, 'WAVE')
  writeAscii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, byteRate, true)
  view.setUint16(32, (channels * bits) / 8, true)
  view.setUint16(34, bits, true)
  writeAscii(36, 'data')
  view.setUint32(40, dataSize, true)
  return buf
}

describe('binary image & media header sniffing', () => {
  it('reads PNG, JPEG, and WebP (VP8X/VP8L) headers, rejects non-images/bad sizes, and enforces imageFits limits', () => {
    expect(readImageHeader(pngBytes(37, 12))).toEqual({ contentType: 'image/png', width: 37, height: 12 })
    const jpeg = new Uint8Array(readFileSync(join(import.meta.dirname, '../../../tests/pixels/assets/sneaker.jpg')))
    expect(readImageHeader(jpeg)).toMatchObject({
      contentType: 'image/jpeg',
      width: expect.any(Number),
      height: expect.any(Number),
    })

    const riff = (chunkName: string, body: number[]) =>
      new Uint8Array([
        ...Buffer.from('RIFF'),
        0,
        0,
        0,
        0,
        ...Buffer.from('WEBP'),
        ...Buffer.from(chunkName),
        0,
        0,
        0,
        0,
        ...body,
        ...new Array(20).fill(0),
      ])
    expect(readImageHeader(riff('VP8X', [0, 0, 0, 0, 99, 0, 0, 49, 0, 0]))).toEqual({
      contentType: 'image/webp',
      width: 100,
      height: 50,
    })
    const bits = (300 - 1) | ((200 - 1) << 14)
    expect(
      readImageHeader(riff('VP8L', [0x2f, bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, (bits >> 24) & 0xff])),
    ).toEqual({ contentType: 'image/webp', width: 300, height: 200 })

    expect(readImageHeader(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
    expect(readImageHeader(new Uint8Array([0xff, 0xd8, 0x00]))).toBeNull()
    expect(readImageHeader(pngBytes(0, 1))).toBeNull()

    expect(readImageHeader(pngBytes(20_000, 1))).toEqual({ contentType: 'image/png', width: 20_000, height: 1 })
    expect([
      imageFits({ width: 16_384, height: 6_103 }),
      imageFits({ width: 16_385, height: 1 }),
      imageFits({ width: 10_000, height: 10_000 }),
      imageFits({ width: 10_000, height: 10_001 }),
    ]).toEqual([true, false, true, false])
  })

  it('sniffs video/audio binary headers (MP4, MOV, M4A, WebM, WAV, OGG, MP3, AAC) and rejects filler/unknown bytes', () => {
    const ftyp = (brand: number[], extra: number[] = []) =>
      new Uint8Array([0, 0, 0, 16 + extra.length, 0x66, 0x74, 0x79, 0x70, ...brand, 0, 0, 0, 0, ...extra])
    expect(readMediaHeader(ftyp([0x69, 0x73, 0x6f, 0x6d]))).toMatchObject({
      contentType: 'video/mp4',
      mediaKind: 'video',
    })
    expect(readMediaHeader(ftyp([0x71, 0x74, 0x20, 0x20]))).toMatchObject({
      contentType: 'video/quicktime',
      mediaKind: 'video',
    })
    expect(readMediaHeader(ftyp([0x4d, 0x34, 0x41, 0x20]))).toMatchObject({
      contentType: 'audio/mp4',
      mediaKind: 'audio',
    })
    expect(
      readMediaHeader(ftyp([0x69, 0x73, 0x6f, 0x6d], [0x69, 0x73, 0x6f, 0x6d, 0x4d, 0x34, 0x41, 0x20])),
    ).toMatchObject({
      contentType: 'audio/mp4',
      mediaKind: 'audio',
    })
    expect(readMediaHeader(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]))).toMatchObject({
      contentType: 'video/webm',
      mediaKind: 'video',
    })
    expect(readMediaHeader(wavBytes(44100, 44100))).toEqual({
      contentType: 'audio/wav',
      mediaKind: 'audio',
      width: 0,
      height: 0,
      durationMs: 1000,
    })
    expect(readMediaHeader(new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0]))).toMatchObject({
      contentType: 'audio/ogg',
      mediaKind: 'audio',
    })
    expect(readMediaHeader(new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0]))).toMatchObject({
      contentType: 'audio/mpeg',
      mediaKind: 'audio',
    })
    expect(readMediaHeader(new Uint8Array([0xff, 0xfb, 0x90, 0x00]))).toMatchObject({
      contentType: 'audio/mpeg',
      mediaKind: 'audio',
    })
    expect(readMediaHeader(new Uint8Array([0xff, 0xf1, 0x50, 0x80]))).toMatchObject({
      contentType: 'audio/aac',
      mediaKind: 'audio',
    })
    expect(readMediaHeader(new Uint8Array([0x00, 0x01, 0x02, 0x03]))).toBeNull()
    expect(readMediaHeader(new Uint8Array([0xff, 0xff, 0xff, 0xff]))).toBeNull()
  })
})

describe('figma-import', () => {
  const rect = {
    type: 'graphic' as const,
    parentId: 'frame',
    link: 'r0',
    index: 'a0',
    name: 'Rect',
    props: { x: 0, y: 0, width: 10, height: 10, shape: { kind: 'rect' as const } },
  }
  const frame = (overrides: object = {}) => ({
    name: 'Card',
    figmaId: '1:2',
    x: 0,
    y: 0,
    width: 400,
    height: 300,
    fills: [],
    layers: { nodes: { '1-3': rect }, roots: ['1-3'] },
    figmaIds: { '1-3': '1:3' },
    ...overrides,
  })
  const imported = (overrides: object = {}) => ({
    name: 'File',
    target: 'pages',
    pages: [{ name: 'Page 1', figmaId: '0:1', frames: [frame()] }],
    report: { fonts: [], items: [] },
    ...overrides,
  })

  it('validates FigmaReport line kinds and 3-node cap', () => {
    for (const kind of Object.values(FIGMA_REPORT_LINES)) expect(['left-out', 'changed']).toContain(kind)
    const item = { line: 'slices', kind: 'left-out', count: 4, nodes: [{ id: '1:9', name: 'Slice' }] }
    expect(FigmaReport.parse({ fonts: ['Inter'], items: [item] }).items).toEqual([item])
    expect(
      FigmaReport.safeParse({
        fonts: [],
        items: [{ ...item, nodes: [1, 2, 3, 4].map((n) => ({ id: `1:${n}`, name: 'S' })) }],
      }).success,
    ).toBe(false)
    expect(FigmaReport.safeParse({ fonts: [], items: [{ ...item, kind: 'changed', nodes: [] }] }).success).toBe(false)
  })

  it('validates FigmaImport structure, frame size/name rules, shown-page cardinality, and figmaIds ownership', () => {
    expect(FigmaImport.parse(imported()).pages[0]?.frames[0]?.layers?.nodes['1-3']?.props.rotation).toBe(0)
    expect(
      FigmaImport.safeParse(
        imported({ pages: [{ name: 'P', figmaId: '0:1', frames: [frame({ layers: null, figmaIds: {} })] }] }),
      ).success,
    ).toBe(true)

    const page = { name: 'P', figmaId: '0:1', frames: [frame()] }
    expect(FigmaImport.safeParse(imported({ target: 'shown-page', pages: [page] })).success).toBe(true)
    expect(FigmaImport.safeParse(imported({ target: 'shown-page', pages: [page, page] })).success).toBe(false)
    expect(FigmaImport.safeParse(imported({ pages: [] })).success).toBe(false)
    expect(FigmaImport.safeParse(imported({ pages: [{ name: 'P', figmaId: '0:1', frames: [] }] })).success).toBe(false)

    for (const bad of [
      { width: 20 },
      { width: 8001 },
      { width: 400.5 },
      { width: 4000, height: 300 },
      { name: '  ' },
    ]) {
      expect(
        FigmaImport.safeParse(imported({ pages: [{ name: 'P', figmaId: '0:1', frames: [frame(bad)] }] })).success,
      ).toBe(false)
    }
    expect(
      FigmaImport.safeParse(
        imported({
          pages: [{ name: 'P', figmaId: '0:1', frames: [frame({ figmaIds: { '1-3': '1:3', '9-9': '9:9' } })] }],
        }),
      ).success,
    ).toBe(false)
  })
})

describe('sync, json & server-settings', () => {
  it('enforces SYNC_CLOSE code range, TabMessage restore mark rules, readTabVersion, cleanNote, and designRecords', () => {
    const codes = Object.values(SYNC_CLOSE)
    expect(new Set(codes).size).toBe(codes.length)
    for (const code of codes) expect(code >= 4000 && code <= 4999).toBe(true)

    const mark = { versionId: 'v1', kind: 'named', name: 'Sent', takenAt: '2026-11-16T14:30:00.000Z' }
    const msg = (kind: string) => ({ type: 'changes', id: 1, base: 0, kind, changes: [], restore: mark })
    expect(TabMessage.safeParse(msg('edit')).success).toBe(true)
    for (const kind of ['undo', 'redo', 'followUp']) expect(TabMessage.safeParse(msg(kind)).success).toBe(false)

    expect([readTabVersion('1'), readTabVersion('12')]).toEqual([1, 12])
    for (const bad of [null, '', '0', '-1', '1.5', '01', '1e3', ' 1', '99999999999999999999'])
      expect(readTabVersion(bad)).toBeNull()

    expect(cleanNote('  Writing\tthe\nheadline \u0007 ')).toBe('Writing the headline')
    expect(cleanNote('\u202Eenilwen\u202C \u2067كتابة\u2069')).toBe('enilwen كتابة')
    expect(cleanNote('👨‍👩‍👧 family')).toBe('👨‍👩‍👧 family')

    const base = { meta: { designId: 'd', name: 'D' }, pages: { p1: {} }, frames: {}, nodes: {} }
    expect(Object.keys(designRecords({ ...base, sections: {}, connectors: {} }))).toEqual([
      'meta',
      'pages',
      'frames',
      'nodes',
    ])
    const sections = { s1: { pageId: 'p1', title: 'S', order: 'a0' } }
    expect(designRecords({ ...base, sections, connectors: {} })).toEqual({ ...base, sections })
  })

  it('checks isRecord and recursive deepFreeze stopping at already-frozen objects', () => {
    expect([isRecord({}), isRecord({ a: 1 }), isRecord([]), isRecord(null), isRecord('a')]).toEqual([
      true,
      true,
      false,
      false,
      false,
    ])
    const value = { a: { b: [{ c: 1 }] } }
    expect(deepFreeze(value)).toBe(value)
    expect([Object.isFrozen(value), Object.isFrozen(value.a), Object.isFrozen(value.a.b[0])]).toEqual([
      true,
      true,
      true,
    ])
    expect([deepFreeze(1), deepFreeze(null), deepFreeze('a')]).toEqual([1, null, 'a'])
    const inner = { c: 1 }
    deepFreeze(Object.freeze({ inner }))
    expect(Object.isFrozen(inner)).toBe(false)
  })

  it('parses serverSettings within bounds, defaults on empty, throws naming invalid vars, and trims serverText', () => {
    const defs = {
      tabs: { name: 'TEST_TABS', value: 30, least: 1, most: 1000 },
      waiting: { name: 'TEST_WAITING', value: 8, least: 0, most: 100 },
    }
    expect(serverSettings({}, defs)).toEqual({ tabs: 30, waiting: 8 })
    expect(serverSettings({ TEST_TABS: '', TEST_WAITING: '  ' }, defs)).toEqual({ tabs: 30, waiting: 8 })
    expect(serverSettings({ TEST_TABS: ' 1000 ', TEST_WAITING: '0' }, defs)).toEqual({ tabs: 1000, waiting: 0 })
    for (const bad of ['0', '-1', '1.5', '1e3', '0x10', 'ten', '1001'])
      expect(() => serverSettings({ TEST_TABS: bad }, defs)).toThrow(
        `TEST_TABS must be a whole number from 1 to 1000, not “${bad}”`,
      )
    expect([
      serverText({ TEST_KEY: ' abc-123 ' }, 'TEST_KEY'),
      serverText({}, 'TEST_KEY'),
      serverText({ TEST_KEY: '   ' }, 'TEST_KEY'),
    ]).toEqual(['abc-123', null, null])
  })
})
