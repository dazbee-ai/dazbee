import { afterEach, describe, expect, it } from 'vitest'

import { childrenOf } from '@dazbee/doc'
import { pictureLayerOf } from '@dazbee/schema'

import { heapGrowth } from '../canvas/test-images.ts'
import { WORDS } from '../test-actions.ts'
import { fakeAi } from './test-ai.ts'
import { endTabs, pollAll, serve } from './test-arrivals.ts'
import { finished, finishing, madeEditable, PLAN, settleAll, splitLayer } from './test-layering-finish.ts'

const ONE = () => [splitLayer(0, 0, 512, 512)]
const TWO = () => [splitLayer(100, 50, 200, 100), splitLayer(0, 0, 512, 512)]

async function layered(
  opts: {
    twoTabs?: boolean
    aOpts?: Parameters<typeof finishing>[2]
    bOpts?: Parameters<typeof finishing>[2]
    layers?: Uint8Array[]
  } = {},
) {
  serve(WORDS)
  const ai = fakeAi()
  const a = await finishing(ai, 'ann', opts.aOpts)
  const b = opts.twoTabs ? await finishing(ai, 'bob', opts.bOpts) : null
  await madeEditable(ai, a, ...(b ? [b.tab] : []))
  ai.split('job2', 0, opts.layers ?? ONE(), PLAN)
  await finished(a)
  if (b) {
    await pollAll(b.tab)
    await settleAll(b)
  }
  return { ai, a, b }
}

afterEach(endTabs)

describe('editorLayeringFinish', () => {
  it('places split layers bottom-first over the hidden picture in one tab as an arrival no undo takes back', async () => {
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

    ai.split('job2', 0, TWO(), PLAN)
    await pollAll(a.tab, b.tab)
    await settleAll(a, b)
    await pollAll(a.tab, b.tab)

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
    }
    expect(a.tab.editor.core.canUndo()).toBe(false)
    expect(a.tab.arrivals.read()?.frames.find((f) => f.frameId === 'ann-1')?.state).toBe('editable')
  })

  it('retries layers as one undoable step, keeping user layers and leaving first-layered frames intact on undo', async () => {
    const { ai, a } = await layered()
    const session = a.tab.editor.session
    session.run('node.create', {
      id: 'mine',
      parentId: 'ann-1',
      layer: { type: 'graphic', name: 'Mine', props: { x: 0, y: 0, width: 10, height: 10, shape: { kind: 'rect' } } },
    })
    ai.make('job1', 1, 'pic2')
    await pollAll(a.tab)

    expect((await a.tab.arrivals.makeAllEditable(['ann-1', 'ann-2'])).ok).toBe(true)
    ai.split('job3', 0, TWO(), PLAN)
    ai.split('job3', 1, ONE(), PLAN)
    await finished(a)

    const ids = () => childrenOf(session.design(), 'ann-1').map(([id]) => id)
    expect(ids()).toEqual([pictureLayerOf('ann-1'), 'mine', 'job3-ann-1-1', 'job3-ann-1-0'])
    expect(session.design().nodes['job3-ann-2-0']).toBeDefined()
    expect(a.tab.editor.core.undoName()).toBe('retryLayers')

    a.tab.editor.core.perform('undo')
    await settleAll(a)
    expect(ids()).toEqual([pictureLayerOf('ann-1'), 'job2-ann-1-0', 'mine'])
    expect(session.design().nodes['job3-ann-2-0']).toBeDefined()
  })

  it('frees the memory each split layer is cropped in', async () => {
    // A split layer 2048 px square, cropped on 2048 × 2048 × 4 bytes: 10 retries of the frame's layers would keep
    // 168 MB if they were not freed.
    const big = splitLayer(0, 0, 2048, 2048, 2048)
    const { ai, a } = await layered({ layers: [big] })
    let job = 2
    const retried = async () => {
      expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
      ai.split(`job${++job}`, 0, [big], PLAN)
      await finished(a)
      expect(a.tab.editor.session.design().nodes[`job${job}-ann-1-0`]).toBeDefined()
    }
    expect(await heapGrowth(retried, 10)).toBeLessThan(16_000_000)
  })

  it('keeps locked earlier layers and unwraps user layers moved into an earlier layering’s group on retry', async () => {
    const { ai, a } = await layered({ layers: TWO() })
    const session = a.tab.editor.session
    session.run('node.create', {
      id: 'mine',
      parentId: 'ann-1',
      layer: { type: 'graphic', name: 'Mine', props: { x: 0, y: 0, width: 10, height: 10, shape: { kind: 'rect' } } },
    })
    session.run('node.group', { ids: ['job2-ann-1-0', 'mine'], id: 'job2-ann-1-0_group', name: 'Headline' })
    session.run('node.lock', { ids: ['job2-ann-1-1'], lock: { delete: true } })

    expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
    ai.split('job3', 0, ONE(), PLAN)
    await finished(a)

    const design = session.design()
    expect(design.nodes['job2-ann-1-0_group']).toBeUndefined()
    expect(design.nodes['job2-ann-1-0']).toBeUndefined()
    expect(design.nodes.mine?.parentId).toBe('ann-1')
    expect(design.nodes['job2-ann-1-1']).toBeDefined()
    expect(design.nodes['job3-ann-1-0']).toBeDefined()
  })

  it('reserves a retry for its requester (even across reload) so only it gets undo', async () => {
    const { ai, a, b } = await layered({ twoTabs: true })
    if (!b) throw new Error('no bob')
    expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
    a.end()
    const reloaded = await finishing(ai, 'ann')
    ai.split('job3', 0, ONE(), PLAN)

    await pollAll(b.tab)
    await settleAll(b)
    expect(ai.finishes).toEqual(['job2'])
    await finished(reloaded)
    await pollAll(b.tab)
    await settleAll(b)

    expect(ai.finishes).toEqual(['job2', 'job3'])
    expect(ai.claims.at(-1)).toBe('ann-holder')
    expect(ai.versions).toEqual([])
    expect(reloaded.tab.editor.core.undoName()).toBe('retryLayers')
    expect(b.tab.editor.core.undoName()).not.toBe('retryLayers')
    reloaded.tab.editor.core.perform('undo')
    await settleAll(reloaded)
    expect(reloaded.tab.editor.session.design().nodes['job2-ann-1-0']).toBeDefined()
  })

  it('hands a retry to another tab as an arrival with version backup once requester closes or hides and lease lapses', async () => {
    const { ai, a, b } = await layered({ twoTabs: true })
    if (!b) throw new Error('no bob')
    expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
    // Hidden tab stops renewing lease.
    const claimed = ai.claims.length
    a.tab.show(false)
    for (const run of a.timers.splice(0)) run()
    await settleAll(a)
    expect(ai.claims).toHaveLength(claimed)
    expect(a.timers).toHaveLength(0)

    ai.split('job3', 0, ONE(), PLAN)
    await pollAll(b.tab)
    await settleAll(b)
    expect(ai.finishes).toEqual(['job2'])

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

  it('aborts swap when keeping a version fails', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai, 'ann')
    const b = await finishing(ai, 'bob', {
      finishAi: { ...ai, keepVersion: () => Promise.reject(new Error('full')) },
    })
    await madeEditable(ai, a, b.tab)
    ai.split('job2', 0, ONE(), PLAN)
    await finished(a)
    expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
    a.end()
    ai.split('job3', 0, ONE(), PLAN)
    ai.lapse()
    await pollAll(b.tab)
    await settleAll(b)
    expect(ai.finishes).toEqual(['job2'])
    expect(b.tab.editor.session.design().nodes['job2-ann-1-0']).toBeDefined()
    expect(b.tab.editor.session.design().nodes['job3-ann-1-0']).toBeUndefined()
  })

  it('deduplicates lease renewal timers across repeated polls after a network error', async () => {
    serve(WORDS)
    const ai = fakeAi()
    let fails = true
    const a = await finishing(ai, 'ann', {
      finishAi: {
        ...ai,
        file: (jobId, index) => {
          if (jobId !== 'job3' || !fails) return ai.file(jobId, index)
          fails = false
          return Promise.reject(new Error('network'))
        },
      },
    })
    await madeEditable(ai, a)
    ai.split('job2', 0, ONE(), PLAN)
    await finished(a)
    expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
    for (let i = 0; i < 3; i++) await pollAll(a.tab)
    ai.split('job3', 0, ONE(), PLAN)
    await finished(a)
    for (let i = 0; i < 3; i++) await pollAll(a.tab)
    expect(ai.finishes).toEqual(['job2'])
    expect(a.timers).toHaveLength(2)
    // Aborting the finish cancels all active lease-renewal and retry timers immediately
    a.end()
    expect(a.timers).toHaveLength(0)
  })

  it('only finishes without re-landing when layers already stored before finish call failed (preserving user undo)', async () => {
    const { ai, a } = await layered()
    expect((await a.tab.arrivals.makeAllEditable(['ann-1'])).ok).toBe(true)
    ai.split('job3', 0, ONE(), PLAN)
    ai.failNextFinished()
    await finished(a)
    const nodes = () => a.tab.editor.session.design().nodes
    expect(ai.finishes).toEqual(['job2'])
    expect(nodes()['job3-ann-1-0']).toBeDefined()

    a.tab.editor.core.perform('undo')
    await settleAll(a)
    for (const run of a.timers.splice(0)) run()
    await finished(a)
    expect(ai.finishes).toEqual(['job2', 'job3'])
    expect(nodes()['job3-ann-1-0']).toBeUndefined()
    expect(nodes()['job2-ann-1-0']).toBeDefined()
  })

  it('waits on another tab’s lease until lapse, skips changed/empty/unstored splits, and ends after 3 failed tries without re-uploading', async () => {
    // Wait for leased tab to lapse
    serve(WORDS)
    const ai = fakeAi()
    const a = await finishing(ai)
    await madeEditable(ai, a)
    ai.split('job2', 0, ONE(), PLAN)
    await ai.claim('job2', 'closed-tab')
    await pollAll(a.tab)
    await settleAll(a)
    expect(ai.finishes).toEqual([])
    ai.lapse()
    await pollAll(a.tab)
    await settleAll(a)
    expect(ai.finishes).toEqual(['job2'])

    // Picture changed meanwhile -> ends finish with no layers placed
    await endTabs()
    serve(WORDS)
    const ai2 = fakeAi()
    const a2 = await finishing(ai2)
    await madeEditable(ai2, a2)
    a2.tab.editor.session.run('node.update', {
      ids: [pictureLayerOf('ann-1')],
      patch: { fills: [{ type: 'image', assetId: 'other', fit: 'fill' }] },
    })
    ai2.split('job2', 0, ONE(), PLAN)
    await pollAll(a2.tab)
    await settleAll(a2)
    expect(ai2.finishes).toEqual(['job2'])
    expect(childrenOf(a2.tab.editor.session.design(), 'ann-1')).toHaveLength(1)

    // Empty split -> ends finish with picture visible; arrive === 'none' -> does not finish
    await endTabs()
    serve(WORDS)
    const ai3 = fakeAi()
    const a3 = await finishing(ai3)
    await madeEditable(ai3, a3)
    ai3.split('job2', 0, [splitLayer(0, 0, 0, 0)], PLAN)
    await pollAll(a3.tab)
    await settleAll(a3)
    expect(ai3.finishes).toEqual(['job2'])
    expect(a3.tab.editor.session.design().nodes[pictureLayerOf('ann-1')]?.props.visible).not.toBe(false)

    await endTabs()
    serve(WORDS)
    const ai4 = fakeAi()
    const a4 = await finishing(ai4, 'ann', { arrive: () => Promise.resolve('none') })
    await madeEditable(ai4, a4)
    ai4.split('job2', 0, ONE(), PLAN)
    await pollAll(a4.tab)
    await settleAll(a4)
    expect(ai4.finishes).toEqual([])

    // Corrupt split part retries 3 times, uploads first part only once, then ends finish
    await endTabs()
    serve(WORDS)
    const ai5 = fakeAi()
    const a5 = await finishing(ai5)
    await madeEditable(ai5, a5)
    ai5.split('job2', 0, [splitLayer(0, 0, 512, 512), new Uint8Array([1, 2, 3])], PLAN)
    for (let tries = 0; tries < 3; tries++) {
      await pollAll(a5.tab)
      await settleAll(a5)
      for (const run of a5.timers.splice(0)) run()
      await settleAll(a5)
    }
    expect(ai5.parts).toHaveLength(1)
    expect(ai5.finishes).toEqual(['job2'])
    expect(childrenOf(a5.tab.editor.session.design(), 'ann-1')).toHaveLength(1)
  })
})
