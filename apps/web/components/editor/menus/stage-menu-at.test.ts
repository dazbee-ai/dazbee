// Stage right-click hit-testing and view-only menu gating against shared real editor instances in Node.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Editor } from '@dazbee/editor'
import { type TestEditor, testEditor } from '@dazbee/editor/test-editor'
import { frameDesign, type Seeded } from '@dazbee/editor/test-matrix'
import { CONNECTED, curvePoint, labelPoint, linePoint, SECTIONS } from '@dazbee/editor/test-sections'
import type { DesignInput } from '@dazbee/schema'

import { rightClickAt } from './stage-menu-at.ts'

const BLUE = { type: 'solid' as const, color: '#2F6BFFFF' }
const shape = (parentId: string, visible = true): Seeded => ({
  type: 'graphic',
  parentId,
  index: 'a0',
  name: 'Shape',
  props: { x: 100, y: 100, width: 100, height: 100, shape: { kind: 'rect' }, fills: [BLUE], visible },
})
const SQUARE = frameDesign({ name: 'Right-click', nodes: { box: shape('sq') } })
const DESIGN = {
  ...SQUARE,
  frames: {
    ...SQUARE.frames,
    apart: { pageId: 'p1', name: 'Apart', width: 500, height: 500, x: 0, y: 1300, order: 'a1' },
  },
  nodes: { ...SQUARE.nodes, gone: { ...shape('apart', false), link: 'gone' } },
} as DesignInput
const NO_LABEL = { labelFrameId: undefined }
const READ_ONLY = { readOnly: () => true, onChange: () => () => {} }

function asEditor({ core }: TestEditor): Editor {
  return {
    ...core,
    screenPoint: (x: number, y: number, frameId?: string) => core.stagePoint(x, y, frameId),
  } as unknown as Editor
}

describe('rightClickAt', () => {
  let sectionsEd: TestEditor
  let connectedEd: TestEditor
  let designEd: TestEditor
  let plainEd: TestEditor

  beforeAll(async () => {
    ;[sectionsEd, connectedEd, designEd, plainEd] = await Promise.all([
      testEditor(SECTIONS),
      testEditor(CONNECTED),
      testEditor(DESIGN),
      testEditor(SQUARE),
    ])
  })
  afterAll(() => {
    for (const t of [sectionsEd, connectedEd, designEd, plainEd]) t.end()
  })

  it('picks section title/outline, prefers frame label over section title, and picks connector off-frame', () => {
    const sEditor = asEditor(sectionsEd)
    sectionsEd.core.select(['dot'])
    const title = labelPoint(sectionsEd.core, 'f1')
    expect(rightClickAt(sEditor, title, { labelFrameId: undefined, titled: 'sale' })).toMatchObject({
      on: 'section',
      sectionId: 'sale',
      frameId: null,
    })
    expect([sectionsEd.core.pickedSection(), sectionsEd.core.selection()]).toEqual(['sale', []])
    expect(rightClickAt(sEditor, linePoint(sectionsEd.core, 'solo'), NO_LABEL)).toMatchObject({
      on: 'section',
      sectionId: 'solo',
    })
    expect(rightClickAt(sEditor, title, { labelFrameId: 'f1', titled: 'sale' })).toMatchObject({
      on: 'frame',
      frameId: 'f1',
    })

    const cEditor = asEditor(connectedEd)
    expect(rightClickAt(cEditor, curvePoint(connectedEd.core, 'link', 0.05), NO_LABEL)).toMatchObject({
      on: 'connector',
      connectorId: 'link',
      frameId: null,
    })
    expect(rightClickAt(cEditor, curvePoint(connectedEd.core, 'link', 0.5), NO_LABEL)).toMatchObject({
      on: 'frame',
      frameId: 'f4',
    })
  })

  it('picks frame on empty area or label (clearing selection), layer on shape, and canvas Show hidden layers', () => {
    const editor = asEditor(designEd)
    designEd.core.select(['box'])
    const empty = designEd.core.stagePoint(800, 800, 'sq')
    expect(rightClickAt(editor, empty, NO_LABEL)).toEqual({
      at: empty,
      on: 'frame',
      frameId: 'sq',
      layers: [],
      hidden: true,
    })
    expect([designEd.core.pickedFrame(), designEd.core.selection()]).toEqual(['sq', []])

    const onShape = designEd.core.stagePoint(150, 150, 'sq')
    expect(rightClickAt(editor, onShape, { labelFrameId: 'apart' })).toMatchObject({ on: 'frame', frameId: 'apart' })
    expect(rightClickAt(editor, onShape, NO_LABEL)).toEqual({
      at: onShape,
      on: 'layer',
      frameId: null,
      layers: [{ id: 'box', depth: 0, frameId: 'sq' }],
      hidden: true,
    })

    const beside = designEd.core.stagePoint(1200, 100, 'sq')
    expect(rightClickAt(editor, beside, NO_LABEL)).toEqual({
      at: beside,
      on: 'canvas',
      frameId: null,
      layers: [],
      hidden: true,
    })
    expect(rightClickAt(asEditor(plainEd), plainEd.core.stagePoint(1200, 100, 'sq'), NO_LABEL)).toBeNull()
  })

  it('enforces view-only restrictions: no section actions, no connector pick, but allows Show hidden layers on canvas', async () => {
    const [roSec, roConn, roDes] = await Promise.all([
      testEditor(SECTIONS, { access: READ_ONLY }),
      testEditor(CONNECTED, { access: READ_ONLY }),
      testEditor(DESIGN, { access: READ_ONLY }),
    ])
    try {
      expect(rightClickAt(asEditor(roSec), linePoint(roSec.core, 'solo'), NO_LABEL)).toBeNull()
      expect(roSec.core.pickedSection()).toBe('solo')
      rightClickAt(asEditor(roConn), curvePoint(roConn.core, 'link', 0.05), NO_LABEL)
      expect(roConn.core.pickedConnector()).toBeNull()
      const below = roDes.core.stagePoint(250, 600, 'apart')
      expect(rightClickAt(asEditor(roDes), below, NO_LABEL)).toEqual({
        at: below,
        on: 'canvas',
        frameId: null,
        layers: [],
        hidden: true,
      })
    } finally {
      for (const t of [roSec, roConn, roDes]) t.end()
    }
  })
})
