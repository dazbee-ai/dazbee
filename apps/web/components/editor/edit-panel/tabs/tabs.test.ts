// The 2-tab edit panel (Design | Layout) for every layer selection and the compact view for frames,
// verifying every control has one predictable home, view-only strips action-only controls, and
// corners live in a single consistent place (Appearance on Design).
import { describe, expect, it } from 'vitest'

import type { Facts } from '@/components/editor/edit-panel/target.ts'

import {
  colourPickedIn,
  type Control,
  framePanelOf,
  headedSections,
  ONLY_ACTS,
  type PanelLayout,
  panelOf,
  type Selected,
  showsSwitcher,
  type SwitcherTab,
  type SwitcherTabId,
} from './tabs.ts'

const FACTS: Facts = {
  ownShape: null,
  inFlow: false,
  placed: false,
  lines: false,
  eachCorner: false,
  booleans: false,
  boxes: false,
  masks: false,
  sized: true,
  texts: true,
  anyText: true,
  shapesOrBoxes: false,
  locked: [],
}
const text = (over: Partial<Selected> = {}): Selected => ({
  kind: 'text',
  facts: FACTS,
  several: false,
  viewOnly: false,
  ...over,
})
const locked = (over: Partial<Selected> = {}) => text({ facts: { ...FACTS, locked: ['t'] }, ...over })
const headlineAndBadge = (over: Partial<Selected> = {}) =>
  text({ kind: 'mixed', several: true, facts: { ...FACTS, texts: false }, ...over })
const noText = (over: Partial<Selected> = {}) =>
  text({ kind: 'mixed', several: true, facts: { ...FACTS, texts: false, anyText: false }, ...over })
const of = (kind: Selected['kind'], facts: Partial<Facts> = {}, over: Partial<Selected> = {}): Selected =>
  text({ kind, facts: { ...FACTS, texts: kind === 'text', anyText: kind === 'text', ...facts }, ...over })
const tabOf = (selected: Selected, id: SwitcherTabId) => panelOf(selected).switcherTabs.find((tab) => tab.id === id)
const sectionIdsOf = (selected: Selected, id: SwitcherTabId) =>
  tabOf(selected, id)?.sections.map((section) => section.id) ?? []
const sectionOf = (selected: Selected, id: SwitcherTabId, sectionId: string) =>
  tabOf(selected, id)?.sections.find((section) => section.id === sectionId)

const shapes = (ownShape: Facts['ownShape'], over: Partial<Facts> = {}, several = false): Selected => ({
  kind: 'shape',
  facts: {
    ...FACTS,
    texts: false,
    anyText: false,
    ownShape,
    lines: ownShape === 'line',
    eachCorner: ownShape === 'rect',
    ...over,
  },
  several,
  viewOnly: false,
})
const photos = (several = false, facts: Partial<Facts> = {}, over: Partial<Selected> = {}): Selected =>
  of('photo', { ownShape: 'rect', eachCorner: true, ...facts }, { several, ...over })
const boxes = (several = false, over: Partial<Selected> = {}): Selected => ({
  kind: 'box',
  facts: { ...FACTS, texts: false, anyText: false, boxes: true, eachCorner: true },
  several,
  viewOnly: false,
  ...over,
})

/** Every control's single home across Design and Layout. */
const KEY_MAP: Record<Control, string> = {
  locked: 'header',
  unlock: 'header',
  'line-up-frame': 'layout › quick-align',
  'line-up': 'layout › quick-align',
  group: 'layout › quick-align',
  boxSelection: 'layout › quick-align',
  position: 'layout › position',
  flip: 'layout › position',
  box: 'layout › layout',
  order: 'layout › order',
  font: 'design › typography',
  size: 'design › typography',
  'text-style': 'design › typography',
  align: 'design › typography',
  list: 'design › typography',
  case: 'design › typography',
  curve: 'design › typography',
  spacing: 'design › typography',
  features: 'design › typography',
  replace: 'design › image',
  crop: 'design › image',
  fit: 'design › image',
  edit: 'design › image',
  shape: 'design › shape',
  combine: 'design › combine',
  'combine-shapes': 'design › combine-shapes',
  mask: 'design › mask',
  colour: 'design › colour',
  appearance: 'design › appearance',
  corners: 'design › appearance',
  outline: 'design › outline',
  effects: 'design › effects',
  background: 'design › background',
  'frame-position': 'design › frame-position',
  'frame-more': 'header',
}

function homesOf<Id extends string>(layout: PanelLayout<Id>) {
  const homes = new Map<Control, string[]>()
  const add = (control: Control, place: string) => homes.set(control, [...(homes.get(control) ?? []), place])
  for (const control of layout.header) add(control, 'header')
  for (const switcherTab of layout.switcherTabs)
    for (const section of switcherTab.sections)
      for (const control of section.controls) add(control, `${switcherTab.id} › ${section.id}`)
  return homes
}

describe('ONLY_ACTS', () => {
  it('names the controls that only act', () => {
    expect([...ONLY_ACTS].sort()).toEqual(
      [
        'boxSelection',
        'combine-shapes',
        'crop',
        'flip',
        'group',
        'line-up',
        'line-up-frame',
        'order',
        'replace',
        'unlock',
      ].sort(),
    )
  })
})

describe('panelOf', () => {
  it('gives every layer selection the 2 fixed tabs Design and Layout', () => {
    for (const selected of [text(), headlineAndBadge(), noText(), shapes('star'), shapes('rect'), photos(), boxes()]) {
      const layout = panelOf(selected)
      expect(layout.switcherTabs.map((t) => t.id)).toEqual(['design', 'layout'])
      expect(showsSwitcher(layout)).toBe(true)
    }
  })

  it('puts Typography, Colour, Appearance, Outline, Effects on Design and Align, Position, Order on Layout for text', () => {
    expect(sectionIdsOf(text(), 'design')).toEqual(['typography', 'colour', 'appearance', 'outline', 'effects'])
    expect(sectionIdsOf(text(), 'layout')).toEqual(['quick-align', 'position', 'order'])
    expect(sectionOf(text(), 'layout', 'quick-align')?.controls).toEqual(['line-up-frame'])
  })

  it('gives multi-select quick align with distribute/group/box actions on Layout', () => {
    expect(sectionOf(text({ several: true }), 'layout', 'quick-align')?.controls).toEqual([
      'line-up',
      'group',
      'boxSelection',
    ])
  })

  it('gives mixed selections with text a font-only Typography section on Design', () => {
    expect(sectionOf(headlineAndBadge(), 'design', 'typography')?.controls).toEqual(['font'])
    expect(sectionOf(noText(), 'design', 'typography')).toBeUndefined()
  })

  it('gives a photo Image + Appearance (with Corners) + Outline + Effects on Design, and Auto Layout on Layout when in a box', () => {
    expect(sectionIdsOf(photos(), 'design')).toEqual(['image', 'appearance', 'outline', 'effects'])
    expect(sectionOf(photos(), 'design', 'image')?.controls).toEqual(['replace', 'crop', 'fit', 'edit'])
    expect(sectionOf(photos(true), 'design', 'image')?.controls).toEqual(['replace', 'fit', 'edit'])
    expect(sectionOf(photos(), 'design', 'appearance')?.controls).toEqual(['appearance', 'corners'])
    expect(sectionIdsOf(photos(false, { boxes: true }), 'layout')).toEqual([
      'quick-align',
      'position',
      'layout',
      'order',
    ])
  })

  it('places Auto Layout on Layout for a single box and keeps Corners in Appearance on Design', () => {
    expect(sectionIdsOf(boxes(), 'design')).toEqual(['colour', 'appearance', 'outline', 'effects'])
    expect(sectionOf(boxes(), 'design', 'appearance')?.controls).toEqual(['appearance', 'corners'])
    expect(sectionIdsOf(boxes(), 'layout')).toEqual(['quick-align', 'position', 'layout', 'order'])
    expect(sectionIdsOf(boxes(true), 'layout')).toEqual(['quick-align', 'position', 'order'])
  })

  it('gives shapes their kind-specific sections on Design, puts rect corners in Appearance, and omits Colour on lines', () => {
    expect(sectionIdsOf(shapes('star'), 'design')).toEqual(['shape', 'colour', 'appearance', 'outline', 'effects'])
    expect(sectionIdsOf(shapes('rect'), 'design')).toEqual(['colour', 'appearance', 'outline', 'effects'])
    expect(sectionOf(shapes('rect'), 'design', 'appearance')?.controls).toEqual(['appearance', 'corners'])
    expect(sectionIdsOf(shapes('line'), 'design')).toEqual(['shape', 'appearance', 'outline', 'effects'])
    expect(sectionIdsOf(shapes('star', {}, true), 'design')).toContain('combine-shapes')
    expect(sectionIdsOf(shapes(null, { booleans: true }), 'design')).toContain('combine')
  })

  it('shows mask settings on Design right before colour/appearance when every selected layer is a mask', () => {
    expect(sectionIdsOf(of('shape', { ownShape: 'rect', eachCorner: true, masks: true }), 'design')).toEqual([
      'mask',
      'colour',
      'appearance',
      'outline',
      'effects',
    ])
  })

  it('shows lock in the header (unlock in edit mode, locked in view-only) and strips action-only controls in view-only', () => {
    expect(panelOf(locked()).header).toEqual(['unlock'])
    expect(panelOf(locked({ viewOnly: true })).header).toEqual(['locked'])
    expect(panelOf(text({ viewOnly: true })).header).toEqual([])

    for (const selected of [
      locked({ viewOnly: true }),
      text({ viewOnly: true, several: true }),
      headlineAndBadge({ viewOnly: true }),
      { ...shapes('star', {}, true), viewOnly: true },
      photos(false, {}, { viewOnly: true }),
    ]) {
      const homes = homesOf(panelOf(selected))
      for (const control of homes.keys()) expect(ONLY_ACTS.has(control)).toBe(false)
      expect(sectionOf(selected, 'layout', 'quick-align')).toBeUndefined()
      expect(sectionOf(selected, 'layout', 'order')).toBeUndefined()
    }
  })

  it('puts every control in its single predictable home without duplication', () => {
    const cases = [
      text(),
      locked(),
      text({ several: true }),
      headlineAndBadge(),
      noText(),
      shapes('star'),
      shapes('polygon'),
      shapes('line'),
      shapes('rect'),
      shapes(null, { booleans: true }, true),
      boxes(),
      photos(),
      photos(false, { boxes: true }),
      of('group'),
      of('shape', { ownShape: 'rect', eachCorner: true, masks: true }),
    ]
    for (const selected of cases) {
      for (const [control, places] of homesOf(panelOf(selected))) {
        expect(places).toEqual([KEY_MAP[control]])
      }
    }
  })
})

describe('framePanelOf', () => {
  it('renders a single compact view with frame-position then background and no switcher', () => {
    const layout = framePanelOf({ viewOnly: false })
    expect(layout.header).toEqual(['frame-more'])
    expect(showsSwitcher(layout)).toBe(false)
    expect(layout.switcherTabs).toEqual([
      {
        id: 'design',
        sections: [
          { id: 'frame-position', controls: ['frame-position'] },
          { id: 'background', controls: ['background'] },
        ],
      },
    ])
    expect(framePanelOf({ viewOnly: true })).toEqual(layout)
  })
})

describe('headedSections', () => {
  it('heads every section except the top quick-align icon strip on Layout', () => {
    const designTab = tabOf(text(), 'design') as SwitcherTab
    const layoutTab = tabOf(text(), 'layout') as SwitcherTab
    expect(headedSections(designTab).has('typography')).toBe(true)
    expect(headedSections(designTab).has('appearance')).toBe(true)
    expect(headedSections(layoutTab).has('quick-align')).toBe(false)
    expect(headedSections(layoutTab).has('position')).toBe(true)
    expect(headedSections(layoutTab).has('order')).toBe(true)
  })
})

describe('colourPickedIn', () => {
  it('sends Shift+I to Design when the selection shows a colour', () => {
    for (const selected of [
      of('text'),
      of('shape', { ownShape: 'rect' }),
      of('box'),
      of('mixed', { shapesOrBoxes: true }),
    ]) {
      expect(colourPickedIn(selected)).toBe('design')
    }
  })

  it('sends Shift+I nowhere for a selection without colour, locked layers, or view-only', () => {
    for (const selected of [
      of('photo'),
      of('shape', { ownShape: 'line', lines: true }),
      of('group'),
      of('mixed'),
      of('text', { locked: ['t'] }),
      of('text', {}, { viewOnly: true }),
    ]) {
      expect(colourPickedIn(selected)).toBeNull()
    }
  })
})
