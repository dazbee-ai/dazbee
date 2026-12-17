import { describe, expect, it } from 'vitest'

import { BoardState } from '@dazbee/doc/board-sync'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { blankBoardContent, type BoardChange, type BoardContent } from '@dazbee/schema'

import { heapGrowth } from '../canvas/test-images.ts'
import { buildPullColoursChanges, mainColours, samplePixels } from './pull-colours.ts'

const ck = await loadCanvasKit()
const pixels = (runs: readonly [readonly [number, number, number, number], number][]) =>
  new Uint8Array(runs.flatMap(([rgba, n]) => Array.from({ length: n }, () => [...rgba]).flat()))

describe('mainColours & samplePixels', () => {
  it('ranks opaque dominant colours, skips transparent pixels, and downsamples PNG bytes via CanvasKit', () => {
    expect(
      mainColours(
        pixels([
          [[242, 179, 61, 255], 40],
          [[46, 94, 58, 255], 30],
          [[246, 235, 217, 255], 15],
          [[200, 85, 61, 255], 10],
          [[31, 42, 68, 255], 5],
        ]),
      ),
    ).toEqual(['#F2B33D', '#2E5E3A', '#F6EBD9', '#C8553D', '#1F2A44'])
    expect(
      mainColours(
        pixels([
          [[255, 0, 0, 255], 4],
          [[0, 0, 255, 0], 100],
        ]),
      ),
    ).toEqual(['#FF0000'])
    expect(mainColours(new Uint8Array())).toEqual([])
    expect(mainColours(pixels([[[255, 0, 0, 255], 4]]), 0)).toEqual([])
    expect(mainColours(pixels([[[255, 0, 0, 255], 4]]), -2)).toEqual([])

    const surface = ck.MakeSurface(200, 100)
    if (!surface) throw new Error('no surface')
    const paint = new ck.Paint()
    paint.setColor(ck.Color(46, 94, 58, 1))
    surface.getCanvas().drawRect(ck.XYWHRect(0, 0, 200, 100), paint)
    const png = surface.makeImageSnapshot().encodeToBytes()
    if (!png) throw new Error('no png')
    const sampled = samplePixels(ck, png)
    expect(sampled?.length).toBe(64 * 32 * 4)
    expect(mainColours(sampled ?? new Uint8Array())).toEqual(['#2E5E3A'])
    expect(samplePixels(ck, new Uint8Array([1, 2, 3]))).toBeNull()
  })

  it('frees the memory each picture is sampled in', async () => {
    const surface = ck.MakeSurface(64, 64)
    if (!surface) throw new Error('no surface')
    surface.getCanvas().clear(ck.Color(46, 94, 58, 1))
    const snapshot = surface.makeImageSnapshot()
    const png = snapshot.encodeToBytes()
    snapshot.delete()
    surface.dispose()
    if (!png) throw new Error('no png')
    // Each picture is sampled on 64 × 64 × 4 bytes: 10,000 samples would keep 164 MB if they were not freed.
    expect(await heapGrowth(() => samplePixels(ck, png), 10_000)).toBeLessThan(16_000_000)
  })
})

describe('buildPullColoursChanges', () => {
  it('places swatches beside the picture in its section and returns empty for a missing id', () => {
    const content: BoardContent = {
      ...blankBoardContent(),
      pictures: {
        p: {
          x: 100,
          y: 50,
          width: 300,
          height: 200,
          order: 'a0',
          name: 'P',
          assetId: 'x',
          pageId: 'p1',
          sectionId: 's1',
        },
      },
      sections: { s1: { title: 'S', order: 'a0', pageId: 'p1', x: 0, y: 0, width: 1200, height: 600 } },
    }
    let n = 0
    const made = buildPullColoursChanges(content, 'p', ['#F2B33D', '#2E5E3A'], () => `w${++n}`)
    const state = BoardState.fromRecords(content)
    state.apply(made.changes as BoardChange[], 'strict')
    const after = state.toContent()
    expect(made.ids).toEqual(['w1', 'w2'])
    expect(after.notes.w1).toMatchObject({ kind: 'swatch', ink: '#F2B33D', x: 420, y: 50, width: 72, sectionId: 's1' })
    expect(after.notes.w2).toMatchObject({ ink: '#2E5E3A', x: 502 })
    expect(buildPullColoursChanges(content, 'gone', ['#000000'], () => 'x').changes).toEqual([])
  })
})
