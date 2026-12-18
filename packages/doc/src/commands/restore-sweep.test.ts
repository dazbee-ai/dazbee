// Version restore safety (design.restore) and full command-registry sweep (invariants, refusals, rollback, undo/redo).
import { isDeepStrictEqual } from 'node:util'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { type Design, type DesignInput, parseDesign, type RestoreMark } from '@dazbee/schema'

import { CommandFault, openSession, type Session } from '../session.ts'
import { type DesignStore, readDesign } from '../store.ts'
import { animatedDesign } from '../test-animation-inputs.ts'
import { type Case, casesOf, COMMAND_INPUTS, sweepWorld, type World } from '../test-commands.ts'
import { kindsDesign, linkedDesign, sectionedDesign, shapesDesign, testDesign } from '../test-design.ts'
import { brokenDocument, brokenInvariants, tiedIndexes } from '../test-invariants.ts'
import { forkTestStore, openTestStore, twoTabs } from '../test-store.ts'
import { variantsDesign } from '../test-variants-inputs.ts'
import { seeded } from '../test-walk.ts'
import { CommandError, defineCommand } from './define.ts'
import { COMMANDS } from './index.ts'

const MARK: RestoreMark = {
  versionId: 'v1',
  kind: 'named',
  name: 'Sent to client',
  takenAt: '2026-11-16T14:30:00.000Z',
}

const markThenThrow = defineCommand({
  name: 'test.markThenThrow',
  description: 'Marks its step as a restore, then throws.',
  step: 'restore',
  input: z.strictObject({}),
  apply: ({ w }) => {
    w.markRestore(MARK)
    throw new Error('a bug after the mark')
  },
})

function parsed(input: DesignInput): Design {
  const result = parseDesign(input)
  if (!result.success) throw new Error(result.errors.join('\n'))
  return result.design
}

function olderTest(): Design {
  const design = parsed(testDesign())
  const nodes = { ...design.nodes }
  delete nodes['banner-box']
  const headline = nodes.headline
  const box = nodes.box
  if (headline?.type !== 'text' || box?.type !== 'graphic') throw new Error('the test design changed')
  return {
    ...design,
    meta: { designId: 'elsewhere', name: 'Another name' },
    pages: { ...design.pages, p1: { name: 'First', order: 'a0' }, p2: { name: 'Second', order: 'a1' } },
    frames: {
      ...design.frames,
      banner: {
        ...(design.frames.banner as Design['frames'][string]),
        name: 'Old banner',
        guides: [{ axis: 'x', at: 4 }],
      },
      story: { pageId: 'p2', name: 'Story', width: 1080, height: 1920, x: 0, y: 0, fills: [], order: 'a0' },
    },
    nodes: {
      ...nodes,
      headline: {
        ...headline,
        parentId: 'banner',
        link: 'old-headline',
        index: 'a2',
        props: { ...headline.props, text: 'Old words', runs: [] },
      },
      box: { ...box, name: 'Old box', props: { ...box.props, x: 5, opacity: 0.5 } },
      'story-box': { ...box, parentId: 'story', link: 'story-box', index: 'a0' },
    },
  }
}

describe('design.restore', () => {
  it.each([
    ['another design whose ids are all new', () => parsed(shapesDesign())],
    ['an older state sharing ids', olderTest],
  ])('restores pages, frames and layers from %s while keeping meta, in one synced undo step', (_, version) => {
    const { a, tabA, tabB, b } = twoTabs()
    const before = readDesign(a)
    tabA.run('design.restore', { design: version(), mark: MARK })

    const after = { ...parsed(version()), meta: before.meta }
    expect(readDesign(a)).toEqual(after)
    expect(readDesign(b)).toEqual(after)
    expect(tabA.undoName()).toBe('restore')
    tabA.undo()
    expect(readDesign(a)).toEqual(before)
    expect(readDesign(b)).toEqual(before)
    expect(tabA.canUndo()).toBe(false)
    tabA.redo()
    expect(readDesign(a)).toEqual(after)
    expect(tabB.canUndo()).toBe(false)
  })

  it('restores sections and connectors, notifies other tabs only on restore (not undo/redo/no-op), and refuses clashes', () => {
    const { a, b, tabA } = twoTabs(sectionedDesign())
    const before = readDesign(a)
    tabA.run('section.delete', { sectionId: 'ads' })
    tabA.run('section.add', { pageId: 'p1', id: 'added', frameIds: ['tall'] })
    tabA.run('connector.add', { pageId: 'p1', from: 'other', to: 'added' })

    tabA.run('design.restore', { design: before, mark: MARK })
    expect(readDesign(a)).toEqual(before)
    expect(readDesign(b)).toEqual(before)
    expect(b.takeNotices()).toEqual([{ kind: 'restored', by: 'local', mark: MARK }])
    expect(a.takeNotices()).toEqual([])

    tabA.undo()
    tabA.redo()
    expect(b.takeNotices()).toEqual([])

    // Restoring the current state is a no-op with no mark or undo step.
    const tabs = twoTabs()
    tabs.tabA.run('design.restore', { design: readDesign(tabs.a), mark: MARK })
    expect(tabs.tabA.canUndo()).toBe(false)
    expect(tabs.b.takeNotices()).toEqual([])

    // Clashing id kind or layer type is refused before writing.
    const version = olderTest()
    const asPage = { ...version, pages: { ...version.pages, sq: { name: 'Clash', order: 'a5' } } }
    const box = version.nodes.box
    if (box?.type !== 'graphic') throw new Error('expected graphic')
    const retyped = {
      ...version,
      nodes: { ...version.nodes, box: { ...box, type: 'group', props: { x: 0, y: 0, width: 10, height: 10 } } },
    }
    expect(() => tabs.tabA.run('design.restore', { design: asPage, mark: MARK })).toThrow(/page "sq" is a frame/)
    expect(() => tabs.tabA.run('design.restore', { design: retyped as unknown as Design, mark: MARK })).toThrow(
      /layer "box" is a group, the design's a graphic/,
    )
    expect(tabs.tabA.canUndo()).toBe(false)
  })

  it('undoes a deleted linked copy with its link intact, or a fresh link if its original frame was concurrently deleted', () => {
    const moveHeadline = (before: Design): Design => {
      const nodes = Object.fromEntries(Object.entries(before.nodes).filter(([id]) => id !== 'banner-headline'))
      return { ...before, nodes: { ...nodes, headline: { ...before.nodes.headline, parentId: 'banner' } } } as Design
    }
    const clean = twoTabs()
    const beforeClean = readDesign(clean.a)
    clean.tabA.run('design.restore', { design: moveHeadline(beforeClean), mark: MARK })
    clean.tabA.undo()
    expect(readDesign(clean.a)).toEqual(beforeClean)
    expect(readDesign(clean.b)).toEqual(beforeClean)

    const raced = twoTabs()
    raced.tabA.run('design.restore', { design: moveHeadline(readDesign(raced.a)), mark: MARK })
    raced.tabB.run('frame.delete', { frameId: 'sq' })
    raced.sync()
    raced.tabA.undo()
    const copy = readDesign(raced.a).nodes['banner-headline']
    expect(copy?.parentId).toBe('banner')
    expect(copy?.link).not.toBe('headline')
  })

  describe('faulting after its mark', () => {
    const registry = COMMANDS as Record<string, unknown>
    beforeAll(() => {
      registry['test.markThenThrow'] = markThenThrow
    })
    afterAll(() => {
      Reflect.deleteProperty(registry, 'test.markThenThrow')
    })

    it('leaves no stale restore mark for the next step', () => {
      const { b, tabA } = twoTabs()
      expect(() => tabA.run('test.markThenThrow' as never, {} as never)).toThrow(CommandFault)
      tabA.run('page.update', { id: 'p1', name: 'Renamed' })
      expect(b.takeNotices()).toEqual([])
      expect(readDesign(b).pages.p1?.name).toBe('Renamed')
    })
  })
})

interface Tab {
  store: DesignStore
  session: Session
  design: Design
}

const SWEEP_DESIGNS: Record<string, () => DesignInput> = {
  kinds: kindsDesign,
  linked: testDesign,
  twoPages: linkedDesign,
  sectioned: sectionedDesign,
  animated: animatedDesign,
  variants: variantsDesign,
}

function buildWorlds(): [string, { store: DesignStore; world: World }][] {
  return Object.entries(SWEEP_DESIGNS).map(([title, make]) => {
    const store = openTestStore(make())
    const session = openSession(store)
    const world = sweepWorld(session, seeded(1))
    session.destroy()
    return [title, { store, world }]
  })
}

const openTab = (worldStore: DesignStore): Tab => {
  const store = forkTestStore(worldStore)
  return { store, session: openSession(store), design: readDesign(store) }
}

const documentProblems = ({ store }: Tab) => [...brokenInvariants(readDesign(store)), ...brokenDocument(store)]

function thrownBy(steps: () => void): unknown {
  try {
    steps()
    return undefined
  } catch (error) {
    return error ?? new Error('threw nothing')
  }
}

function runSweepCase(tab: Tab, name: string, one: Case, checkRollback: boolean): { problems: string[]; ran: boolean } {
  const { store, session, design: before } = tab
  const problems: string[] = []
  const run = () => session.run(name as never, one.input as never)
  const thrown = thrownBy(run)
  problems.push(...documentProblems(tab))
  if (thrown === undefined) {
    if (one.refused) problems.push('ran, though it has to be refused')
    const after = readDesign(store)
    problems.push(...tiedIndexes(before.nodes, after))
    if (!session.canUndo()) {
      if (!isDeepStrictEqual(after, before)) problems.push('changed the design and left no step to undo')
      return { problems, ran: true }
    }
    session.undo()
    if (!isDeepStrictEqual(readDesign(store), before)) problems.push('undo did not give the design from before it')
    session.redo()
    if (!isDeepStrictEqual(readDesign(store), after)) problems.push('redo did not give the design from after it')
    return { problems, ran: true }
  }
  if (!(thrown instanceof CommandError)) problems.push(`threw ${String(thrown)}`)
  if (!isDeepStrictEqual(readDesign(store), before)) problems.push('was refused, yet changed the design')
  if (session.canUndo()) problems.push('was refused, yet left a step to undo')
  if (checkRollback) {
    const marked = { id: Object.keys(before.pages)[0] as string, name: 'Marked by the sweep' }
    for (const [setting, within] of [
      ['gesture', session.gesture],
      ['batch', session.batch],
    ] as const) {
      const inside = thrownBy(() =>
        within(() => {
          session.run('page.update', marked)
          run()
        }),
      )
      if (!(inside instanceof CommandError)) problems.push(`in a ${setting}: threw ${String(inside)}`)
      if (!isDeepStrictEqual(readDesign(store), before)) problems.push(`in a ${setting}: kept prior change on refusal`)
      if (session.canUndo()) problems.push(`in a ${setting}: left a step to undo`)
      problems.push(...documentProblems(tab).map((p) => `in a ${setting}: ${p}`))
    }
  }
  return { problems, ran: false }
}

describe('every command sweep', () => {
  const names = Object.keys(COMMANDS)

  it('has an input generator for every command and keeps the exact batchable allowlist', () => {
    expect(names.filter((name) => !COMMAND_INPUTS[name])).toEqual([])
    const batchable = (name: string) => (COMMANDS as Record<string, { batchable?: true }>)[name]?.batchable === true
    expect(names.filter(batchable)).toEqual([
      'node.update',
      'node.lock',
      'node.rename',
      'node.mask',
      'node.bind',
      'node.style',
      'node.hug',
      'node.reshape',
      'text.edit',
      'text.replace',
      'text.fit',
      'page.update',
      'frame.update',
      'frame.showPicture',
      'frame.resize',
      'frame.setTimeline',
      'node.setMotion',
      'node.upsertClip',
      'node.deleteClip',
      'node.reorderClips',
      'node.setTrim',
      'node.copyMotionToLinked',
      'frame.copyTimelineToLinked',
      'frame.applyChoreography',
      'frame.upsertAudioClip',
      'frame.deleteAudioClip',
      'frame.bind',
    ])
  })

  it('runs valid inputs with invariants & undo/redo, and refuses invalid/wrong-target inputs with gesture/batch rollback across all commands', () => {
    const worlds = buildWorlds()
    const problems: string[] = []
    for (const name of names) {
      const inputs = COMMAND_INPUTS[name]
      if (!inputs) {
        problems.push(`${name}: missing generator`)
        continue
      }
      let ran = 0
      let checkedMutants = false
      for (const [title, { store, world }] of worlds) {
        const given = inputs(world)
        if (given.length === 0) continue
        let tab = openTab(store)
        let rollbackChecked = false
        for (const [i, input] of given.entries()) {
          const variants = !checkedMutants ? casesOf(input, world) : [{ label: 'as given', input, refused: false }]
          for (const one of variants) {
            const checkRollback = one.refused && !rollbackChecked
            const res = runSweepCase(tab, name, one, checkRollback)
            if (checkRollback && !res.ran) rollbackChecked = true
            for (const p of new Set(res.problems)) problems.push(`${name} on ${title} #${i + 1} (${one.label}): ${p}`)
            if (one.label === 'as given' && res.ran) {
              ran++
              checkedMutants = true
            }
            if (!res.ran && res.problems.length === 0) continue
            tab.session.destroy()
            tab = openTab(store)
          }
        }
        tab.session.destroy()
      }
      if (ran === 0) problems.push(`${name}: no input ran as given on any design`)
    }
    expect(problems.slice(0, 20)).toEqual([])
  }, 60_000)
})
