import { describe, expect, it } from 'vitest'

import type { DesignInput } from '@dazbee/schema'

import { testEditor } from '../test-editor.ts'

/** One line of text in a square frame. */
const HEADLINE: DesignInput = {
  meta: { designId: 'd', name: 'D' },
  pages: { p1: { name: 'One', order: 'a0' } },
  frames: { sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' } },
  nodes: {
    headline: {
      type: 'text',
      parentId: 'sq',
      link: 'headline',
      index: 'a0',
      name: 'Headline',
      props: {
        x: 80,
        y: 100,
        width: 920,
        height: 160,
        text: 'Fresh roast',
        style: { fontFamily: 'Noto Sans', fontSize: 96, fontWeight: 400, color: '#15121AFF' },
      },
    },
  },
}

describe('typing on a var:*-bound text with a variant shown', () => {
  it('writes a Frame override without detaching the binding', async () => {
    const editor = await testEditor(HEADLINE)
    try {
      const { core } = editor
      const frameId = 'sq'
      core.session.run('node.bind', {
        ids: ['headline'],
        property: 'text',
        ref: 'var:product_name',
        value: 'Fallback',
      })
      await core.setVariantVariables({ [frameId]: { 'var:product_name': 'Matcha Latte' } }, [], 'row_1')
      core.redraw()

      core.select(['headline'])
      editor.press('goIn')
      editor.keys.press('End')
      editor.keys.press('!')
      editor.keys.press('Escape')

      const design = core.session.design()
      expect(design.nodes.headline?.bindings?.text).toBe('var:product_name')
      expect(design.nodes.headline?.type === 'text' ? design.nodes.headline.props.text : '').toBe('Fallback')
      expect(design.meta.variants?.frameOverrides?.row_1?.[frameId]?.product_name).toBe('Matcha Latte!')
    } finally {
      editor.end()
    }
  })
})
