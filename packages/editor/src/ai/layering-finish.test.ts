import { afterEach, describe, expect, it } from 'vitest'

import { childrenOf } from '@dazbee/doc'
import { pictureLayerOf } from '@dazbee/schema'

import { WORDS } from '../test-actions.ts'
import { fakeAi } from './test-ai.ts'
import { endTabs, pollAll, serve } from './test-arrivals.ts'
import { finished, finishing, madeEditable, PLAN, settleAll, splitLayer } from './test-layering-finish.ts'

afterEach(endTabs)

describe('editorLayeringFinish', () => {
  it('places the split layers over the hidden picture, bottom first, in one tab, as one arrival no undo takes back', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai, 'ann')
    const b = await finishing(ai, 'bob')
    await madeEditable(ai, a, b.tab)
    expect(ai.started[0]).toEqual({
      kind: 'layering',
      designId: 'd',
      frames: [{ frameId: 'ann-1', pictureAssetId: 'pic1' }],
      requester: 'ann-holder',
    })
    expect(a.tab.arrivals.waiting()).toContain('ann-1')

    ai.split('job2', 0, [splitLayer(100, 50, 200, 100), splitLayer(0, 0, 512, 512)], PLAN)
    await pollAll(a.tab, b.tab)
    await settleAll(a, b)
    await pollAll(a.tab, b.tab)

    // One tab claimed and finished it.
    expect(ai.claims).toHaveLength(1)
    expect(ai.finishes).toEqual(['job2'])
    expect(ai.parts).toHaveLength(2)
    for (const { tab } of [a, b]) {
      const design = tab.editor.session.design()
      expect(childrenOf(design, 'ann-1').map(([id]) => id)).toEqual([
        pictureLayerOf('ann-1'),
        'job2-ann-1-1',
        'job2-ann-1-0',
      ])
      expect(design.nodes[pictureLayerOf('ann-1')]?.props.visible).toBe(false)
      expect(design.nodes['job2-ann-1-0']).toMatchObject({
        name: 'Headline',
        props: { x: 210, y: 105, width: 423, height: 212, fills: [{ type: 'image', assetId: 'part1', fit: 'fill' }] },
      })
      expect(design.nodes['job2-ann-1-1']).toMatchObject({
        name: 'Backdrop',
        props: { x: 0, y: 0, width: 1080, height: 1080 },
      })
    }
    expect(a.tab.editor.core.canUndo()).toBe(false)
    expect(a.tab.arrivals.read()?.frames.find((f) => f.frameId === 'ann-1')?.state).toBe('editable')
  })

  it('retries a frame’s layers from the same picture, swapping out the earlier ones as one undo step that brings them back', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai)
    await madeEditable(ai, a)
    ai.split('job2', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    await finished(a)
    const session = a.tab.editor.session
    // A layer the person added keeps its place.
    session.run('node.create', {
      id: 'mine',
      parentId: 'ann-1',
      layer: { type: 'graphic', name: 'Mine', props: { x: 0, y: 0, width: 10, height: 10, shape: { kind: 'rect' } } },
    })

    expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
    expect(ai.started[1]).toEqual({
      kind: 'layering',
      designId: 'd',
      frames: [{ frameId: 'ann-1', pictureAssetId: 'pic1' }],
      requester: 'ann-holder',
    })
    ai.split('job3', 0, [splitLayer(100, 50, 200, 100), splitLayer(0, 0, 512, 512)], PLAN)
    await finished(a)

    const ids = () => childrenOf(session.design(), 'ann-1').map(([id]) => id)
    expect(ids()).toEqual([pictureLayerOf('ann-1'), 'mine', 'job3-ann-1-1', 'job3-ann-1-0'])
    expect(session.design().nodes[pictureLayerOf('ann-1')]?.props.visible).toBe(false)
    expect(a.tab.editor.core.undoName()).toBe('retryLayers')
    a.tab.editor.core.perform('undo')
    await settleAll(a)
    expect(ids()).toEqual([pictureLayerOf('ann-1'), 'job2-ann-1-0', 'mine'])
  })

  it('leaves a retry to the tab that asked for it, which alone can undo it', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai, 'ann')
    const b = await finishing(ai, 'bob')
    await madeEditable(ai, a, b.tab)
    ai.split('job2', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    await finished(a)
    expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
    ai.split('job3', 0, [splitLayer(0, 0, 512, 512)], PLAN)

    // The other tab reads the retry first, and leaves it.
    await pollAll(b.tab)
    await settleAll(b)
    expect(ai.finishes).toEqual(['job2'])
    await finished(a)
    await pollAll(b.tab)
    await settleAll(b)

    expect(ai.finishes).toEqual(['job2', 'job3'])
    expect(ai.claims.at(-1)).toBe('ann-holder')
    expect(a.tab.editor.core.undoName()).toBe('retryLayers')
    expect(b.tab.editor.core.undoName()).not.toBe('retryLayers')
    expect(b.tab.editor.session.design().nodes['job3-ann-1-0']).toBeDefined()
  })

  it('leaves a retry to the tab that asked for it after it reloads, which lands it as its own undo step', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai, 'ann')
    const b = await finishing(ai, 'bob')
    await madeEditable(ai, a, b.tab)
    ai.split('job2', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    await finished(a)
    expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
    // The tab reloads, keeping its id.
    a.end()
    const reloaded = await finishing(ai, 'ann')
    ai.split('job3', 0, [splitLayer(0, 0, 512, 512)], PLAN)

    await pollAll(b.tab)
    await settleAll(b)
    expect(ai.finishes).toEqual(['job2'])
    await finished(reloaded)

    expect(ai.finishes).toEqual(['job2', 'job3'])
    expect(ai.versions).toEqual([])
    expect(reloaded.tab.editor.core.undoName()).toBe('retryLayers')
    reloaded.tab.editor.core.perform('undo')
    await settleAll(reloaded)
    expect(reloaded.tab.editor.session.design().nodes['job2-ann-1-0']).toBeDefined()
  })

  it('finishes a retry as an arrival once the lease of the tab that asked for it lapses, keeping a version first', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai, 'ann')
    const b = await finishing(ai, 'bob')
    await madeEditable(ai, a, b.tab)
    ai.split('job2', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    await finished(a)
    expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
    a.end()
    ai.split('job3', 0, [splitLayer(0, 0, 512, 512)], PLAN)

    // The tab that asked still holds the lease it claimed while the layers were made.
    await pollAll(b.tab)
    await settleAll(b)
    expect(ai.finishes).toEqual(['job2'])
    expect(b.tab.editor.session.design().nodes['job3-ann-1-0']).toBeUndefined()
    // Two minutes pass with no renewal, as when that tab closed.
    ai.lapse()
    await pollAll(b.tab)
    await settleAll(b)
    await pollAll(b.tab)

    expect(ai.versions).toEqual(['job3'])
    expect(ai.finishes).toEqual(['job2', 'job3'])
    const design = b.tab.editor.session.design()
    expect(design.nodes['job3-ann-1-0']).toBeDefined()
    expect(design.nodes['job2-ann-1-0']).toBeUndefined()
    expect(b.tab.editor.core.undoName()).not.toBe('retryLayers')
  })

  it('holds a retry’s lease no longer once the tab that asked for it is hidden, so another tab finishes it', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai, 'ann')
    const b = await finishing(ai, 'bob')
    await madeEditable(ai, a, b.tab)
    ai.split('job2', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    await finished(a)
    expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
    const claimed = ai.claims.length
    a.tab.show(false)
    for (const run of a.timers.splice(0)) run()
    await settleAll(a)
    expect(ai.claims).toHaveLength(claimed)
    expect(a.timers).toHaveLength(0)

    // Two minutes pass with no renewal.
    ai.lapse()
    ai.split('job3', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    await pollAll(b.tab)
    await settleAll(b)
    expect(ai.finishes).toEqual(['job2', 'job3'])
    expect(ai.versions).toEqual(['job3'])
  })

  it('waits on one renewal of a retry’s lease after its finish failed, however often the frames are read', async () => {
    serve(WORDS)
    const ai = fakeAi()
    let fails = true
    const a = await finishing(ai, 'ann', {
      finishAi: {
        ...ai,
        file: (jobId, index) => {
          if (jobId !== 'job3' || !fails) return ai.file(jobId, index)
          fails = false
          return Promise.reject(new Error('the network is down'))
        },
      },
    })
    await madeEditable(ai, a)
    ai.split('job2', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    await finished(a)
    expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
    for (let n = 0; n < 3; n++) await pollAll(a.tab)
    ai.split('job3', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    await finished(a)
    for (let n = 0; n < 3; n++) await pollAll(a.tab)
    expect(ai.finishes).toEqual(['job2'])

    // The try a minute later, and one renewal.
    expect(a.timers).toHaveLength(2)
  })

  it('swaps out nothing when no version could be kept, and tries again', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai, 'ann')
    const b = await finishing(ai, 'bob', {
      finishAi: { ...ai, keepVersion: () => Promise.reject(new Error('The version history is full')) },
    })
    await madeEditable(ai, a, b.tab)
    ai.split('job2', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    await finished(a)
    expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
    a.end()
    ai.split('job3', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    ai.lapse()
    await pollAll(b.tab)
    await settleAll(b)

    expect(ai.finishes).toEqual(['job2'])
    const design = b.tab.editor.session.design()
    expect(design.nodes['job2-ann-1-0']).toBeDefined()
    expect(design.nodes['job3-ann-1-0']).toBeUndefined()
  })

  it('only ends a finish whose layers were stored when its end failed, so an undo meanwhile stays', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai)
    await madeEditable(ai, a)
    ai.split('job2', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    await finished(a)
    expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
    ai.split('job3', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    ai.failNextFinished()
    await finished(a)
    const nodes = () => a.tab.editor.session.design().nodes
    expect(ai.finishes).toEqual(['job2'])
    expect(nodes()['job3-ann-1-0']).toBeDefined()

    a.tab.editor.core.perform('undo')
    await settleAll(a)
    expect(nodes()['job3-ann-1-0']).toBeUndefined()
    // A minute later the finish is tried again.
    for (const run of a.timers.splice(0)) run()
    await finished(a)

    expect(ai.finishes).toEqual(['job2', 'job3'])
    expect(nodes()['job3-ann-1-0']).toBeUndefined()
    expect(nodes()['job2-ann-1-0']).toBeDefined()
  })

  it('leaves an earlier layering’s layers the person locked, as their own', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai)
    await madeEditable(ai, a)
    ai.split('job2', 0, [splitLayer(100, 50, 200, 100), splitLayer(0, 0, 512, 512)], PLAN)
    await finished(a)
    const session = a.tab.editor.session
    session.run('node.group', { ids: ['job2-ann-1-0'], id: 'job2-ann-1-0_group', name: 'Headline' })
    session.run('node.lock', { ids: ['job2-ann-1-0_group', 'job2-ann-1-1'], lock: { delete: true } })

    expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
    ai.split('job3', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    await finished(a)

    expect(ai.finishes).toEqual(['job2', 'job3'])
    const design = session.design()
    expect(design.nodes['job2-ann-1-0']?.parentId).toBe('job2-ann-1-0_group')
    expect(design.nodes['job2-ann-1-1']).toBeDefined()
    expect(design.nodes['job3-ann-1-0']).toBeDefined()
  })

  it('undoes only the frames retried, leaving a frame layered for the first time in the same job', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai)
    await madeEditable(ai, a)
    ai.split('job2', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    await finished(a)
    ai.make('job1', 1, 'pic2')
    await pollAll(a.tab)

    expect((await a.tab.arrivals.makeAllEditable(['ann-1', 'ann-2'])).ok).toBe(true)
    ai.split('job3', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    ai.split('job3', 1, [splitLayer(0, 0, 512, 512)], PLAN)
    await finished(a)
    const nodes = () => a.tab.editor.session.design().nodes
    expect(nodes()['job3-ann-1-0']).toBeDefined()
    expect(nodes()['job3-ann-2-0']).toBeDefined()

    expect(a.tab.editor.core.undoName()).toBe('retryLayers')
    a.tab.editor.core.perform('undo')
    await settleAll(a)
    expect(nodes()['job2-ann-1-0']).toBeDefined()
    expect(nodes()['job3-ann-1-0']).toBeUndefined()
    // The first layering of the other frame is paid work no undo takes back.
    expect(nodes()['job3-ann-2-0']).toBeDefined()
  })

  it('keeps a layer the person moved into an earlier layering’s group, where the group was', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai)
    await madeEditable(ai, a)
    ai.split('job2', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    await finished(a)
    const session = a.tab.editor.session
    session.run('node.create', {
      id: 'mine',
      parentId: 'ann-1',
      layer: { type: 'graphic', name: 'Mine', props: { x: 0, y: 0, width: 10, height: 10, shape: { kind: 'rect' } } },
    })
    // The earlier layering's group, holding its layer and the person's.
    session.run('node.group', { ids: ['job2-ann-1-0', 'mine'], id: 'job2-ann-1-0_group', name: 'Headline' })

    expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
    ai.split('job3', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    await finished(a)

    const design = session.design()
    expect(design.nodes['job2-ann-1-0_group']).toBeUndefined()
    expect(design.nodes['job2-ann-1-0']).toBeUndefined()
    expect(design.nodes['mine']?.parentId).toBe('ann-1')
    expect(design.nodes['job3-ann-1-0']).toBeDefined()
  })

  it('waits while another tab holds the lease, and finishes once it lapses', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai)
    await madeEditable(ai, a)
    ai.split('job2', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    // A tab that closed mid-way holds the lease.
    await ai.claim('job2', 'closed-tab')
    await pollAll(a.tab)
    await settleAll(a)
    expect(ai.finishes).toEqual([])
    expect(a.tab.editor.session.design().nodes['job2-ann-1-0']).toBeUndefined()

    ai.lapse()
    await pollAll(a.tab)
    await settleAll(a)
    expect(ai.finishes).toEqual(['job2'])
    expect(a.tab.editor.session.design().nodes['job2-ann-1-0']).toBeDefined()
  })

  it('places nothing over a picture that changed meanwhile, and ends the finish', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai)
    await madeEditable(ai, a)
    a.tab.editor.session.run('node.update', {
      ids: [pictureLayerOf('ann-1')],
      patch: { fills: [{ type: 'image', assetId: 'other', fit: 'fill' }] },
    })
    ai.split('job2', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    await pollAll(a.tab)
    await settleAll(a)
    expect(ai.finishes).toEqual(['job2'])
    expect(childrenOf(a.tab.editor.session.design(), 'ann-1')).toHaveLength(1)
  })

  it('leaves the finish for a later try when the tab stored nothing, as when the editor ended', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai, 'ann', { arrive: () => Promise.resolve('none') })
    await madeEditable(ai, a)
    ai.split('job2', 0, [splitLayer(0, 0, 512, 512)], PLAN)
    await pollAll(a.tab)
    await settleAll(a)
    expect(ai.finishes).toEqual([])
  })

  it('ends a finish whose split shows nothing with no layer placed and the picture showing', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai)
    await madeEditable(ai, a)
    ai.split('job2', 0, [splitLayer(0, 0, 0, 0)], PLAN)
    await pollAll(a.tab)
    await settleAll(a)
    expect(ai.finishes).toEqual(['job2'])
    const design = a.tab.editor.session.design()
    expect(childrenOf(design, 'ann-1')).toHaveLength(1)
    expect(design.nodes[pictureLayerOf('ann-1')]?.props.visible).not.toBe(false)
  })

  it('tries a failing finish again a minute later, uploading no part twice, and ends it after three tries', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai)
    await madeEditable(ai, a)
    // The first split layer reads; the second is no picture, so every try fails after uploading the first.
    ai.split('job2', 0, [splitLayer(0, 0, 512, 512), new Uint8Array([1, 2, 3])], PLAN)
    for (let tries = 0; tries < 3; tries++) {
      await pollAll(a.tab)
      await settleAll(a)
      // The minute's wait, then the next read.
      for (const run of a.timers.splice(0)) run()
      await settleAll(a)
    }
    expect(ai.parts).toHaveLength(1)
    expect(ai.finishes).toEqual(['job2'])
    expect(childrenOf(a.tab.editor.session.design(), 'ann-1')).toHaveLength(1)
  })
})
