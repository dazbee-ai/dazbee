import { afterEach, describe, expect, it } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'
import { type Client, derivedValues, fittedText, openClient, openSession } from '@dazbee/doc'
import { DesignState, firstSaved, openServer, type Outgoing, type Server } from '@dazbee/doc/sync'
import { openTestStore } from '@dazbee/doc/test-store'
import { loadFontFiles } from '@dazbee/fonts/node'
import type { Scene } from '@dazbee/renderer'
import {
  type DesignInput,
  type DesignRecords,
  type Layer,
  parseDesign,
  PROTOCOL,
  type ServerMessage,
  type TextProps,
} from '@dazbee/schema'

import { pageFrames } from '../canvas/frames.ts'
import type { FontSources, ListedFace } from '../font-loads.ts'
import { editorLayerEdits } from '../layer-edits.ts'
import { measure, testBoxes } from '../layers/test-boxes.ts'
import type { EditorResources } from '../resources.ts'
import { editorSelection } from '../selection.ts'
import { COPIES, everyCopy, WORDS } from '../test-actions.ts'
import { shippedOnly } from '../test-catalog.ts'
import { type TestEditor, testEditor } from '../test-editor.ts'
import { fieldChange, fieldEdit, type FieldState, fieldText } from './field-change.ts'
import { editorFitText } from './fit-text.ts'
import { backspaceStep, styleWrite } from './text-edit.ts'
import { editorTextStyles } from './text-styles.ts'
import { editorTyping } from './typing.ts'

describe('field-change', () => {
  const field = (value: string, start = value.length, end = start): FieldState => ({ value, start, end })

  describe('fieldText', () => {
    it('holds the selected range and the text around it, at the text’s start and end', () => {
      expect(fieldText('Big sale', { start: 4, end: 8 })).toEqual(field('Big sale', 4, 8))
      expect(fieldText('Big sale', { start: 0, end: 0 })).toEqual(field('Big sale', 0))
      expect(fieldText('Big sale', { start: 8, end: 8 })).toEqual(field('Big sale', 8))
      expect(fieldText('', { start: 0, end: 0 })).toEqual(field(''))
    })

    it('cuts the text around it at grapheme edges, never inside an emoji, a flag, a conjunct or a surrogate pair', () => {
      // Each lies across the 1,000th unit on both sides of the caret.
      for (const grapheme of ['\u{1F44D}\u{1F3FD}', '\u{1F1EE}\u{1F1F3}', 'क्ष', '\u{1F600}']) {
        const before = `x${grapheme}${'a'.repeat(999)}`
        const caret = before.length
        const held = fieldText(`${before}${'b'.repeat(999)}${grapheme}y`, { start: caret, end: caret })
        expect(held, grapheme).toEqual(field(`${'a'.repeat(999)}${'b'.repeat(999)}`, 999))
      }
    })
  })

  describe('fieldChange', () => {
    it('reads an insert at the caret once, and nothing more once what the field holds moves on to it', () => {
      const given = field('')
      const typed = field('a')
      expect(fieldChange(given, typed)).toEqual({ start: 0, end: 0, text: 'a', caret: 1 })
      expect(fieldChange(typed, typed)).toBeNull()
    })

    it('never cuts an emoji in two at either end of a change', () => {
      expect(fieldChange(field('😀'), field('😃'))).toEqual({ start: 0, end: 2, text: '😃', caret: 2 })
      // U+1F600 and U+1FA00 end in the same UTF-16 unit.
      expect(fieldChange(field('\u{1F600}', 0), field('\u{1FA00}', 2))).toEqual({
        start: 0,
        end: 2,
        text: '\u{1FA00}',
        caret: 2,
      })
    })
  })

  describe('fieldEdit', () => {
    it('places a change through another tab’s edit between it and the caret, keeping both', () => {
      // "there" deleted by another tab, then "these" picked for it: inserted where it was.
      const given = field('Hello there you', 11)
      const place = { text: 'Hello  you', from: 0, to: 10 }
      const ends = { start: 6, end: 6 }
      expect(fieldEdit(given, ends, field('Hello these you', 11), 10, 'these', place)).toMatchObject({
        range: { start: 6, end: 6 },
        typed: 'these',
        selection: { start: 11, end: 11 },
      })
      // "Hello" made "Hi" by another tab, before the word: the word is found where it moved to.
      const before = { text: 'Hi there you', from: 0, to: 12 }
      expect(fieldEdit(given, { start: 8, end: 8 }, field('Hello these you', 11), 12, 'these', before)).toMatchObject({
        range: { start: 3, end: 8 },
        typed: 'these',
      })
    })
  })
})

describe('text-edit', () => {
  describe('text editing', () => {
    it('steps back for Backspace over a letter’s trailing vowel sign or mark alone: कि becomes क', () => {
      expect(backspaceStep('कि', 2)).toBe(1)
      // A conjunct with its vowel sign is one grapheme; the sign goes first, then the conjunct whole.
      expect(backspaceStep('क्षि', 4)).toBe(3)
      expect(backspaceStep('क्ष', 3)).toBe(0)
      // A virama just typed goes on its own.
      expect(backspaceStep('क्', 2)).toBe(1)
      expect(backspaceStep('सेल', 2)).toBe(1)
      expect(backspaceStep('น\u0E49\u0E33', 3)).toBe(2)
      expect(backspaceStep('e\u0301', 2)).toBe(1)
      expect(backspaceStep('ab', 2)).toBe(1)
      expect(backspaceStep('ab', 0)).toBe(0)
    })

    it('steps back over emoji, flags, keycaps and Hangul whole', () => {
      for (const text of ['👨\u200D👩\u200D👧', '👍🏽', '🇯🇵', '1\uFE0F\u20E3', '\u1112\u1161\u11AB', '한', 'a\u200D'])
        expect(backspaceStep(`x${text}`, text.length + 1), text).toBe(1)
    })

    it('writes Bold as the weight nearest 700 a family has from 600 up, and takes it off to the nearest 400 below', () => {
      expect(styleWrite('bold', true, [400, 700, 800])).toEqual({ fontWeight: 700 })
      expect(styleWrite('bold', false, [400, 700, 800])).toEqual({ fontWeight: 400 })
      expect(styleWrite('bold', true, [300, 600, 900])).toEqual({ fontWeight: 600 })
      expect(styleWrite('bold', false, [300, 500, 900])).toEqual({ fontWeight: 300 })
    })

    it('writes italic, underline and strikethrough on or off, whatever the family', () => {
      expect(styleWrite('italic', true, [])).toEqual({ fontStyle: 'italic' })
      expect(styleWrite('italic', false, [])).toEqual({ fontStyle: 'normal' })
      expect(styleWrite('underline', true, [])).toEqual({ underline: true })
      expect(styleWrite('strikethrough', false, [])).toEqual({ strikethrough: false })
    })
  })
})

describe('find-replace', () => {
  const textOf = (design: { nodes: Record<string, { props: object } | undefined> }, id: string) =>
    (design.nodes[id]?.props as { text?: string } | undefined)?.text

  describe('editorFindReplace', () => {
    describe('found', () => {
      it("finds the shown page's texts holding a string, whatever its case, frame by frame, with how many matches", async () => {
        const { core, end } = await testEditor(COPIES)
        expect(core.findText('SALE')).toEqual({ layers: everyCopy('headline'), matches: 3 })
        expect(core.findText('o')).toEqual({ layers: everyCopy('cta'), matches: 6 })
        expect(core.findText('nothing here')).toEqual({ layers: [], matches: 0 })
        expect(core.findText('')).toEqual({ layers: [], matches: 0 })
        end()
      })
    })

    describe('replaceText', () => {
      it('replaces every match in the texts as one undo step, fits them to their words and selects them', async () => {
        const { core, end } = await testEditor(COPIES)
        const before = JSON.stringify(core.design().nodes)
        const height = (core.design().nodes.headline?.props as { height: number }).height
        expect(core.replaceText('sale', 'clearance event for everyone this summer')).toBe(3)
        for (const id of everyCopy('headline'))
          expect(textOf(core.design(), id)).toBe('Summer clearance event for everyone this summer')
        // The longer words wrap onto more lines, and the text's box grows to hold them.
        expect((core.design().nodes.headline?.props as { height: number }).height).toBeGreaterThan(height)
        expect(core.selection()).toEqual(everyCopy('headline'))
        expect(core.undoName()).toBe('editText')
        core.perform('undo')
        expect(JSON.stringify(core.design().nodes)).toBe(before)
        end()
      })

      it('leaves out a text locked against content changes, and changes nothing with nothing to find', async () => {
        const { core, end } = await testEditor(COPIES)
        core.setLocked(['story-headline'], true)
        expect(core.replaceText('Sale', 'Deals')).toBe(2)
        expect(['headline', 'story-headline', 'wide-headline'].map((id) => textOf(core.design(), id))).toEqual([
          'Summer Deals',
          'Summer sale',
          'Summer Deals',
        ])
        expect(core.replaceText('missing', 'x')).toBe(0)
        expect(core.replaceText('', 'x')).toBe(0)
        // Matched whatever its case, a replacement that changes nothing counts no text.
        expect(core.replaceText('DEALS', 'Deals')).toBe(0)
        end()
      })
    })
  })
})

describe('fit-text', () => {
  const WIDE = loadFontFiles().find((f) => f.file === 'NotoSans-ExtraBold.ttf')?.bytes ?? new Uint8Array()

  /**
   * A font catalog whose answers a test settles, one at a time, in order, but none at once for the fonts we ship; a face's
   * file comes at once.
   */
  function slowFonts(bytes = WIDE) {
    const asked: string[][] = []
    const loads: { families: string[]; resolve: (faces: ListedFace[]) => void; reject: (error: Error) => void }[] = []
    const sources: FontSources = {
      fontFaces: (families: string[]) => {
        if (shippedOnly(families)) return Promise.resolve([])
        asked.push(families)
        return new Promise<ListedFace[]>((resolve, reject) => loads.push({ families, resolve, reject }))
      },
      fontFile: () => Promise.resolve(bytes),
    }
    return {
      asked,
      sources,
      /** Settles the oldest load with an upright 400 face of each family it asked for, or none. */
      bring(withFaces = true) {
        const load = loads.shift()
        const faces = withFaces
          ? (load?.families ?? []).map((family) => ({ id: family, family, weight: 400, style: 'normal' as const }))
          : []
        load?.resolve(faces)
      },
      fail() {
        loads.shift()?.reject(new Error('the font store is down'))
      },
    }
  }

  let editor: TestEditor | undefined
  afterEach(() => editor?.end())

  /** The words layer of the editor's design, growing with its words, in `family`. */
  function wordsIn(family: string, more: Partial<Layer> = {}): Layer {
    const words = editor?.core.design().nodes.words as Layer & { props: TextProps }
    return {
      ...words,
      ...more,
      props: { ...words.props, boxMode: 'autoWidth', style: { ...words.props.style, fontFamily: family } },
    } as Layer
  }

  const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

  /** A message as it arrives: through JSON. */
  const wire = <T>(message: T): T => JSON.parse(JSON.stringify(message)) as T

  /** Two tabs on a sync server in memory, each recomputing with `recompute`. */
  function twoTabs(records: DesignRecords, recompute: ReturnType<typeof derivedValues>) {
    const server = openServer(
      { saved: firstSaved(records, 's0'), journal: [], lastEntry: 0 },
      { hashSecret: (secret) => secret },
    )
    const who = { member: { userId: 'ann', workspaceId: 'w1' }, name: 'ann', access: 'edit' as const }
    const join = () => {
      const joined = server.join(wire({ type: 'hello', protocol: PROTOCOL, token: 't', waiting: 0 }), who)
      if ('close' in joined) throw new Error(joined.reason)
      return openClient(wire(joined.out[0]?.message as ServerMessage), { recompute })
    }
    return { server, tabs: [join(), join()] as const }
  }

  /** Sends `messages` from `tab` to the server; what it answers. */
  function send(server: Server, tab: Client, messages: readonly unknown[]): Outgoing[] {
    return messages.flatMap((message) => {
      const text = JSON.stringify(message)
      const answer = server.receive(tab.tabId(), JSON.parse(text), Buffer.byteLength(text))
      if ('close' in answer) throw new Error(answer.reason)
      return answer
    })
  }

  /** What `tab` sends on hearing what in `out` is for it. */
  const deliver = (tab: Client, out: readonly Outgoing[]) =>
    out.flatMap(({ to, except, message }) =>
      (to === 'all' || to === tab.tabId()) && except !== tab.tabId() ? tab.receive(wire(message)) : [],
    )

  /** Sends what each tab gives to the server, and what it answers to every tab, until nothing more is sent. */
  function exchange(server: Server, sends: [Client, readonly unknown[]][], tabs: readonly Client[]) {
    let waiting = sends
    while (waiting.length > 0) {
      const next: [Client, readonly unknown[]][] = []
      for (const [from, sent] of waiting) {
        const out = send(server, from, sent)
        for (const tab of tabs) next.push([tab, deliver(tab, out)])
      }
      waiting = next.filter(([, sent]) => sent.length > 0)
    }
  }

  describe('editorFitText', () => {
    it('fits a text in a loaded font as typing fits it', async () => {
      editor = await testEditor(WORDS)
      const { scenes, resources } = editor.modules
      const fit = editorFitText({ scenes, resources })
      const layer = wordsIn('Noto Sans')
      expect(fit(layer)).toEqual(fittedText(layer, scenes.measure(), resources.bytes().variables))
    })

    it('waits for a font on its way, asking for it once, then fits in it once it is here', async () => {
      const fonts = slowFonts()
      editor = await testEditor(WORDS, { sources: fonts.sources })
      const { scenes, resources } = editor.modules
      const fit = editorFitText({ scenes, resources })
      let settles = 0
      resources.onSettle(() => settles++)
      const layer = wordsIn('Late')
      const fallback = fittedText(layer, scenes.measure(), undefined)
      expect(fit(layer)).toBe('wait')
      expect(fit(layer)).toBe('wait')
      expect(fonts.asked).toEqual([['Late']])
      fonts.bring()
      await settled()
      expect(settles).toBe(1)
      const size = fit(layer)
      expect(size).toEqual(fittedText(layer, scenes.measure(), undefined))
      expect(size).not.toEqual(fallback)
    })

    it('ends two tabs’ crossing edits on a growing text with the box typing gives, once its font is here', async () => {
      const fonts = slowFonts()
      editor = await testEditor(WORDS, { sources: fonts.sources })
      const { scenes, resources } = editor.modules
      const records = JSON.parse(JSON.stringify(editor.core.design())) as DesignRecords
      records.nodes.words = wordsIn('Late') as never
      const { server, tabs } = twoTabs(records, derivedValues(editorFitText({ scenes, resources })))
      const [a, b] = tabs
      const step = (tab: Client, prop: string, to: unknown) => {
        tab.open()
        tab.write({ op: 'set', value: { part: 'layer', id: 'words', key: 'props', prop }, to } as never)
        return tab.end(null)
      }
      // From the same design, one tab makes the text wrap at its width and the other makes it bigger:
      // the box fits neither change alone.
      const fromA = step(a, 'boxMode', 'autoHeight')
      const fromB = step(b, 'style', {
        ...(records.nodes.words as Layer & { props: TextProps }).props.style,
        fontSize: 140,
      })
      // Both reach the server before either tab hears of the other's.
      const [outA, outB] = [send(server, a, fromA), send(server, b, fromB)]
      for (const tab of tabs) expect([...deliver(tab, outA), ...deliver(tab, outB)]).toEqual([])
      expect(tabs.map((tab) => tab.owes())).toContain(true)
      // The font comes: the tab that owes the follow-up sends it, and both end on the box typing gives.
      fonts.bring()
      await settled()
      exchange(
        server,
        tabs.map((tab) => [tab, tab.retryFollowUps()]),
        tabs,
      )
      const merged = DesignState.fromRecords(a.working().toRecords()).get('layer', 'words') as unknown as Layer
      const size = fittedText(merged, scenes.measure(), undefined)
      for (const tab of tabs) {
        expect(tab.owes()).toBe(false)
        expect(tab.working().get('layer', 'words')?.props).toMatchObject({ width: size?.width, height: size?.height })
      }
      expect(merged.props).toMatchObject({ boxMode: 'autoHeight', style: { fontSize: 140 } })
      expect(size).not.toEqual(fittedText(wordsIn('Late'), scenes.measure(), undefined))
    })
  })
})

describe('text-styles', () => {
  const text = (link: string, index: string, y: number, style: Record<string, unknown> = {}) => ({
    type: 'text' as const,
    parentId: 'sq',
    link,
    index,
    name: 'Words',
    props: {
      x: 10,
      y,
      width: 400,
      height: 40,
      text: 'Fresh roast',
      boxMode: 'fixed' as const,
      style: { fontFamily: 'Noto Sans', fontSize: 20, color: '#000000FF', ...style },
    },
  })
  /** A square frame holding two Noto Sans texts, the second underlined, a Lobster text and a rectangle. */
  const DESIGN: DesignInput = {
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: { sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' } },
    nodes: {
      headline: text('headline', 'a0', 10),
      body: text('body', 'a1', 100, { underline: true }),
      script: text('script', 'a2', 200, { fontFamily: 'Lobster' }),
      brand: text('brand', 'a4', 300, { fontFamily: 'Brand Sans' }),
      badge: {
        type: 'graphic',
        parentId: 'sq',
        link: 'badge',
        index: 'a3',
        name: 'Badge',
        props: { x: 600, y: 600, width: 100, height: 100, shape: { kind: 'rect' } },
      },
    },
  }
  /** The faces the editor has files for: Noto Sans upright in Regular, Bold and Extra Bold, Lobster in Regular only. */
  const FACES = [
    { family: 'Noto Sans', weight: 400, style: 'normal' as const },
    { family: 'Noto Sans', weight: 700, style: 'normal' as const },
    { family: 'Noto Sans', weight: 800, style: 'normal' as const },
    { family: 'Lobster', weight: 400, style: 'normal' as const },
  ]
  /** Resources that have the files of `FACES` already. */
  const HAVING: Pick<EditorResources, 'bytes' | 'facesOf'> = {
    bytes: () => ({ fonts: [], fallbackFamilies: [], images: {} }),
    facesOf: (family) => FACES.filter((face) => face.family === family),
  }

  /** The text styles over a real session, selection, typing and layer edits, with the font files `resources` has. */
  function harness(resources = HAVING) {
    const parsed = parseDesign(DESIGN)
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    const store = openTestStore(parsed.design)
    const session = openSession(store)
    const frames = pageFrames(session.design(), 'p1').frames
    const selection = editorSelection({ drawn: () => session.design(), frames: () => frames, changed: () => {} })
    const boxes = testBoxes(session, selection, frames)
    const typing = editorTyping({
      ck: {} as CanvasKit,
      store,
      session,
      resources,
      scenes: {
        shownScene: () =>
          ({
            layers: Object.entries(session.design().nodes).map(([id, node]) => ({ ...node, id, children: [] })),
          }) as unknown as Scene,
        measure: () => measure,
        layout: () => {
          throw new Error('nothing is laid out in these tests')
        },
        laidOutLayer: () => undefined,
      },
      boxes,
      frameOf: (key) => frames.find((f) => f.id === key),
      hug: () => {},
      textSelectionChanged: () => {},
      shownChanged: () => {},
    })
    const done = new AbortController()
    const layerEdits = editorLayerEdits({
      session,
      selection,
      boxes,
      resources: { loadFamilies: (families) => families.map(() => Promise.resolve()) },
      typing,
      signal: done.signal,
    })
    const styles = editorTextStyles({ session, selection, resources, typing, layerEdits })
    /** A text layer's style, and the runs over its characters. */
    const styleOf = (id: string) => {
      const node = session.design().nodes[id]
      return node?.type === 'text' ? node.props.style : undefined
    }
    const runsOf = (id: string) => {
      const node = session.design().nodes[id]
      return node?.type === 'text' ? node.props.runs : undefined
    }
    const select = (...ids: string[]) => selection.select(ids, 'sq')
    return { styles, session, typing, select, styleOf, runsOf }
  }

  describe('editorTextStyles', () => {
    describe('perform', () => {
      it('toggles each style on one selected text layer, Bold to the weights its family has, each one undo step', () => {
        const { styles, session, select, styleOf } = harness()
        select('headline')
        expect(styles.perform('bold')).toBe(true)
        expect(styleOf('headline')?.fontWeight).toBe(700)
        styles.perform('italic')
        styles.perform('underline')
        styles.perform('strikethrough')
        expect(styleOf('headline')).toMatchObject({ fontStyle: 'italic', underline: true, strikethrough: true })
        styles.perform('bold')
        expect(styleOf('headline')?.fontWeight).toBe(400)
        // Five presses, five undo steps.
        session.undo()
        expect(styleOf('headline')?.fontWeight).toBe(700)
        session.undo()
        expect(styleOf('headline')?.strikethrough).toBeFalsy()
        session.redo()
        expect(styleOf('headline')?.strikethrough).toBe(true)
        for (let i = 0; i < 4; i++) session.undo()
        expect(styleOf('headline')).toMatchObject({ fontWeight: 400 })
        expect(styleOf('headline')?.fontStyle).not.toBe('italic')
        expect(session.canUndo()).toBe(false)
      })

      it('writes no Bold where a family has no bold weight, alone or beside one that has, and still writes its other styles', () => {
        const { styles, session, select, styleOf } = harness()
        const before = session.design()
        select('script')
        styles.perform('bold')
        select('script', 'headline')
        styles.perform('bold')
        expect(session.design()).toEqual(before)
        expect(session.canUndo()).toBe(false)
        styles.perform('italic')
        expect([styleOf('script')?.fontStyle, styleOf('headline')?.fontStyle]).toEqual(['italic', 'italic'])
      })

      it('styles the selected range of the text being edited by the same rule, each key its own undo step', () => {
        const { styles, session, typing, select, runsOf } = harness()
        select('headline')
        typing.start('headline', 'sq', 0)
        typing.selectText({ start: 0, end: 5 })
        styles.perform('bold')
        expect(runsOf('headline')).toEqual([{ start: 0, end: 5, style: { fontWeight: 700 } }])
        styles.perform('underline')
        expect(runsOf('headline')).toEqual([{ start: 0, end: 5, style: { fontWeight: 700, underline: true } }])
        styles.perform('bold')
        expect(runsOf('headline')).toEqual([{ start: 0, end: 5, style: { fontWeight: 400, underline: true } }])
        typing.stop()
        session.undo()
        expect(runsOf('headline')).toEqual([{ start: 0, end: 5, style: { fontWeight: 700, underline: true } }])
        session.redo()
        expect(runsOf('headline')).toEqual([{ start: 0, end: 5, style: { fontWeight: 400, underline: true } }])
        session.undo()
        session.undo()
        session.undo()
        expect(runsOf('headline')).toEqual([])
      })
    })
  })
})
