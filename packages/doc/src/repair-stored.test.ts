// Structural repair of snapshots, storedDesign journal replay, and readVersion carry-over.
import { describe, expect, it } from 'vitest'

import { type Change, type DesignRecords, type Entry, type Member, parseDesign, SCHEMA_VERSION } from '@dazbee/schema'

import { repair } from './repair.ts'
import { readDesign } from './store.ts'
import { storedDesign } from './stored-design.ts'
import { readVersion } from './stored-version.ts'
import { firstSaved, type Loaded } from './sync/journal.ts'
import { openServer } from './sync/server.ts'
import { linkedDesign } from './test-design.ts'

type Json = Record<string, unknown>

const box = { x: 0, y: 0, width: 10, height: 10 }
const rect = { ...box, shape: { kind: 'rect' } }
const layer = (type: 'group' | 'graphic' | 'text', parentId: string, link: string, index = 'a0'): Json => ({
  type,
  parentId,
  link,
  index,
  name: type,
  props:
    type === 'graphic'
      ? rect
      : type === 'text'
        ? { ...box, text: 'Hi', style: { fontFamily: 'Noto Sans', fontSize: 20, color: '#000000FF' } }
        : box,
})
const frame = (pageId: string, x: number, order: string) => ({
  pageId,
  name: 'Frame',
  width: 1080,
  height: 1080,
  x,
  y: 0,
  fills: [],
  order,
})
const snap = (nodes: Record<string, Json>) => ({
  meta: { designId: 'd1', name: 'Repairs' },
  pages: { p1: { name: 'Page 1', order: 'a0' }, p2: { name: 'Page 2', order: 'a1' } } as Record<string, Json>,
  frames: {
    'p1-sq': frame('p1', 0, 'a0'),
    'p1-story': frame('p1', 1280, 'a1'),
    'p2-sq': frame('p2', 0, 'a0'),
  } as Record<string, Json>,
  nodes,
})

function repaired(s: ReturnType<typeof snap>) {
  const out = repair(s)
  const parsed = parseDesign(out.design)
  expect(parsed.success ? [] : parsed.errors).toEqual([])
  const again = repair(out.design)
  expect([again.repairs, again.leftOut]).toEqual([[], []])
  return { ...out, nodes: out.design.nodes }
}

describe('repair', () => {
  it('preserves valid snapshots unchanged with object identity, and ignores legacy meta.schemaVersion', () => {
    const s = snap({ a: layer('graphic', 'p1-sq', 'a'), b: layer('graphic', 'p1-story', 'a') })
    const out = repair(s)
    expect([out.repairs, out.leftOut]).toEqual([[], []])
    expect(repair({ ...s, nodes: { ...s.nodes } }).design.nodes.a).toBe(out.design.nodes.a)
    const withVer = repaired({ ...s, meta: { ...s.meta, schemaVersion: 99 } as typeof s.meta })
    expect(withVer.design.meta).toStrictEqual(s.meta)
  })

  it('repairs missing pages/indexes/meta, drops orphaned frames/layers/sections/connectors, and blocks __proto__ ids', () => {
    const empty = snap({ page: layer('graphic', 'p1-sq', 'page') })
    empty.pages = {}
    empty.frames['page-2'] = frame('p9', 0, 'a2')
    const outEmpty = repaired(empty)
    expect(outEmpty.design.pages).toEqual({ 'page-3': { name: 'Page 1', order: 'a0' } })
    expect([outEmpty.design.frames, outEmpty.nodes]).toEqual([{}, {}])

    const proto = snap({
      ['__proto__']: layer('graphic', 'constructor', 'a'),
      toString: layer('graphic', 'constructor', 'b'),
    })
    proto.pages = { valueOf: { name: 'Page 1', order: 'a0' }, ['__proto__']: { name: 'Page 2', order: 'a1' } }
    proto.frames = { constructor: frame('valueOf', 0, 'a0'), ['__proto__']: frame('valueOf', 1280, 'a1') }
    const outProto = repair(proto)
    expect(outProto.leftOut.map((l) => [l.part, l.id])).toEqual([
      ['page', '__proto__'],
      ['frame', '__proto__'],
      ['layer', '__proto__'],
    ])
    expect([Object.keys(outProto.design.pages), Object.keys(outProto.design.nodes)]).toEqual([
      ['valueOf'],
      ['toString'],
    ])

    const badMeta = repaired({
      ...snap({ a: layer('graphic', 'p1-sq', 'a') }),
      meta: { designId: '', name: 7 } as never,
    })
    expect(badMeta.design.meta).toEqual({ designId: 'unknown', name: '' })
    const lostIdx = layer('graphic', 'p1-sq', 'a')
    delete lostIdx.index
    expect(repaired(snap({ a: lostIdx })).nodes.a?.index).toBe('a0')
  })

  it('cascades leftOut for schema-invalid pages/frames/layers/sections/connectors while preserving loose refs', () => {
    const wide = layer('group', 'p1-sq', 'wide')
    const s = {
      ...snap({
        a: layer('graphic', 'p1-sq', 'a'),
        wide: { ...wide, props: { ...(wide.props as Json), width: -5 } },
        kid: layer('graphic', 'wide', 'kid'),
        'p1-story': layer('graphic', 'p1-sq', 'twin'),
      }),
      sections: {
        secOk: { pageId: 'p1', title: 'Ads', order: 'a0' },
        bad: { pageId: 'p1', title: ' ', order: 'a1' },
        lost: { pageId: 'p9', title: 'Lost', order: 'a2' },
      },
      connectors: {
        connOk: { pageId: 'p1', from: 'p1-sq', to: 'gone', order: 'a0' },
        lost: { pageId: 'p9', from: 'a', to: 'b', order: 'a1' },
      },
    }
    const out = repaired(s)
    expect([Object.keys(out.nodes), Object.keys(out.design.sections), Object.keys(out.design.connectors)]).toEqual([
      ['a'],
      ['secOk'],
      ['connOk'],
    ])
    expect(out.leftOut.map((l) => l.id)).toEqual(expect.arrayContaining(['wide', 'kid', 'p1-story', 'bad']))
  })

  it('breaks cycles with fresh non-colliding links, drops cycles with no frames, re-parents invalid parents, and dedups frame links', () => {
    const cyc = repaired(
      snap({
        g1: layer('group', 'g2', 'L'),
        g2: layer('group', 'g1', 'g2'),
        kid: layer('graphic', 'g2', 'kid'),
        'p2-g1': layer('group', 'p2-sq', 'L'),
        other: layer('graphic', 'p1-story', 'g2'),
      }),
    )
    expect([cyc.nodes.g1?.parentId, cyc.nodes.g1?.link, cyc.nodes.g2?.link]).toEqual(['p1-sq', 'g1', 'g2-2'])

    const noFrames = snap({ g1: layer('group', 'g2', 'g1'), g2: layer('group', 'g1', 'g2') })
    noFrames.frames = {}
    expect(repaired(noFrames).nodes).toEqual({})

    const invalidParent = repaired(snap({ pic: layer('graphic', 'p1-story', 'pic'), t: layer('text', 'pic', 't') }))
    expect(invalidParent.nodes.t?.parentId).toBe('p1-story')

    const dupLinks = repaired(
      snap({
        a: layer('graphic', 'p1-sq', 'L', 'a0'),
        b: layer('graphic', 'p1-sq', 'L', 'a1'),
        holdsB: layer('graphic', 'p1-sq', 'b', 'a2'),
        d: layer('graphic', 'p1-story', 'L', 'a0'),
      }),
    )
    expect([dupLinks.nodes.a?.link, dupLinks.nodes.b?.link, dupLinks.nodes.d?.link]).toEqual(['L', 'b-2', 'L'])
  })
})

describe('storedDesign & readVersion', () => {
  const ANN: Member = { userId: 'ann', workspaceId: 'w1' }
  const rename = (id: string, to: string): Change => ({ op: 'set', value: { part: 'layer', id, key: 'name' }, to })
  const accepted = (entry: number, seq: number, changes: Change[]): Entry => ({
    entry,
    kind: 'accepted',
    member: ANN,
    changeSet: { seq, author: 1, changeSetId: seq, changes },
    bytes: 50,
  })

  it('replays journal stopping at the exact dead-tail entry as the server, and stays backward-compat without sections', () => {
    const saved = firstSaved(linkedDesign() as unknown as DesignRecords, 's0')
    const loaded: Loaded = {
      saved,
      journal: [
        { entry: 1, kind: 'issued', tabId: 1, member: ANN, secretHash: 'h', at: 0, dropped: [] },
        accepted(2, 1, [rename('badge', 'Stored')]),
        accepted(3, 2, [rename('no-such-layer', 'Never')]),
      ],
      lastEntry: 3,
    }
    const server = openServer(structuredClone(loaded), { hashSecret: (s) => s })
    const read = storedDesign(loaded)
    expect([read.entry, read.seq, read.leftOut]).toEqual([2, server.seq(), []])
    expect(read.design).toEqual(readDesign({ snapshot: () => server.state().toRecords() }))
    expect([read.design.sections, read.design.connectors]).toEqual([{}, {}])
    expect(Object.keys(server.save().state)).toEqual(['meta', 'pages', 'frames', 'nodes'])
  })

  it('reads versions with carry-over of legacy letterSpacing and skips invalid layers with leftOut', () => {
    const records = linkedDesign() as unknown as DesignRecords
    expect(readVersion(records, SCHEMA_VERSION).leftOut).toEqual([])

    const legacy = structuredClone(records)
    ;(legacy.nodes.title as { props: { style: Record<string, unknown> } }).props.style.letterSpacing = 1.5
    const carried = readVersion(legacy, 9)
    expect(carried.leftOut).toEqual([])
    expect(carried.design.nodes.title).toMatchObject({
      props: { style: { letterSpacing: { unit: 'px', value: 1.5 } } },
    })

    const broken = structuredClone(records)
    ;(broken.nodes.badge as { props: Record<string, unknown> }).props.x = 'left'
    const partial = readVersion(broken, 1)
    expect([partial.design.nodes.badge, Boolean(partial.design.nodes.title)]).toEqual([undefined, true])
    expect(partial.leftOut).toMatchObject([{ part: 'layer', id: 'badge' }])
  })
})
