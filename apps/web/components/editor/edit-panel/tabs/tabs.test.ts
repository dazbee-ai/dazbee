// The unified 2-tab edit panel (Design | Animate) for layer selections and compact view for frames:
// single predictable control homes, view-only stripping, and Shift+I colour picker routing.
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
  videos: false,
  locked: [],
}
const text = (over: Partial<Selected> = {}): Selected => ({
  kind: 'text',
  facts: FACTS,
  several: false,
  viewOnly: false,
  ...over,
})
const of = (kind: Selected['kind'], facts: Partial<Facts> = {}, over: Partial<Selected> = {}): Selected =>
  text({ kind, facts: { ...FACTS, texts: kind === 'text', anyText: kind === 'text', ...facts }, ...over })
const shapes = (ownShape: Facts['ownShape'], over: Partial<Facts> = {}, several = false): Selected =>
  of('shape', { ownShape, lines: ownShape === 'line', eachCorner: ownShape === 'rect', ...over }, { several })
const photos = (several = false, facts: Partial<Facts> = {}, over: Partial<Selected> = {}): Selected =>
  of('photo', { ownShape: 'rect', eachCorner: true, ...facts }, { several, ...over })
const boxes = (several = false, over: Partial<Selected> = {}): Selected =>
  of('box', { boxes: true, eachCorner: true }, { several, ...over })
const locked = (over: Partial<Selected> = {}) => text({ facts: { ...FACTS, locked: ['t'] }, ...over })
const headlineAndBadge = (over: Partial<Selected> = {}) =>
  text({ kind: 'mixed', several: true, facts: { ...FACTS, texts: false }, ...over })
const noText = (over: Partial<Selected> = {}) => of('mixed', {}, { several: true, ...over })

const tabOf = (selected: Selected, id: SwitcherTabId) => panelOf(selected).switcherTabs.find((tab) => tab.id === id)
const sectionIdsOf = (selected: Selected, id: SwitcherTabId) => tabOf(selected, id)?.sections.map((s) => s.id) ?? []
const sectionOf = (selected: Selected, id: SwitcherTabId, sectionId: string) =>
  tabOf(selected, id)?.sections.find((s) => s.id === sectionId)

const KEY_MAP: Record<Control, string> = {
  locked: 'header',
  unlock: 'header',
  'line-up-frame': 'design › quick-align',
  'line-up': 'design › quick-align',
  group: 'design › quick-align',
  boxSelection: 'design › quick-align',
  position: 'design › position',
  flip: 'design › position',
  box: 'design › layout',
  order: 'design › order',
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
  'frame-motion': 'design › frame-motion',
  video: 'design › video',
  animate: 'animate › animate',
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

describe('panelOf', () => {
  it('unifies geometry, layout, kind controls, and styling on Design in FigCraft order', () => {
    expect(sectionIdsOf(text(), 'design')).toEqual([
      'quick-align',
      'position',
      'typography',
      'appearance',
      'colour',
      'outline',
      'effects',
      'order',
    ])
    expect(sectionOf(text(), 'design', 'quick-align')?.controls).toEqual(['line-up-frame'])
    expect(sectionOf(text({ several: true }), 'design', 'quick-align')?.controls).toEqual([
      'line-up',
      'group',
      'boxSelection',
    ])
    expect(sectionOf(headlineAndBadge(), 'design', 'typography')?.controls).toEqual(['font'])
    expect(sectionOf(noText(), 'design', 'typography')).toBeUndefined()

    expect(sectionIdsOf(photos(), 'design')).toEqual([
      'quick-align',
      'position',
      'image',
      'appearance',
      'outline',
      'effects',
      'order',
    ])
    expect(sectionOf(photos(), 'design', 'image')?.controls).toEqual(['replace', 'crop', 'fit', 'edit'])
    expect(sectionOf(photos(true), 'design', 'image')?.controls).toEqual(['replace', 'fit', 'edit'])
    expect(sectionOf(photos(), 'design', 'appearance')?.controls).toEqual(['appearance', 'corners'])
    expect(sectionIdsOf(photos(false, { boxes: true }), 'design')).toEqual([
      'quick-align',
      'position',
      'layout',
      'image',
      'appearance',
      'outline',
      'effects',
      'order',
    ])

    expect(sectionIdsOf(boxes(), 'design')).toEqual([
      'quick-align',
      'position',
      'layout',
      'appearance',
      'colour',
      'outline',
      'effects',
      'order',
    ])
    expect(sectionIdsOf(boxes(true), 'design')).toEqual([
      'quick-align',
      'position',
      'appearance',
      'colour',
      'outline',
      'effects',
      'order',
    ])
    expect(sectionIdsOf(shapes('star'), 'design')).toEqual([
      'quick-align',
      'position',
      'shape',
      'appearance',
      'colour',
      'outline',
      'effects',
      'order',
    ])
    expect(sectionIdsOf(shapes('line'), 'design')).toEqual([
      'quick-align',
      'position',
      'shape',
      'appearance',
      'outline',
      'effects',
      'order',
    ])
    expect(sectionOf(shapes('rect'), 'design', 'appearance')?.controls).toEqual(['appearance', 'corners'])
    expect(sectionIdsOf(shapes('star', {}, true), 'design')).toContain('combine-shapes')
    expect(sectionIdsOf(shapes(null, { booleans: true }), 'design')).toContain('combine')
    expect(sectionIdsOf(of('shape', { ownShape: 'rect', eachCorner: true, masks: true }), 'design')).toContain('mask')
    expect(sectionIdsOf(of('shape', { ownShape: 'rect', eachCorner: true, videos: true }), 'design')).toEqual([
      'quick-align',
      'position',
      'video',
      'appearance',
      'outline',
      'effects',
      'order',
    ])
  })

  it('shows lock state in header and strips all action-only controls in view-only mode', () => {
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
      for (const control of homesOf(panelOf(selected)).keys()) expect(ONLY_ACTS.has(control)).toBe(false)
      expect(sectionOf(selected, 'design', 'quick-align')).toBeUndefined()
      expect(sectionOf(selected, 'design', 'order')).toBeUndefined()
    }
  })

  it('gives every layer selection the 2-tab Design | Animate switcher and puts every control in its single predictable home', () => {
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
      const layout = panelOf(selected)
      expect(layout.switcherTabs.map((t) => t.id)).toEqual(['design', 'animate'])
      expect(showsSwitcher(layout)).toBe(true)
      for (const [control, places] of homesOf(layout)) expect(places).toEqual([KEY_MAP[control]])
    }
  })
})

describe('framePanelOf, headedSections & colourPickedIn', () => {
  it('gives frames a compact switcher-free panel, heads all sections except quick-align, and routes Shift+I only to editable coloured selections', () => {
    const layout = framePanelOf({ viewOnly: false })
    expect(layout.header).toEqual([])
    expect(showsSwitcher(layout)).toBe(false)
    expect(layout.switcherTabs).toEqual([
      {
        id: 'design',
        sections: [
          { id: 'frame-position', controls: ['frame-position'] },
          { id: 'background', controls: ['background'] },
          { id: 'frame-motion', controls: ['frame-motion'] },
        ],
      },
    ])
    expect(framePanelOf({ viewOnly: true })).toEqual(layout)

    const designHeaded = headedSections(tabOf(text(), 'design') as SwitcherTab)
    expect([designHeaded.has('quick-align'), designHeaded.has('position'), designHeaded.has('typography')]).toEqual([
      false,
      true,
      true,
    ])

    for (const s of [of('text'), of('shape', { ownShape: 'rect' }), of('box'), of('mixed', { shapesOrBoxes: true })])
      expect(colourPickedIn(s)).toBe('design')
    for (const s of [
      of('photo'),
      of('shape', { ownShape: 'line', lines: true }),
      of('group'),
      of('mixed'),
      of('text', { locked: ['t'] }),
      of('text', {}, { viewOnly: true }),
    ])
      expect(colourPickedIn(s)).toBeNull()
  })
})
