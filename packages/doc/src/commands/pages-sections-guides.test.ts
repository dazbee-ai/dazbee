// Pages, sections, frame-section/star integration, connectors, and frame guides.
import { describe, expect, it } from 'vitest'

import {
  connectorsOf,
  type DesignInput,
  framesInSection,
  framesOf,
  inOrder,
  MAX_GUIDES,
  sectionsOf,
} from '@dazbee/schema'

import { childrenOf, readDesign } from '../index.ts'
import { badge, openTestSession, sectionedDesign } from '../test-design.ts'
import { openTestStore } from '../test-store.ts'
import { connectorRefusal } from './connectors.ts'

const storyFrame = { id: 'p2-story', name: 'Story and Reel', width: 1080, height: 1920 }

function openSectioned() {
  const design = sectionedDesign()
  const store = openTestStore({
    ...design,
    connectors: { ...design.connectors, 'tall-banners': { pageId: 'p1', from: 'tall', to: 'banners', order: 'a2' } },
  })
  return { store, tab: openTestSession(store) }
}

const frameIdsIn = (store: Parameters<typeof readDesign>[0], sectionId: string) =>
  framesInSection(readDesign(store), sectionId).map(([id]) => id)

describe('page commands', () => {
  it('adds, batch-adds, moves, renames, duplicates (remapping links), and deletes pages while protecting the last page and refusing __proto__', () => {
    const store = openTestStore()
    const tab = openTestSession(store)

    const p2 = tab.run('page.add', { name: 'Card 2', frame: storyFrame })
    expect(readDesign(store).frames['p2-story']).toMatchObject({ pageId: p2, width: 1080, height: 1920, x: 0, y: 0 })
    tab.undo()
    expect(readDesign(store).pages[p2]).toBeUndefined()

    const added = tab.run('page.addMany', {
      pages: [
        { name: 'One', frames: [{ name: 'Cover', width: 400, height: 300, x: -50, y: 20 }] },
        { name: 'Two', frames: [{ name: 'Back', width: 1080, height: 1080, x: 500, y: 20 }] },
      ],
    })
    const [a0 = '', a1 = ''] = added.map((p) => p.id)
    expect(inOrder(readDesign(store).pages).map(([id]) => id)).toEqual(['p1', a0, a1])
    tab.run('page.move', { id: a1, before: 'p1' })
    expect(inOrder(readDesign(store).pages).map(([id]) => id)).toEqual([a1, 'p1', a0])
    tab.run('page.update', { id: a0, name: 'Offer' })
    expect(readDesign(store).pages[a0]?.name).toBe('Offer')

    // Duplicate remaps link ids so copied frames link to each other, not to p1
    tab.run('node.create', { id: 'dot', parentId: 'sq', layer: badge })
    const copy = tab.run('page.duplicate', { id: 'p1', name: 'Card 1 copy' })
    const design = readDesign(store)
    const [[sqCopy = ''] = [], [bannerCopy = ''] = []] = framesOf(design, copy)
    const linkOf = (frameId: string, name: string) =>
      childrenOf(design, frameId).find(([, n]) => n.name === name)?.[1].link
    expect(linkOf(sqCopy, 'Headline')).toBe(linkOf(bannerCopy, 'Headline'))
    expect(['box', 'headline']).not.toContain(linkOf(sqCopy, 'Headline'))

    // Refusals: last page guard, taken ids, __proto__, invalid frame size
    const single = openTestSession(openTestStore())
    expect(() => single.run('page.delete', { id: 'p1' })).toThrow(/at least one page/)
    expect(() =>
      single.run('page.add', { id: '__proto__', name: 'P', frame: { name: 'F', width: 100, height: 100 } }),
    ).toThrow('page.add: id: an id is never "__proto__"')
    expect(() => single.run('page.add', { id: 'p1', name: 'P', frame: storyFrame })).toThrow(/is taken/)
    expect(() =>
      single.run('page.addMany', {
        pages: [{ name: 'P', frames: [{ name: 'Bad', width: 40, height: 100, x: 0, y: 0 }] }],
      }),
    ).toThrow(/page 1, frame 1: .*at least 50 px/)
  })

  it('duplicates and deletes pages with sections and connectors cleanly, stripping stars on duplicate, with full undo', () => {
    const store = openTestStore(sectionedDesign())
    const tab = openTestSession(store)
    const before = readDesign(store)

    const copy = tab.run('page.duplicate', { id: 'p1' })
    const dupDesign = readDesign(store)
    expect(sectionsOf(dupDesign, copy).map(([, s]) => s.title)).toEqual(['Ads', 'Banners'])
    expect(connectorsOf(dupDesign, copy)).toHaveLength(2)
    expect(framesOf(dupDesign, copy).some(([, f]) => f.starred)).toBe(false)
    tab.undo()
    expect(readDesign(store)).toEqual(before)

    tab.run('page.delete', { id: 'p1' })
    expect(Object.keys(readDesign(store).sections)).toEqual(['far-section'])
    expect(readDesign(store).connectors).toEqual({})
    tab.undo()
    expect(readDesign(store)).toEqual(before)
  })
})

describe('section commands & frame-section integration', () => {
  it('adds, renames, moves, ungroups, duplicates (with gap & title clamp), and deletes sections with auto-cleanup of emptied sections/connectors', () => {
    const store = openTestStore(sectionedDesign())
    const tab = openTestSession(store)
    const before = readDesign(store)

    // Auto-numbering skips existing "Section 1" on the same page
    tab.run('section.update', { sectionId: 'ads', title: 'Section 1' })
    const autoId = tab.run('section.add', { pageId: 'p1', frameIds: ['tall'] })
    expect(readDesign(store).sections[autoId]?.title).toBe('Section 2')
    tab.undo()
    tab.undo()

    // Moving last frame out of "banners" via section.add auto-deletes "banners"
    tab.run('section.add', { pageId: 'p1', id: 'moved', title: '  Moved ', frameIds: ['wide', 'tall'] })
    expect(readDesign(store).sections.banners).toBeUndefined()
    expect(readDesign(store).sections.moved?.title).toBe('Moved')
    tab.undo()
    expect(readDesign(store)).toEqual(before)

    // Move rounds offsets to whole pixels; ungroup frees frames & deletes section connectors; delete removes frames + connectors
    tab.run('section.move', { sectionId: 'ads', dx: 10.4, dy: -20.6 })
    expect(readDesign(store).frames.sq).toMatchObject({ x: 10, y: -21 })
    tab.undo()

    tab.run('section.ungroup', { sectionId: 'ads' })
    expect(readDesign(store).sections.ads).toBeUndefined()
    expect(readDesign(store).connectors['ads-wide']).toBeUndefined()
    expect(readDesign(store).connectors['sq-story']).toBeDefined()
    expect(readDesign(store).frames.sq).not.toHaveProperty('sectionId')
    tab.undo()

    tab.run('section.delete', { sectionId: 'ads' })
    expect(readDesign(store).frames.sq).toBeUndefined()
    expect(readDesign(store).connectors).toEqual({})
    tab.undo()
    expect(readDesign(store)).toEqual(before)

    // Duplicate places block below obstacles with gap, unstarred, and clamps title to 120 chars
    const dupId = tab.run('section.duplicate', { sectionId: 'ads', gap: 600 })
    expect(framesInSection(readDesign(store), dupId).map(([, f]) => [f.x, f.y, f.starred])).toEqual([
      [2960, 1228, undefined],
      [4240, 1228, undefined],
    ])
    tab.run('section.update', { sectionId: 'ads', title: 'x'.repeat(117) })
    const cutId = tab.run('section.duplicate', { sectionId: 'ads' })
    expect(readDesign(store).sections[cutId]?.title).toBe(`${'x'.repeat(117)} co`)
  })

  it('handles frame.setSection, frame.add/duplicate/addSize in sections, frame.delete section cleanup, and star/unstar step names', () => {
    const { store, tab } = openSectioned()
    const before = readDesign(store)

    // frame.update star/unstar step names
    tab.run('frame.update', { frameId: 'tall', starred: true })
    expect(tab.undoName()).toBe('star')
    tab.batch(() => tab.run('frame.update', { frameId: 'story', starred: false }))
    expect(tab.undoName()).toBe('unstar')
    tab.undo()
    tab.undo()

    // frame.setSection moves frames, auto-deletes emptied section & self-connector, or removes from sections with null
    tab.run('frame.setSection', { frameIds: ['wide'], sectionId: 'ads' })
    expect(frameIdsIn(store, 'ads')).toEqual(['sq', 'story', 'wide'])
    expect(readDesign(store).sections.banners).toBeUndefined()
    expect(readDesign(store).connectors['ads-wide']).toBeUndefined()
    tab.undo()
    expect(readDesign(store)).toEqual(before)

    // frame.delete empties "banners" and deletes both frame and section connectors in 1 undo step
    tab.run('frame.delete', { frameId: 'wide' })
    expect(readDesign(store).sections.banners).toBeUndefined()
    expect(Object.keys(readDesign(store).connectors)).toEqual(['sq-story'])
    tab.undo()
    expect(readDesign(store)).toEqual(before)

    // frame.add / frame.duplicate / frame.addSize place inside the target section, dodging obstacles & unstarred
    const sized = tab.run('frame.addSize', { frameId: 'wide', width: 300, height: 600 })
    expect(readDesign(store).frames[sized]).toMatchObject({ sectionId: 'banners', x: 3960, y: 800 })
    tab.undo()
    const added = tab.run('frame.add', { pageId: 'p1', name: 'New', width: 300, height: 250, sectionId: 'banners' })
    expect(frameIdsIn(store, 'banners')).toContain(added)
    tab.undo()
    const dup = tab.run('frame.duplicate', { frameId: 'story' })
    expect(readDesign(store).frames[dup]).toMatchObject({ sectionId: 'ads', x: 2560, y: 828 })
    expect(readDesign(store).frames[dup]).not.toHaveProperty('starred')

    // Duplicate steps below another section's bounding box rather than into gaps between its frames
    const raw = sectionedDesign()
    const f = (id: string) => raw.frames[id] as DesignInput['frames'][string]
    const gapStore = openTestStore({
      ...raw,
      frames: {
        ...raw.frames,
        tall: { ...f('tall'), sectionId: 'gap' },
        other: { ...f('other'), y: 1500, sectionId: 'gap' },
      },
      sections: { ...raw.sections, gap: { pageId: 'p1', title: 'Gap', order: 'a2' } },
    })
    const gapTab = openTestSession(gapStore)
    const placed = gapTab.run('frame.duplicate', { frameId: 'wide' })
    expect(readDesign(gapStore).frames[placed]).toMatchObject({ sectionId: 'banners', x: 3960, y: 2200 })

    // Cross-page & missing refusals
    expect(() => tab.run('section.add', { pageId: 'p1', frameIds: ['tall', 'far'] })).toThrow(/on another page/)
    expect(() => tab.run('frame.setSection', { frameIds: ['sq'], sectionId: 'far-section' })).toThrow(/on another page/)
    expect(() =>
      tab.run('frame.add', { pageId: 'p1', name: 'F', width: 300, height: 250, sectionId: 'far-section' }),
    ).toThrow(/on another page/)
  })
})

describe('connectors & guides', () => {
  it('connector.add/delete and connectorRefusal validate ends, self/own-section/duplicate/cross-page/empty-section rules, and preserve raced loose connectors', () => {
    const base = sectionedDesign()
    const loose = { pageId: 'p1', from: 'gone', to: 'sq', order: 'a5' }
    const store = openTestStore({
      ...base,
      sections: { ...base.sections, empty: { pageId: 'p1', title: 'Empty', order: 'a5' } },
      connectors: { ...base.connectors, loose },
    })
    const tab = openTestSession(store)
    const before = readDesign(store)

    const c1 = tab.run('connector.add', { pageId: 'p1', from: 'wide', to: 'tall', id: 'wide-tall' })
    const c2 = tab.run('connector.add', { pageId: 'p1', from: 'other', to: 'banners' })
    expect(readDesign(store).connectors[c1]).toMatchObject({ from: 'wide', to: 'tall' })
    expect(readDesign(store).connectors[c2]).toMatchObject({ from: 'other', to: 'banners' })
    expect(readDesign(store).connectors.loose).toEqual(loose)

    tab.run('connector.delete', { connectorId: 'ads-wide' })
    expect(readDesign(store).connectors['ads-wide']).toBeUndefined()
    tab.undo()
    tab.undo()
    tab.undo()
    expect(readDesign(store)).toEqual(before)

    const d = readDesign(store)
    expect(connectorRefusal(d, 'p1', 'tall', 'tall')).toMatch(/two different/)
    expect(connectorRefusal(d, 'p1', 'sq', 'ads')).toMatch(/its own section/)
    expect(connectorRefusal(d, 'p1', 'story', 'sq')).toMatch(/already joined/)
    expect(connectorRefusal(d, 'p1', 'gone', 'sq')).toMatch(/no frame or section/)
    expect(connectorRefusal(d, 'p1', 'wide', 'tall')).toBeUndefined()
    expect(() => tab.run('connector.add', { pageId: 'p1', from: 'sq', to: 'far' })).toThrow(/on another page/)
    expect(() => tab.run('connector.add', { pageId: 'p1', from: 'tall', to: 'empty' })).toThrow(/has no frames/)
    expect(() => tab.run('connector.delete', { connectorId: 'nope' })).toThrow(/no connector "nope"/)
  })

  it('guide.add/move/remove/clear manage frame guides with undo, bounds checks, and MAX_GUIDES cap', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    const guides = (frameId = 'sq') => readDesign(store).frames[frameId]?.guides

    expect(tab.run('guide.add', { frameId: 'sq', axis: 'x', at: 540 })).toBe(0)
    expect(tab.run('guide.add', { frameId: 'sq', axis: 'y', at: 100 })).toBe(1)
    expect(tab.undoName()).toBe('addGuide')
    tab.run('guide.move', { frameId: 'sq', index: 1, at: 1080 })
    expect(tab.undoName()).toBe('moveGuide')
    expect(guides()).toEqual([
      { axis: 'x', at: 540 },
      { axis: 'y', at: 1080 },
    ])
    tab.run('guide.remove', { frameId: 'sq', index: 0 })
    expect(tab.undoName()).toBe('deleteGuide')
    expect(guides()).toEqual([{ axis: 'y', at: 1080 }])
    tab.run('guide.clear', { frameId: 'sq' })
    expect(tab.undoName()).toBe('deleteGuides')
    expect(readDesign(store).frames.sq).not.toHaveProperty('guides')
    tab.undo()
    expect(guides()).toHaveLength(1)

    // Bounds, missing index, and MAX_GUIDES enforcement
    expect(() => tab.run('guide.add', { frameId: 'banner', axis: 'x', at: 321 })).toThrow(/from 0 to 320/)
    expect(() => tab.run('guide.add', { frameId: 'banner', axis: 'y', at: -1 })).toThrow(/from 0 to 50/)
    expect(() => tab.run('guide.move', { frameId: 'banner', index: 0, at: 0 })).toThrow(/no guide 0/)
    tab.run('guide.clear', { frameId: 'sq' })
    for (let at = 0; at < MAX_GUIDES; at++) tab.run('guide.add', { frameId: 'sq', axis: 'y', at })
    expect(() => tab.run('guide.add', { frameId: 'sq', axis: 'x', at: 0 })).toThrow(/holds 100 guides already/)
  })
})
