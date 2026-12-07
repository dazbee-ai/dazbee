import { afterEach, describe, expect, it } from 'vitest'

import type { DesignInput } from '@dazbee/schema'

import { toScreen } from '../../canvas/camera.ts'
import { type TestEditor, testEditor } from '../../test-editor.ts'
import { outlineOf, placeOf, SECTIONS } from '../../test-sections.ts'

let opened: TestEditor | null = null
afterEach(() => {
  opened?.end()
  opened = null
})

async function open(design: DesignInput) {
  opened = await testEditor(design)
  return opened
}

/** Drags with the tool in use between two page points. */
function dragOnPage(editor: TestEditor, from: { x: number; y: number }, to: { x: number; y: number }) {
  const camera = editor.core.camera()
  editor.mouse.drag(toScreen(camera, from), toScreen(camera, to))
}

describe('a frame drawn with the Frame tool', () => {
  it('joins the section whose outline holds its middle, and one drawn outside joins none', async () => {
    const editor = await open(SECTIONS)
    const { core } = editor
    const before = new Set(Object.keys(core.design().frames))
    const made = () => Object.keys(core.design().frames).filter((id) => !before.has(id))
    // Below Sale's frames, inside its outline: the outline reaches 24 screen px below them.
    const sale = outlineOf(core, 'sale')
    const camera = core.camera()
    const bottom = (sale.y + sale.height - 4 - camera.y) / camera.zoom
    editor.press('toolFrame')
    dragOnPage(editor, { x: 100, y: bottom - 20 }, { x: 300, y: bottom + 20 })
    const [inside] = made()
    expect(placeOf(core, inside ?? '')?.sectionId).toBe('sale')
    before.add(inside ?? '')
    editor.press('toolFrame')
    dragOnPage(editor, { x: 100, y: 1500 }, { x: 300, y: 1700 })
    const [outside] = made()
    expect(outside).toBeDefined()
    expect(placeOf(core, outside ?? '')?.sectionId).toBeUndefined()
  })
})

describe('Add a frame', () => {
  it("adds to the picked frame's section, beside it, and as before with a frame in none picked", async () => {
    const editor = await open(SECTIONS)
    const { core } = editor
    core.pickFrame('f2')
    const id = core.addFrame({ width: 300, height: 250 }) ?? ''
    expect(placeOf(core, id)?.sectionId).toBe('sale')
    core.pickFrame('f3')
    const loose = core.addFrame({ width: 300, height: 250 }) ?? ''
    expect(placeOf(core, loose)?.sectionId).toBeUndefined()
  })
})

describe('fitSection', () => {
  it("fits a section's frames in view", async () => {
    const editor = await open(SECTIONS)
    const { core } = editor
    core.fitSection('solo')
    const box = outlineOf(core, 'solo')
    expect(box.x).toBeGreaterThanOrEqual(0)
    // Its title is in view too, above the frames.
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(core.viewport().width)
    // One 400 px frame fills far more of the stage than the five did.
    expect(box.width).toBeGreaterThan(core.viewport().width / 3)
  })
})
