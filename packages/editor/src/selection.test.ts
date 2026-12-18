import { describe, expect, it } from 'vitest'

import type { Design } from '@dazbee/schema'

import {
  childrenOfSelected,
  idsOf,
  isPath,
  pairsIn,
  parentsOfSelected,
  selectInto,
  siblingOfSelected,
} from './selection.ts'
import { fakeDesign, frame, FRAMES, graphic, harness } from './test-selection.ts'

const pairs = (frameId: string, ...ids: string[]) => pairsIn(frameId, ids)

describe('selection helpers', () => {
  it('identifies path graphics and extracts selected ids in order', () => {
    const design = fakeDesign()
    expect([isPath(design, 'path'), isPath(design, 'rect'), isPath(design, 'group'), isPath(design, 'gone')]).toEqual([
      true,
      false,
      false,
      false,
    ])
    expect(idsOf([...pairs('p1-f1', 'rect'), ...pairs('p1-f2', 'dot')])).toEqual(['rect', 'dot'])
    expect(idsOf(null)).toEqual([])
  })
})

describe('editorSelection', () => {
  it('selects within a frame, clears picked frame, remembers last frame, and enforces crop/path/entered boundaries', () => {
    const { selection } = harness()
    selection.pickFrame('p1-f1')
    selection.select([], 'p1-f1')
    expect(selection.pickedFrame()).toBe('p1-f1')

    selection.enter('group')
    selection.select(['child'], 'p1-f1')
    expect([selection.pickedFrame(), selection.entered(), selection.lastFrameOn('p1')]).toEqual([
      null,
      'group',
      'p1-f1',
    ])

    selection.select(['path'], 'p1-f1')
    selection.editPath({ id: 'path', frameId: 'p1-f1' })
    selection.select(['path', 'rect'], 'p1-f1')
    expect(selection.pathEditing()).toBeNull()

    selection.crop({ id: 'rect', frameId: 'p1-f1' })
    selection.select(['rect'], 'p1-f2')
    expect([selection.cropping(), selection.entered(), selection.lastFrameOn('p1')]).toEqual([null, null, 'p1-f2'])
  })

  it('selectAcross filters to the first layer page, preserves order, and enforces entered/crop rules', () => {
    const { selection } = harness()
    selection.enter('group')
    const across = [...pairs('p1-f1', 'child'), ...pairs('p1-f2', 'dot')]
    selection.selectAcross([...across, ...pairs('p2-f1', 'path')])
    expect(selection.current()).toEqual(across)
    expect(selection.entered()).toBe('group')

    selection.crop({ id: 'rect', frameId: 'p1-f1' })
    selection.selectAcross([...pairs('p1-f2', 'dot'), ...pairs('p1-f1', 'child')])
    expect([selection.entered(), selection.cropping(), selection.lastFrameOn('p1')]).toEqual([null, null, 'p1-f2'])
  })

  it('selectKeepingModes preserves modes for non-empty selection and clears them on null without showing', () => {
    const { selection, log } = harness()
    selection.enter('group')
    selection.crop({ id: 'rect', frameId: 'p1-f1' })
    selection.editPath({ id: 'path', frameId: 'p1-f1' })
    selection.selectKeepingModes(pairs('p1-f2', 'child'))
    expect([selection.cropping()?.id, selection.pathEditing()?.id, log]).toEqual(['rect', 'path', []])

    selection.selectKeepingModes(null)
    expect([selection.current(), selection.cropping(), selection.pathEditing(), selection.entered()]).toEqual([
      null,
      null,
      null,
      'group',
    ])
  })

  it('keep drops deleted/off-page layers, deleted entered group, invalid path/crop, and tracks layers moved across frames', () => {
    const { selection, world, remove } = harness()
    selection.selectAcross([...pairs('p1-f1', 'rect', 'path'), ...pairs('p1-f2', 'dot')])
    world.design = {
      ...world.design,
      nodes: { ...world.design.nodes, rect: graphic('rect', 'p1-f2') },
    } as unknown as Design
    selection.keep()
    expect(selection.current()).toEqual([
      ...pairs('p1-f2', 'rect'),
      ...pairs('p1-f1', 'path'),
      ...pairs('p1-f2', 'dot'),
    ])

    // Moving a path/crop/entered layer to another frame ends active edit modes.
    selection.select(['path'], 'p1-f1')
    selection.editPath({ id: 'path', frameId: 'p1-f1' })
    world.design = {
      ...world.design,
      nodes: { ...world.design.nodes, path: graphic('path', 'p1-f2') },
    } as unknown as Design
    selection.keep()
    expect([selection.current(), selection.pathEditing()]).toEqual([pairs('p1-f2', 'path'), null])

    selection.enter('group')
    remove('group', 'child', 'path')
    selection.keep()
    expect([selection.current(), selection.entered()]).toEqual([null, null])
  })

  it('dropOffPage clears selection, modes, entered group, and picked frame when no longer on the shown page', () => {
    const { selection, world } = harness()
    selection.enter('group')
    selection.select(['child'], 'p1-f1')
    selection.crop({ id: 'child', frameId: 'p1-f1' })
    world.frames = [frame('p1', 'f2')]
    selection.dropOffPage()
    expect([selection.current(), selection.cropping(), selection.entered()]).toEqual([null, null, null])

    world.frames = FRAMES
    selection.pickFrame('p2-f1')
    world.frames = [frame('p1', 'f1')]
    selection.dropOffPage()
    expect(selection.pickedFrame()).toBeNull()
  })

  it('picks and renames frames and sections exclusively, clearing modes and supporting held/restore', () => {
    const { selection, world } = harness()
    selection.enter('group')
    selection.select(['path'], 'p1-f1')
    selection.editPath({ id: 'path', frameId: 'p1-f1' })
    selection.renameFrame('p1-f1')
    expect([selection.current(), selection.entered(), selection.pathEditing(), selection.renamingFrame()]).toEqual([
      null,
      null,
      null,
      'p1-f1',
    ])

    selection.renameSection('s1')
    expect([selection.pickedSection(), selection.renamingSection(), selection.pickedFrame()]).toEqual([
      's1',
      's1',
      null,
    ])
    const held = selection.held()
    selection.select(['rect'], 'p1-f1')
    expect(selection.renamingSection()).toBeNull()
    selection.restore(held)
    expect([selection.current(), selection.pickedItem()]).toEqual([null, { kind: 'section', id: 's1' }])

    // Section drops once no frame shown belongs to it.
    world.design = { ...world.design, frames: { ...world.design.frames, 'p1-f2': { pageId: 'p1' } } } as never
    selection.keep()
    expect(selection.pickedSection()).toBeNull()
  })

  it('deduplicates listener notifications and stops notifying after unsubscribe or destroy', () => {
    const { selection, log } = harness()
    const heard: string[] = []
    const stop = selection.onSelection((ids) => heard.push(ids.join(',')))
    selection.selectKeepingModes(pairs('p1-f1', 'rect'))
    selection.tellListeners()
    selection.tellListeners()
    selection.selectKeepingModes(pairs('p1-f2', 'rect'))
    selection.tellListeners()
    expect(heard).toEqual(['rect', 'rect'])

    expect(stop()).toBe(true)
    selection.selectKeepingModes(null)
    selection.tellListeners()
    expect(heard).toEqual(['rect', 'rect'])

    selection.destroy()
    log.length = 0
    selection.pickFrame('p1-f2')
    selection.tellListeners()
    expect(log).toEqual(['changed'])
  })

  it('walks children, parents, siblings across frames, and enters target group via selectInto', () => {
    const at = (parentId: string, index: string, type = 'graphic') => ({
      ...(type === 'graphic' ? graphic('rect', parentId) : { type, parentId, props: {} }),
      index,
    })
    const tree = {
      pages: { p1: { name: 'One' } },
      frames: { 'p1-f1': { pageId: 'p1' }, 'p1-f2': { pageId: 'p1' } },
      nodes: {
        a: at('p1-f1', 'a0'),
        b: at('p1-f1', 'a1'),
        g: at('p1-f1', 'a2', 'group'),
        c: at('g', 'a0'),
        d: at('g', 'a1'),
        h: at('g', 'a2', 'group'),
        e: at('h', 'a0'),
        g2: at('p1-f2', 'a0', 'group'),
        c2: at('g2', 'a0'),
        d2: at('g2', 'a1'),
      },
    } as unknown as Design
    const one = (...ids: string[]) => pairsIn('p1-f1', ids)
    const two = (...ids: string[]) => pairsIn('p1-f2', ids)

    expect(childrenOfSelected([...one('g'), ...two('g2')], tree)).toEqual([...one('c', 'd', 'h'), ...two('c2', 'd2')])
    expect(parentsOfSelected([...one('a', 'c'), ...two('c2')], tree)).toEqual([...one('g'), ...two('g2')])
    expect(siblingOfSelected(one('b'), tree, 1)).toEqual(one('a')[0])
    expect(siblingOfSelected(one('a'), tree, 1)).toEqual(one('g')[0])
    expect(siblingOfSelected([...one('c'), ...two('c2')], tree, 1)).toEqual(two('d2')[0])
    expect(siblingOfSelected(null, tree, 1)).toBeNull()

    const { selection, world } = harness()
    world.design = tree
    selectInto(selection, tree, [...two('c2'), ...one('c')])
    expect([selection.current(), selection.entered()]).toEqual([[...two('c2'), ...one('c')], 'g2'])
    selectInto(selection, tree, one('b'))
    expect(selection.entered()).toBeNull()
  })
})
