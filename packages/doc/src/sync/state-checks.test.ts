// DesignState overlay/bindings/placements and sync change-set cap & structure validation.
import { describe, expect, it } from 'vitest'

import { type Change, type DesignRecords, parseDesign, SYNC_LIMITS, type Target } from '@dazbee/schema'

import { sameValue } from '../same-value.ts'
import { kindsDesign, linkedDesign, sectionedDesign, testDesign } from '../test-design.ts'
import { seeded } from '../test-walk.ts'
import type { Rec } from './changes.ts'
import { bytesWritten, capIssue, changeSetIssue, designBytes, designSizeOf, sizeOf, utf8Length } from './checks.ts'
import { ChangeRejected, DesignState } from './state.ts'

const nameOf = (id: string): Target => ({ part: 'layer', id, key: 'name' })
const parentOf = (id: string): Target => ({ part: 'layer', id, key: 'parentId' })
const textOf = (id: string): Target => ({ part: 'layer', id, key: 'props', prop: 'text' })
const bindingOf = (id: string, prop: string): Target => ({ part: 'layer', id, key: 'bindings', prop })
const records = (design: unknown) => design as DesignRecords

const group = (link: string, parentId: string) => ({
  type: 'group',
  parentId,
  link,
  index: 'a5',
  name: 'G',
  props: { x: 0, y: 0, width: 10, height: 10 },
})

function applied(design: DesignRecords, changes: Change[]) {
  const before = DesignState.fromRecords(design)
  const after = before.overlay(true)
  const written = new Set<string>()
  for (const change of changes) for (const key of after.apply(change, 'strict')) written.add(key)
  return { before, after, written }
}

function issueOf(...changes: Change[]) {
  const { before, after, written } = applied(records(linkedDesign()), changes)
  return changeSetIssue(after, before, written)
}

describe('DesignState', () => {
  it('round-trips records, writes text+runs atomically, and manages per-property & whole bindings with copy-on-write overlays', () => {
    const s = DesignState.fromRecords(testDesign())
    expect(parseDesign(s.toRecords()).success).toBe(true)

    s.apply({ op: 'set', value: textOf('headline'), to: { text: 'Hi' } }, 'strict')
    const props = s.get('layer', 'headline')?.props as Record<string, unknown>
    expect([props.text, Object.hasOwn(props, 'runs')]).toEqual(['Hi', false])

    const setB = (prop: string, to?: string): Change => ({
      op: 'set',
      value: bindingOf('headline', prop),
      ...(to === undefined ? {} : { to }),
    })
    s.apply(setB('textColor', 'brand:ink'), 'strict')
    s.apply(setB('fontFamily', 'brand:heading'), 'strict')
    const before = s.get('layer', 'headline')?.bindings
    const owning = s.overlay(true)
    owning.apply(setB('fontFamily', 'brand:body'), 'strict')
    const copy = owning.get('layer', 'headline')?.bindings
    owning.apply(setB('textColor'), 'strict')
    expect(owning.get('layer', 'headline')?.bindings).toBe(copy)
    expect([copy, before]).toEqual([
      { fontFamily: 'brand:body' },
      { textColor: 'brand:ink', fontFamily: 'brand:heading' },
    ])
    owning.commit()
    s.apply(setB('fontFamily'), 'strict')
    expect(Object.hasOwn(s.get('layer', 'headline') as object, 'bindings')).toBe(false)

    // Rejects unknown bindings, prototype keys, and invalid writes in strict mode (no-op in lenient).
    const bad: Change[] = [
      setB('constructor', 'brand:ink'),
      { op: 'set', value: { part: 'layer', id: 'box', key: '__proto__' }, to: {} },
      { op: 'set', value: nameOf('nothing'), to: 'x' },
      { op: 'create', part: 'layer', id: 'sq', record: {} },
    ]
    for (const c of bad) {
      expect(() => s.apply(c, 'strict')).toThrow(ChangeRejected)
      expect(s.apply(c, 'lenient')).toEqual([])
    }
  })

  it('cascades page deletes, tracks holder/link indexes, isolates overlays until commit, and tracks C46 placements', () => {
    const base = DesignState.fromRecords(linkedDesign())
    const over = base.overlay(true)
    over.apply({ op: 'set', value: parentOf('badge'), to: 'grp' }, 'strict')
    over.apply({ op: 'set', value: { part: 'layer', id: 'badge', key: 'link' }, to: 'bg' }, 'strict')
    expect([...over.childrenOf('grp')]).toContain('badge')
    expect(base.childrenOf('grp').has('badge')).toBe(false)
    over.commit({ seq: 1, author: 7 })
    expect(base.placements()).toEqual({ badge: { seq: 1, author: 7 } })
    expect([...base.linkHolders('bg')]).toContain('badge')

    const del = base.overlay(true)
    del.apply({ op: 'delete', part: 'page', id: 'p1' }, 'strict')
    del.commit({ seq: 2, author: 8 })
    expect([base.ids('frame'), base.ids('layer'), base.placedAt('badge')]).toEqual([['far'], ['far-bg'], undefined])
  })
})

describe('capIssue & changeSetIssue', () => {
  it('enforces per-part and per-change-set caps', () => {
    const layers = (n: number): Change[] =>
      Array.from({ length: n }, (_, i) => ({ op: 'set', value: { part: 'layer', id: `l${i}`, key: 'name' }, to: 'x' }))
    expect(capIssue(layers(SYNC_LIMITS.designLayers))).toBeUndefined()
    expect(capIssue(layers(SYNC_LIMITS.designLayers + 1))).toMatchObject({ reason: 'tooManyChanges' })
    const secs: Change[] = Array.from({ length: SYNC_LIMITS.designSections + 1 }, (_, i) => ({
      op: 'delete',
      part: 'section',
      id: `s${i}`,
    }))
    expect(capIssue(secs)?.words).toBe('1001 sections, past 1000')
    const many: Change[] = Array.from({ length: SYNC_LIMITS.changeSetChanges + 1 }, () => ({
      op: 'set',
      value: { part: 'meta', id: 'meta', key: 'name' },
      to: 'x',
    }))
    expect(capIssue(many)).toMatchObject({ reason: 'tooManyChanges' })
  })

  it('rejects cycles, last-page deletion, invalid schema/unknown/__proto__/deep values, bad parents, and duplicate frame links', () => {
    // Midway-cycle swap is allowed; final cycle is rejected.
    expect(
      issueOf(
        { op: 'create', part: 'layer', id: 'g2', record: group('g2', 'grp') },
        { op: 'set', value: parentOf('g2'), to: 'sq' },
        { op: 'set', value: parentOf('grp'), to: 'g2' },
      ),
    ).toBeUndefined()
    expect(issueOf({ op: 'set', value: parentOf('grp'), to: 'grp' })).toMatchObject({ reason: 'structure' })
    expect(issueOf({ op: 'delete', part: 'page', id: 'p1' }, { op: 'delete', part: 'page', id: 'p2' })?.words).toBe(
      'pages: a design needs a page',
    )

    expect(
      issueOf({ op: 'set', value: { part: 'layer', id: 'badge', key: 'props', prop: 'opacity' }, to: 3 })?.reason,
    ).toBe('invalidRecord')
    const protoRec = JSON.parse(`{"__proto__": {"x": 1}, ${JSON.stringify(group('x', 'sq')).slice(1)}`) as Rec
    expect(issueOf({ op: 'create', part: 'layer', id: 'x', record: protoRec })?.words).toBe(
      'layer "x": no place for "__proto__"',
    )
    let deep: unknown = 1
    for (let i = 0; i < 10_000; i++) deep = [deep]
    expect(issueOf({ op: 'create', part: 'layer', id: 'x', record: { ...group('x', 'sq'), name: deep } })?.reason).toBe(
      'invalidRecord',
    )

    expect(issueOf({ op: 'set', value: parentOf('badge'), to: 'bg' })?.reason).toBe('structure')
    expect(issueOf({ op: 'set', value: parentOf('story-grp'), to: 'sq' })?.words).toMatch(/holds link "grp" twice/)
    expect(issueOf({ op: 'set', value: { part: 'frame', id: 'sq', key: 'pageId' }, to: 'p9' })?.words).toBe(
      'frames.sq.pageId: no page "p9"',
    )

    // Loose section/connector refs are allowed; bad pageId is rejected.
    const { before, after, written } = applied(records(sectionedDesign()), [
      { op: 'delete', part: 'section', id: 'ads' },
    ])
    expect(changeSetIssue(after, before, written)).toBeUndefined()
  })

  it('agrees with parseDesign/checkStructure across 80 random change sets (I1)', () => {
    const designs = [testDesign, linkedDesign, kindsDesign] as const
    let rejected = 0
    for (let seed = 1; seed <= 80; seed++) {
      const random = seeded(seed)
      const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)] as T
      const make = designs[seed % designs.length]
      if (!make) throw new Error('missing design factory')
      const design = records(make())
      const ls = Object.keys(design.nodes)
      const fs = Object.keys(design.frames)
      const ps = Object.keys(design.pages)
      const links = Object.values(design.nodes).map((n) => (n as { link: string }).link)
      const holders = [...ls, ...fs, ...ps, 'nowhere']
      const rawChanges: Change[] = []
      for (let i = 0; i < 1 + Math.floor(random() * 3); i++) {
        const r = random()
        if (r < 0.25) rawChanges.push({ op: 'set', value: parentOf(pick(ls)), to: pick(holders) })
        else if (r < 0.45)
          rawChanges.push({ op: 'set', value: { part: 'layer', id: pick(ls), key: 'link' }, to: pick(links) })
        else if (r < 0.6) rawChanges.push({ op: 'delete', part: 'page', id: pick(ps) })
        else if (r < 0.75) rawChanges.push({ op: 'delete', part: 'layer', id: pick(ls) })
        else if (r < 0.85) rawChanges.push({ op: 'set', value: { part: 'layer', id: pick(ls), key: 'index' }, to: 7 })
        else rawChanges.push({ op: 'set', value: nameOf(pick(ls)), to: 'n' })
      }
      const probe = DesignState.fromRecords(design).overlay()
      const validChanges = rawChanges.filter((c) => probe.apply(c, 'lenient').length > 0 || c.op === 'delete')
      const { before, after, written } = applied(design, validChanges)
      const issue = changeSetIssue(after, before, written)
      const parsed = parseDesign(after.toRecords())
      if (issue) rejected++
      expect(issue === undefined, `seed ${seed}`).toBe(parsed.success)
    }
    expect(rejected).toBeGreaterThan(10)
    expect(80 - rejected).toBeGreaterThan(5)
  })
})

describe('designBytes, designSizeOf & utf8Length', () => {
  it('tracks incremental byte deltas, part counts, and UTF-8 byte lengths', () => {
    const { before, after, written } = applied(records(linkedDesign()), [
      { op: 'set', value: nameOf('title'), to: 'é'.repeat(50) },
      { op: 'delete', part: 'layer', id: 'grp' },
      { op: 'create', part: 'layer', id: 'g2', record: group('g2', 'sq') },
    ])
    expect(designBytes(before) + bytesWritten(after, before, written)).toBe(designBytes(after))
    expect(sizeOf('layer', { a: 1 }, 'x')).toBe('"x":{"a":1},'.length)
    expect(utf8Length('aé€😀')).toBe(10)

    const sec = records(sectionedDesign())
    expect(designSizeOf(DesignState.fromRecords(sec).toRecords())).toMatchObject({ sections: 3, connectors: 2 })
    expect(sameValue(before.toRecords(), linkedDesign())).toBe(true)
  })
})
