import { describe, expect, it } from 'vitest'

import { readDesign } from '../store.ts'
import { openTestSession, testDesign } from '../test-design.ts'
import { openTestStore } from '../test-store.ts'

function open() {
  const store = openTestStore(testDesign())
  const tab = openTestSession(store)
  const design = () => readDesign(store)
  return { store, tab, design }
}

describe('variants commands', () => {
  it('attaches and detaches a brand feed cleanly with undo/redo', () => {
    const { tab, design } = open()
    tab.run('variants.attachFeed', { feedId: 'feed_drinks' })
    expect(design().meta.variants).toEqual({ feedId: 'feed_drinks' })

    tab.run('variants.detachFeed', {})
    expect(design().meta.variants).toBeUndefined()

    tab.undo()
    expect(design().meta.variants).toEqual({ feedId: 'feed_drinks' })

    tab.undo()
    expect(design().meta.variants).toBeUndefined()
  })

  it('sets, promotes, and resets 3-tier Design and Frame overrides with pruning and undo/redo', () => {
    const { tab, design } = open()
    tab.run('variants.attachFeed', { feedId: 'feed_drinks' })
    tab.run('variants.setOverride', { variantId: 'r2', variableId: 'price', value: '$4.99' })
    tab.run('variants.setOverride', {
      variantId: 'r2',
      frameId: 'banner',
      variableId: 'photo',
      value: 'asset_matcha_9x16',
    })

    expect(design().meta.variants?.designOverrides).toEqual({ r2: { price: '$4.99' } })
    expect(design().meta.variants?.frameOverrides).toEqual({ r2: { banner: { photo: 'asset_matcha_9x16' } } })

    // Apply to all sizes also replaces a competing value on another size.
    tab.run('variants.setOverride', { variantId: 'r2', frameId: 'sq', variableId: 'photo', value: 'asset_square' })
    // Promote Frame override -> Design override ("Apply to all frames")
    tab.run('variants.promoteOverride', { variantId: 'r2', frameId: 'banner', variableId: 'photo' })
    expect(design().meta.variants?.designOverrides).toEqual({ r2: { price: '$4.99', photo: 'asset_matcha_9x16' } })
    expect(design().meta.variants?.frameOverrides).toBeUndefined()

    // Reset back to feed
    tab.run('variants.resetOverride', { variantId: 'r2', variableId: 'photo' })
    expect(design().meta.variants?.designOverrides).toEqual({ r2: { price: '$4.99' } })

    // Undo restores promoted override and frame override cleanly
    tab.undo()
    expect(design().meta.variants?.designOverrides?.r2?.photo).toBe('asset_matcha_9x16')
    tab.undo()
    expect(design().meta.variants?.frameOverrides?.r2?.banner?.photo).toBe('asset_matcha_9x16')
  })

  it('manages design-local variables and rows without mutating any feed', () => {
    const { tab, design } = open()
    tab.run('variants.upsertLocalVariable', { id: 'name', name: 'Product Name', type: 'text' })
    tab.run('variants.upsertLocalRow', { id: 'r1', values: { name: 'Yuzu Tonic' } })
    expect(design().meta.variants?.localVariables).toEqual([{ id: 'name', name: 'Product Name', type: 'text' }])
    expect(design().meta.variants?.localRows).toEqual([{ id: 'r1', values: { name: 'Yuzu Tonic' } }])

    tab.run('variants.removeLocalRow', { id: 'r1' })
    tab.run('variants.removeLocalVariable', { id: 'name' })
    expect(design().meta.variants).toBeUndefined()

    tab.undo()
    tab.undo()
    expect(design().meta.variants?.localRows).toEqual([{ id: 'r1', values: { name: 'Yuzu Tonic' } }])
  })
})

describe('var:* binding across linked copies and bound-edits split', () => {
  it('binds a var:* ref across all unlocked linked copies in one step, while unbinding affects only the selected layer', () => {
    const { tab, design } = open()
    // In testDesign(), `headline` (in sq) and `banner-headline` (in banner) share the same link id.
    tab.run('node.bind', { ids: ['headline'], property: 'text', ref: 'var:product_name', value: 'Matcha Latte' })
    expect(design().nodes.headline?.bindings?.text).toBe('var:product_name')
    expect(design().nodes['banner-headline']?.bindings?.text).toBe('var:product_name')

    // Unbinding `headline` leaves `banner-headline` bound (single-size exception)
    tab.run('node.bind', { ids: ['headline'], property: 'text', ref: null })
    expect(design().nodes.headline?.bindings?.text).toBeUndefined()
    expect(design().nodes['banner-headline']?.bindings?.text).toBe('var:product_name')

    // Undo restores both
    tab.undo()
    expect(design().nodes.headline?.bindings?.text).toBe('var:product_name')
    tab.undo()
    expect(design().nodes.headline?.bindings?.text).toBeUndefined()
    expect(design().nodes['banner-headline']?.bindings?.text).toBeUndefined()
  })

  it('binds layer visibility (boolean) and frame background fill', () => {
    const { tab, design } = open()
    tab.run('node.bind', { ids: ['box'], property: 'visible', ref: 'var:sale_badge', value: false })
    expect(design().nodes.box?.bindings?.visible).toBe('var:sale_badge')
    expect(design().nodes.box?.props.visible).toBe(false)

    tab.run('frame.bind', { frameId: 'sq', property: 'fill', ref: 'var:bg', value: '#0E1A16FF' })
    expect(design().frames.sq?.bindings?.fill).toBe('var:bg')
    expect(design().frames.sq?.fills).toEqual([{ type: 'solid', color: '#0E1A16FF' }])

    tab.run('frame.bind', { frameId: 'sq', property: 'fill', ref: null })
    expect(design().frames.sq?.bindings).toBeUndefined()
  })

  it('keeps var:* bindings intact on hand edits while still auto-detaching brand:* bindings', () => {
    const { tab, design } = open()
    tab.run('node.bind', { ids: ['box'], property: 'fill', ref: 'var:brand_color', value: '#3BD188FF' })
    tab.run('node.update', { ids: ['box'], patch: { fills: [{ type: 'solid', color: '#FF0000FF' }] } })
    expect(design().nodes.box?.bindings?.fill).toBe('var:brand_color')

    tab.run('node.bind', { ids: ['box'], property: 'fill', ref: 'brand:primary', value: '#3355FFFF' })
    tab.run('node.update', { ids: ['box'], patch: { fills: [{ type: 'solid', color: '#00FF00FF' }] } })
    expect(design().nodes.box?.bindings?.fill).toBeUndefined()
  })

  it('syncs frame bindings per-property and auto-detaches brand:* frame bindings on frame.update', () => {
    const { tab, design } = open()
    tab.run('frame.bind', { frameId: 'sq', property: 'fill', ref: 'brand:primary', value: '#112233FF' })
    tab.run('frame.bind', { frameId: 'sq', property: 'image', ref: 'var:bg_img', value: 'asset_bg' })
    expect(design().frames.sq?.bindings).toEqual({ fill: 'brand:primary', image: 'var:bg_img' })

    // Editing frame fills auto-detaches brand:* fill while leaving var:* image intact.
    tab.run('frame.update', {
      frameId: 'sq',
      fills: [
        { type: 'solid', color: '#445566FF' },
        { type: 'image', assetId: 'asset_bg', fit: 'fill' },
      ],
    })
    expect(design().frames.sq?.bindings).toEqual({ image: 'var:bg_img' })

    // Unbinding the last frame binding clears the bindings key cleanly.
    tab.run('frame.bind', { frameId: 'sq', property: 'image', ref: null })
    expect(design().frames.sq?.bindings).toBeUndefined()
  })

  it('uses per-property lock checks in node.bind for text (content) and visible (none)', () => {
    const { tab, design } = open()
    // Content-locked text refuses text binding, while style-locked text allows it.
    tab.run('node.lock', { ids: ['headline'], lock: { content: true } })
    expect(() => tab.run('node.bind', { ids: ['headline'], property: 'text', ref: 'var:title', value: 'Hi' })).toThrow(
      /locked \(content\)/,
    )
    tab.run('node.lock', { ids: ['headline'], lock: { content: false, style: true } })
    tab.run('node.bind', { ids: ['headline'], property: 'text', ref: 'var:title', value: 'Hi' })
    expect(design().nodes.headline?.bindings?.text).toBe('var:title')

    // Style-locked graphic still allows visible binding because lockFor('visible') === null.
    tab.run('node.lock', { ids: ['box'], lock: { style: true } })
    tab.run('node.bind', { ids: ['box'], property: 'visible', ref: 'var:show_box', value: true })
    expect(design().nodes.box?.bindings?.visible).toBe('var:show_box')
  })
})
