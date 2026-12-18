import { afterEach, describe, expect, it } from 'vitest'

import { childrenOf, fittedText } from '@dazbee/doc'
import { pictureLayerOf, WAITING_FILL } from '@dazbee/schema'

import { WORDS } from '../test-actions.ts'
import type { PieceMatcher } from './piece-matcher.ts'
import { fakeAi } from './test-ai.ts'
import { ANN, BOB, endTabs, fillsOf, pictureOf, pollAll, serve, settle, tabOn, VIC } from './test-arrivals.ts'
import {
  BADGE_PIECES,
  BADGE_PLAN,
  finished,
  finishing,
  layersAnswer,
  liveText,
  madeEditable,
  matchers,
  NO_PICTURE,
  placed,
  PLAN,
  settleAll,
  splitLayer,
} from './test-layering-finish.ts'
import { startRound } from './test-round.ts'

describe('arrivals', () => {
  afterEach(endTabs)

  describe('editorArrivals', () => {
    describe('poll', () => {
      it('writes each picture made into its frame once, marks it written, and leaves it to no undo', async () => {
        serve(WORDS)
        const ai = fakeAi()
        const a = await tabOn(ai)
        await startRound(a, ai)
        await settle(a.arrivals)
        a.editor.session.run('node.rename', { id: 'a', name: 'Mine' })
        ai.make('job1', 0, 'pic1')

        await pollAll(a)

        expect(fillsOf(a.editor.session.design(), 'ann-1')).toEqual(pictureOf('pic1'))
        expect(fillsOf(a.editor.session.design(), 'ann-2')).toEqual([WAITING_FILL])
        expect(ai.marks).toEqual([{ frameId: 'ann-1', jobId: 'job1', callIndex: 1 }])
        expect(a.editor.core.undoName()).toBe('rename')
        a.editor.core.perform('undo')
        await settle(a.arrivals)
        expect(a.editor.session.design().nodes.a?.name).not.toBe('Mine')
        expect(fillsOf(a.editor.session.design(), 'ann-1')).toEqual(pictureOf('pic1'))
        // Read again, the call marked written is written no more.
        await pollAll(a)
        expect(ai.marks).toHaveLength(1)
      })

      it('fills a frame from two tabs as one picture, with no refusal told', async () => {
        serve(WORDS)
        const ai = fakeAi()
        const [a, b] = [await tabOn(ai), await tabOn(ai, 'bob', BOB)]
        await startRound(a, ai)
        await settle(a.arrivals, b.arrivals)
        ai.make('job1', 2, 'pic3')

        // Both read before either has marked the call.
        await Promise.all([a.arrivals.poll(), b.arrivals.poll()])
        await settle(a.arrivals, b.arrivals)

        for (const tab of [a, b]) {
          expect(fillsOf(tab.editor.session.design(), 'ann-3')).toEqual(pictureOf('pic3'))
          expect(tab.editor.told.filter(([notice]) => notice === 'rejected')).toEqual([])
        }
        expect(new Set(ai.marks.map((m) => m.frameId))).toEqual(new Set(['ann-3']))
      })

      it('writes no picture while the tab is offline, so none waits in its queue to land later', async () => {
        serve(WORDS)
        const ai = fakeAi()
        let online = false
        const a = await tabOn(ai, 'ann', ANN, { connected: () => online })
        await startRound(a, ai)
        await settle(a.arrivals)
        ai.make('job1', 0, 'pic1')
        await pollAll(a)
        expect(fillsOf(a.editor.session.design(), 'ann-1')).toEqual([WAITING_FILL])
        expect(ai.marks).toEqual([])
        online = true
        await pollAll(a)
        expect(fillsOf(a.editor.session.design(), 'ann-1')).toEqual(pictureOf('pic1'))
        expect(ai.marks).toHaveLength(1)
      })

      it('neither reads nor writes in a tab that may only view the design', async () => {
        serve(WORDS)
        const ai = fakeAi()
        const a = await tabOn(ai)
        await startRound(a, ai)
        await settle(a.arrivals)
        ai.make('job1', 0, 'pic1')
        const reads = ai.reads()

        const viewer = await tabOn(ai, 'viewer', VIC)
        await pollAll(viewer)

        expect(ai.reads()).toBe(reads)
        expect(fillsOf(viewer.editor.session.design(), 'ann-1')).toEqual([WAITING_FILL])
      })
    })
  })
})

describe('layering-finish', () => {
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
  })
})

describe('layering-finish-matched', () => {
  afterEach(endTabs)

  describe('editorLayeringFinish', () => {
    it('fits a live text to its words as the editor measures them', async () => {
      serve(WORDS)
      const ai = fakeAi()
      const a = await finishing(ai, 'ann', { matcher: matchers({ 0: layersAnswer(liveText()) }).matcher })
      await madeEditable(ai, a)
      ai.split('job2', 0, [NO_PICTURE], BADGE_PLAN, { pieces: BADGE_PIECES })
      await finished(a)

      // The matcher's box was 180 × 60 px of the picture; the editor's own measure of the words replaces it.
      const layer = a.tab.editor.session.design().nodes['job2-ann-1-0']
      const fitted = fittedText(layer, a.tab.editor.modules.scenes.measure())
      expect(fitted?.width).toBeGreaterThan(0)
      expect(layer?.props).toMatchObject({ width: fitted?.width, height: fitted?.height })
      expect(fitted?.height).not.toBeCloseTo(60 * (1080 / 1024), 0)
    })

    it('tries again when the matchers fail, and on the last try places every piece as a picture', async () => {
      serve(WORDS)
      const ai = fakeAi()
      let asks = 0
      const matcher: PieceMatcher = () => {
        asks++
        return Promise.reject(new Error('the matchers’ files did not come'))
      }
      const a = await finishing(ai, 'ann', { matcher })
      await madeEditable(ai, a)
      ai.split('job2', 0, [NO_PICTURE], BADGE_PLAN, { pieces: BADGE_PIECES })
      await pollAll(a.tab)
      await settleAll(a)
      expect(asks).toBe(1)
      expect(childrenOf(a.tab.editor.session.design(), 'ann-1')).toHaveLength(1)
      expect(a.finish.lifting()).toEqual([])

      for (const run of a.timers.splice(0)) run()
      await settleAll(a)
      expect(asks).toBe(2)
      expect(ai.finishes).toEqual([])

      for (const run of a.timers.splice(0)) run()
      await settleAll(a)
      expect(asks).toBe(3)
      expect(ai.finishes).toEqual(['job2'])
      expect(placed(a.tab, 'ann-1').map((layer) => layer.name)).toEqual(['Backdrop', 'Badge', 'Headline'])
      const design = a.tab.editor.session.design()
      expect(design.nodes['job2-ann-1-0']?.props).toMatchObject({ fills: [{ type: 'image', assetId: 'cut-e1' }] })
    })

    it('stops the matchers and the lifting when the editor ends, with nothing placed', async () => {
      serve(WORDS)
      const ai = fakeAi()
      const stops: AbortSignal[] = []
      const matcher: PieceMatcher = (_frame, signal) => {
        stops.push(signal)
        return new Promise(() => {})
      }
      const a = await finishing(ai, 'ann', { matcher })
      await madeEditable(ai, a)
      ai.split('job2', 0, [NO_PICTURE], BADGE_PLAN, { pieces: BADGE_PIECES })
      await pollAll(a.tab)
      await expect.poll(() => a.finish.lifting()).toHaveLength(1)

      a.end()
      await a.finish.settled()
      expect(stops[0]?.aborted).toBe(true)
      expect(a.finish.lifting()).toEqual([])
      expect(ai.finishes).toEqual([])
      expect(childrenOf(a.tab.editor.session.design(), 'ann-1')).toHaveLength(1)
    })
  })
})
