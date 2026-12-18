import { describe, expect, it } from 'vitest'

import { FigmaReport } from '@dazbee/schema'

import {
  boxOf,
  colourOf,
  field,
  MAX_FIGMA_DEPTH,
  MAX_FIGMA_NODES,
  num,
  ownMap,
  readFigmaFile,
  record,
  within,
} from './read.ts'
import { newReport } from './report.ts'
import { box, figmaFile, frame, page, rectangle } from './test-figma.ts'

const nested = (depth: number) => {
  let inner: Record<string, unknown> = { id: `n${depth}`, type: 'GROUP', children: [] }
  for (let i = depth - 1; i > 0; i--) inner = { id: `n${i}`, type: 'GROUP', children: [inner] }
  return figmaFile([page('0:1', 'P', [inner as never])])
}

describe('readFigmaFile', () => {
  it('reads documents with parent links, handles junk nodes, and isolates Object.prototype fields', () => {
    const file = readFigmaFile(
      figmaFile([page('0:1', 'P', [frame('1:2', box(0, 0, 100, 100), [rectangle('1:3', box(0, 0, 10, 10))])])]),
    )
    if ('error' in file) throw new Error(file.error)
    const [p] = file.document.children
    expect(file.name).toBe('Spring launch')
    expect(p?.type).toBe('CANVAS')
    expect(p?.children[0]?.children[0]?.id).toBe('1:3')
    expect(p?.children[0]?.children[0]?.parent?.id).toBe('1:2')

    const junk = [null, 4, 'x', [], { id: 7, type: ['FRAME'] }, { id: '1:9', type: 'FRAME', children: 'none' }]
    const messy = readFigmaFile(
      JSON.stringify({
        editorType: 'figma',
        name: 3,
        document: { children: [{ id: '0:1', type: 'CANVAS', children: junk }] },
      }),
    )
    if ('error' in messy) throw new Error(messy.error)
    expect(messy.name).toBe('')
    const kids = messy.document.children[0]?.children ?? []
    expect(kids.map((k) => [k.id, k.type])).toEqual([
      ['', ''],
      ['', ''],
      ['', ''],
      ['', ''],
      ['', ''],
      ['1:9', 'FRAME'],
    ])
    expect(kids[5]?.children).toEqual([])

    const proto = readFigmaFile(
      `{"editorType":"figma","document":{"id":"0:0","type":"DOCUMENT","children":[{"id":"0:1","type":"CANVAS","__proto__":{"polluted":true},"constructor":5,"children":[]}]}}`,
    )
    if ('error' in proto) throw new Error(proto.error)
    const page0 = proto.document.children[0]
    expect(page0 && field(page0.fields, 'constructor')).toBe(5)
    expect(page0 && field(page0.fields, 'toString')).toBeUndefined()
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('refuses invalid JSON, non-design files, excessive depth, and excessive node counts', () => {
    expect(readFigmaFile('not json')).toEqual({ error: 'not-json' })
    expect(readFigmaFile(figmaFile([page('0:1', 'P', [])]).slice(0, 40))).toEqual({ error: 'not-json' })
    expect(readFigmaFile('[]')).toEqual({ error: 'not-design-file' })
    expect(readFigmaFile('null')).toEqual({ error: 'not-design-file' })
    expect(readFigmaFile(figmaFile([], { editorType: 'figjam' }))).toEqual({ error: 'not-design-file' })
    expect(readFigmaFile(figmaFile([], { editorType: undefined }))).toEqual({ error: 'not-design-file' })
    expect(readFigmaFile(JSON.stringify({ editorType: 'figma', document: 'x' }))).toEqual({ error: 'not-design-file' })

    expect('error' in readFigmaFile(nested(MAX_FIGMA_DEPTH - 1))).toBe(false)
    expect(readFigmaFile(nested(MAX_FIGMA_DEPTH))).toEqual({ error: 'too-deep' })

    const many = (n: number) => Array.from({ length: n }, (_, i) => rectangle(`1:${i}`, box(0, 0, 1, 1)))
    expect('error' in readFigmaFile(figmaFile([page('0:1', 'P', many(MAX_FIGMA_NODES - 2))]))).toBe(false)
    expect(readFigmaFile(figmaFile([page('0:1', 'P', many(MAX_FIGMA_NODES - 1))]))).toEqual({ error: 'too-many-nodes' })
  })

  it('validates primitive readers: field, within, num, record, ownMap, colourOf and boxOf', () => {
    expect(field({ a: 1 }, 'a')).toBe(1)
    expect(field({}, 'constructor')).toBeUndefined()
    expect(field({}, '__proto__')).toBeUndefined()
    expect(field([1], '0')).toBeUndefined()
    expect(field(null, 'a')).toBeUndefined()

    expect([within(-2, 0, 1), within(0.5, 0, 1), within(7, 0, 1)]).toEqual([0, 0.5, 1])
    expect([num(2.5), num('2'), num(Number.NaN), num(Infinity)]).toEqual([2.5, undefined, undefined, undefined])
    expect(record({ a: 1 })).toEqual({ a: 1 })
    expect([record([]), record('x'), record(null)]).toEqual([undefined, undefined, undefined])

    const map = ownMap(JSON.parse('{"__proto__":1,"constructor":2,"toString":3,"a":4}'))
    expect([...map.keys()]).toEqual(['__proto__', 'constructor', 'toString', 'a'])
    expect(map.get('hasOwnProperty')).toBeUndefined()
    expect(ownMap('x').size).toBe(0)

    expect(colourOf({ r: 1, g: 0.5, b: 0, a: 0.25 })).toBe('#FF800040')
    expect(colourOf({ r: 0, g: 0, b: 1 })).toBe('#0000FFFF')
    expect(colourOf({ r: 2, g: -1, b: 0, a: 1 })).toBe('#FF0000FF')
    expect(colourOf({ r: 1, g: 'x', b: 0 })).toBeUndefined()
    expect(colourOf('red')).toBeUndefined()

    expect(boxOf({ absoluteBoundingBox: { x: 1, y: 2, width: 3, height: 0 } })).toEqual({
      x: 1,
      y: 2,
      width: 3,
      height: 0,
    })
    expect(boxOf({ absoluteBoundingBox: { x: 1, y: 2, width: -3, height: 4 } })).toBeUndefined()
    expect(boxOf({ absoluteBoundingBox: { x: '1', y: 2, width: 3, height: 4 } })).toBeUndefined()
    expect(boxOf({})).toBeUndefined()
  })
})

describe('newReport', () => {
  const at = (id: string, name = id) => ({ id, name })

  it('tracks lines in order with capped samples, nameless entries, duplicate ids, and valid schema output', () => {
    const report = newReport()
    report.add('slices', at('1:1', 'Slice A'))
    report.add('sections', at('1:2'))
    for (const n of [3, 4, 5, 6]) report.add('slices', at(`1:${n}`))
    report.add('empty-pages')
    report.add('empty-pages', at('0:2', 'Page 2'))
    report.add('unreadable-layers', at('', 'A'))
    report.add('unreadable-layers', at('', 'B'))
    expect(report.report().items).toEqual([
      { line: 'slices', kind: 'left-out', count: 5, nodes: [at('1:1', 'Slice A'), at('1:3'), at('1:4')] },
      { line: 'sections', kind: 'changed', count: 1, nodes: [at('1:2')] },
      { line: 'empty-pages', kind: 'left-out', count: 2, nodes: [at('0:2', 'Page 2')] },
      { line: 'unreadable-layers', kind: 'left-out', count: 2, nodes: [at('', 'A'), at('', 'B')] },
    ])
    expect(FigmaReport.parse(report.report(['Inter']))).toMatchObject({ fonts: ['Inter'] })
  })
})
