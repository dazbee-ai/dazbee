import { afterEach, describe, expect, it } from 'vitest'

import { WORDS } from '../test-actions.ts'
import { fakeAi } from './test-ai.ts'
import { endTabs, fillsOf, pictureOf, pollAll, serve, settle, tabOn } from './test-arrivals.ts'
import { startRound } from './test-round.ts'

afterEach(endTabs)

describe('editorArrivals', () => {
  it('writes the new version of a refine already running into its layer once, as no undo step', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await tabOn(ai)
    await startRound(a, ai)
    await settle(a.arrivals)
    ai.make('job1', 0, 'pic1')
    await pollAll(a)
    // A refine started before the editor stopped starting them.
    await ai.start({
      kind: 'refine',
      designId: 'd',
      frameId: 'ann-1',
      pictureLayerId: 'ann-1-picture',
      pictureAssetId: 'pic1',
      message: 'Make the price bigger',
      size: { width: 1080, height: 1080 },
    })
    await pollAll(a)
    expect(a.arrivals.waiting()).toContain('ann-1')
    a.editor.session.run('node.rename', { id: 'a', name: 'Mine' })

    ai.makeCall('job2', 1, 'pic2')
    await pollAll(a)
    expect(fillsOf(a.editor.session.design(), 'ann-1')).toEqual(pictureOf('pic2'))
    expect(ai.marks.at(-1)).toEqual({ frameId: 'ann-1', jobId: 'job2', callIndex: 1 })
    expect(a.arrivals.waiting()).not.toContain('ann-1')
    // Undo takes back the rename and leaves the new version.
    a.editor.core.perform('undo')
    await settle(a.arrivals)
    expect(fillsOf(a.editor.session.design(), 'ann-1')).toEqual(pictureOf('pic2'))
  })

  it('lands a tracked step as a step of its own after a gesture opened before its turn came', async () => {
    serve(WORDS)
    const ai = fakeAi()
    const a = await tabOn(ai)
    const session = a.editor.session
    const landed = a.arrivals.landTracked(() => session.run('node.rename', { id: 'a', name: 'Retried' }))
    // A drag begins before the tracked step's turn comes, and lasts past it.
    const drag = session.beginGesture('move')
    session.run('node.rename', { id: 'b', name: 'Dragged' })
    await new Promise((resolve) => setTimeout(resolve, 5))
    drag.end()
    expect(await landed).toBe('saved')

    expect(a.editor.core.undoName()).toBe('retryLayers')
    a.editor.core.perform('undo')
    expect(session.design().nodes['a']?.name).not.toBe('Retried')
    expect(session.design().nodes['b']?.name).toBe('Dragged')
    expect(a.editor.core.undoName()).toBe('move')
  })
})
