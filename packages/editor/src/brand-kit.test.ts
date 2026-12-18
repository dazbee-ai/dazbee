import { describe, expect, it } from 'vitest'

import { type ResourceBytes } from '@dazbee/renderer'
import { type DesignInput, type TextLook, type Variables } from '@dazbee/schema'

import { type BrandKitDeps, editorBrandKit } from './brand-kit.ts'
import { SHIPPED_FAMILIES } from './font-loads.ts'
import { sessionOf } from './layers/test-boxes.ts'
import { editorSelection } from './selection.ts'

describe('brand-kit', () => {
  const STYLE = { fontFamily: 'Noto Sans', fontSize: 20, color: '#000000FF' }
  /** One page with one frame: a square, a text, and a text bound to the brand's heading font. */
  const DESIGN: DesignInput = {
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: { sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' } },
    nodes: {
      a: {
        type: 'graphic',
        parentId: 'sq',
        link: 'a',
        index: 'a0',
        name: 'Square',
        props: { x: 0, y: 0, width: 100, height: 100, shape: { kind: 'rect' }, fills: [] },
      },
      words: {
        type: 'text',
        parentId: 'sq',
        link: 'words',
        index: 'a1',
        name: 'Words',
        props: { x: 0, y: 200, width: 200, height: 40, text: 'Hello', boxMode: 'fixed', style: STYLE },
      },
      heading: {
        type: 'text',
        parentId: 'sq',
        link: 'heading',
        index: 'a2',
        name: 'Heading',
        props: { x: 0, y: 300, width: 200, height: 40, text: 'Title', boxMode: 'fixed', style: STYLE },
        bindings: { fontFamily: 'brand:heading' },
      },
      photo: {
        type: 'graphic',
        parentId: 'sq',
        link: 'photo',
        index: 'a3',
        name: 'Photo',
        props: {
          ...{ x: 0, y: 400, width: 100, height: 100, shape: { kind: 'rect' } },
          fills: [{ type: 'image', assetId: 'photo', fit: 'fill', opacity: 1 }],
        },
      },
    },
  }
  /** The Headline text style's look, in the kit's heading family. */
  const HEADLINE: TextLook = {
    fontFamily: 'Noto Sans',
    fontWeight: 700,
    fontStyle: 'normal',
    lineHeight: 1.1,
    letterSpacing: { unit: 'percent', value: -1 },
  }
  const KIT: Variables = {
    'brand:primary': '#FF0000FF',
    'brand:heading': 'Noto Sans',
    'brand:logo': 'logo-1',
    'brand:headline': HEADLINE,
  }

  /**
   * The brand kit on a real session and selection, with bytes that gain a family's files when its
   * load is let go, unless it is one of `failing`, logging what it asks of resources, the view and typing.
   */
  function harness(failing: string[] = [], design = DESIGN) {
    const session = sessionOf(design)
    const log: string[] = []
    const selection = editorSelection({ drawn: () => session.design(), frames: () => [], changed: () => {} })
    let bytes: ResourceBytes = { fonts: [], fallbackFamilies: [], images: {}, variables: KIT }
    /** Lets every family load asked for so far arrive. */
    const arrivals: (() => void)[] = []
    const arrive = () => {
      for (const done of arrivals.splice(0)) done()
    }
    const deps: BrandKitDeps = {
      session,
      resources: {
        bytes: () => bytes,
        setVariables: (variables) => {
          log.push('setVariables')
          bytes = { ...bytes, variables }
        },
        loadUses: (uses) => {
          const families = [...new Set(uses.map((use) => use.family))]
          log.push(`load ${families.join(',')}`)
          // The fonts we ship are here already.
          if (families.every((family) => SHIPPED_FAMILIES.has(family))) return Promise.resolve()
          return new Promise<void>((resolve) =>
            arrivals.push(() => {
              for (const family of families)
                if (!failing.includes(family))
                  bytes = { ...bytes, fonts: [...bytes.fonts, { family, bytes: new Uint8Array() }] }
              resolve()
            }),
          )
        },
        drawable: (family) => SHIPPED_FAMILIES.has(family) || bytes.fonts.some((font) => font.family === family),
      },
      view: { redraw: () => log.push('redraw') },
      selection,
      typing: { fitText: (id) => log.push(`fit ${id}`) },
      signal: new AbortController().signal,
    }
    const kit = editorBrandKit(deps)
    const select = (ids: string[]) => selection.select(ids, 'sq')
    return { kit, session, log, select, arrive }
  }

  describe('editorBrandKit', () => {
    describe('setVariables', () => {
      it('gives bound properties the new values, loads the brand fonts and redraws', async () => {
        const { kit, session, log, arrive } = harness()
        const done = kit.setVariables({ ...KIT, 'brand:heading': 'Inter' })
        arrive()
        await done
        expect(log.slice(0, 3)).toEqual(['setVariables', 'load Inter,Noto Sans', 'redraw'])
        expect(session.design().nodes.heading?.props).toMatchObject({ style: { fontFamily: 'Inter' } })
      })
    })

    describe('bindSelection', () => {
      it('binds a text’s colour and any other layer’s fill to a brand colour, in one undo step', () => {
        const { kit, session, select } = harness()
        select(['a', 'words'])
        expect(kit.bindSelection('color', 'brand:primary')).toBe(2)
        expect(session.design().nodes.a?.bindings).toEqual({ fill: 'brand:primary' })
        expect(session.design().nodes.words?.bindings).toEqual({ textColor: 'brand:primary' })
        session.undo()
        expect(session.design().nodes.a?.bindings).toBeUndefined()
        expect(session.design().nodes.words?.bindings).toBeUndefined()
      })

      it('binds only text to a brand font, fitting it in its new family', () => {
        const { kit, session, log, select } = harness()
        select(['a', 'words'])
        expect(kit.bindSelection('font', 'brand:heading')).toBe(1)
        expect(session.design().nodes.words?.bindings).toEqual({ fontFamily: 'brand:heading' })
        expect(log).toEqual(['fit words'])
      })

      it('unbinds a fill and a text whose stored colours lag the kit, storing the kit’s colour each showed', () => {
        const { kit, session, select } = harness()
        session.run('node.bind', { ids: ['a'], property: 'fill', ref: 'brand:primary', value: '#123456FF' })
        session.run('node.bind', { ids: ['words'], property: 'textColor', ref: 'brand:primary', value: '#123456FF' })
        select(['a', 'words'])
        expect(kit.bindSelection('color', null)).toBe(2)
        const { a, words } = session.design().nodes
        expect(a).toMatchObject({ props: { fills: [{ color: '#FF0000FF' }] } })
        expect(words).toMatchObject({ props: { style: { color: '#FF0000FF' } } })
        expect([a?.bindings, words?.bindings]).toEqual([undefined, undefined])
      })

      it('binds the picture of the selected layers that show one to the logo, in one undo step, and unbinds it', () => {
        const { kit, session, select } = harness()
        select(['a', 'words', 'photo'])
        expect(kit.bindSelection('image', 'brand:logo')).toBe(1)
        expect(session.design().nodes.photo).toMatchObject({
          bindings: { image: 'brand:logo' },
          props: { fills: [{ type: 'image', assetId: 'logo-1' }] },
        })
        expect([session.design().nodes.a?.bindings, session.design().nodes.words?.bindings]).toEqual([
          undefined,
          undefined,
        ])
        select(['photo'])
        expect(kit.bindSelection('image', null)).toBe(1)
        expect(session.design().nodes.photo?.bindings).toBeUndefined()
        session.undo()
        session.undo()
        expect(session.design().nodes.photo).toMatchObject({ props: { fills: [{ assetId: 'photo' }] } })
        expect(session.design().nodes.photo?.bindings).toBeUndefined()
      })
    })

    describe('refitBrandText', () => {
      it('gives text bound to a brand font the kit’s new family once its files are here, a change no one undoes', async () => {
        const { kit, session, log, arrive } = harness()
        const unbound = session.design().nodes.words
        const done = kit.setVariables({ ...KIT, 'brand:heading': 'Inter' })
        expect(session.design().nodes.heading?.props).toMatchObject({ style: { fontFamily: 'Noto Sans' } })
        arrive()
        await done
        expect(session.design().nodes.heading?.props).toMatchObject({ style: { fontFamily: 'Inter' } })
        expect(session.design().nodes.words).toEqual(unbound)
        expect(log).toContain('fit heading')
        expect(session.canUndo()).toBe(false)
      })
    })

    describe('followBrandLogo', () => {
      it('gives pictures bound to the logo the kit’s new logo, a change no one undoes, so a crop acts on the picture drawn', () => {
        const { kit, session, select } = harness()
        select(['photo'])
        kit.bindSelection('image', 'brand:logo')
        const unbound = session.design().nodes.a
        void kit.setVariables({ ...KIT, 'brand:logo': 'logo-2' })
        expect(session.design().nodes.photo).toMatchObject({
          bindings: { image: 'brand:logo' },
          props: { fills: [{ type: 'image', assetId: 'logo-2' }] },
        })
        expect(session.design().nodes.a).toEqual(unbound)
        // The binding is one step to undo, and the new logo no one's.
        session.undo()
        expect(session.design().nodes.photo?.bindings).toBeUndefined()
        expect(session.canUndo()).toBe(false)
      })
    })
  })
})
