// What the edit panel shows for the selected layers or the picked frame: the controls in its
// header, then two fixed underline tabs for layers — Design (visual styling) and Layout (alignment,
// position/size, auto layout, constraints, and stack order) — and a single compact view for frames.
// Which controls only act is said once, here: a tab that may only view leaves them out.
import type { Facts, Kind, PanelProps } from '@/components/editor/edit-panel/target.ts'

/** The three fixed inspector tabs: visual styling (Design), geometry/arrangement (Layout), and motion (Animate). */
export type SwitcherTabId = 'design' | 'layout' | 'animate'
/** A visual style section on the Design tab, by its id. */
export type StyleSectionId = 'mask' | 'colour' | 'appearance' | 'outline' | 'effects'
/** A control of the edit panel, by its key. */
export type Control =
  | 'locked'
  | 'unlock'
  | 'shape'
  | 'combine'
  | 'combine-shapes'
  | 'box'
  | 'replace'
  | 'crop'
  | 'fit'
  | 'edit'
  | 'position'
  | 'flip'
  | 'order'
  | 'line-up-frame'
  | 'line-up'
  | 'group'
  | 'boxSelection'
  | 'font'
  | 'size'
  | 'text-style'
  | 'align'
  | 'list'
  | 'case'
  | 'curve'
  | 'spacing'
  | 'features'
  | 'corners'
  | StyleSectionId
  | 'background'
  | 'frame-position'
  | 'frame-motion'
  | 'video'
  | 'animate'
/** A section of the selected layers' inspector, by its id. */
export type LayerSectionId =
  | 'quick-align'
  | 'position'
  | 'typography'
  | 'image'
  | 'video'
  | 'shape'
  | 'combine'
  | 'combine-shapes'
  | 'layout'
  | StyleSectionId
  | 'order'
  | 'animate'
/** A section of the picked frame's inspector, by its id. */
export type FrameSectionId = 'frame-position' | 'background' | 'frame-motion'
/** One block of the inspector, by its id, with the controls it shows. */
export interface Section<Id extends string = LayerSectionId> {
  id: Id
  controls: Control[]
}
export interface SwitcherTab<Id extends string = LayerSectionId> {
  id: SwitcherTabId
  sections: Section<Id>[]
}
/** What a section is given: the selection, the controls it shows, and whether it shows its heading (`headedSections`). */
export type SectionProps = PanelProps & { controls: Control[]; headed: boolean }
/** The header's controls, then the switcher tabs, the first opening first. */
export interface PanelLayout<Id extends string = LayerSectionId> {
  header: Control[]
  switcherTabs: SwitcherTab<Id>[]
}
/** The selected layers as the edit panel reads them, and whether the tab may only view the design. */
export interface Selected {
  kind: Kind
  facts: Facts
  several: boolean
  viewOnly: boolean
}

/**
 * The controls that only act, which a tab that may only view leaves out: the header's unlock,
 * combining several shapes, a photo's Replace and Crop, the flips, Order's buttons, lining up, Group
 * and Box.
 */
export const ONLY_ACTS: ReadonlySet<Control> = new Set([
  'unlock',
  'combine-shapes',
  'replace',
  'crop',
  'flip',
  'order',
  'line-up-frame',
  'line-up',
  'group',
  'boxSelection',
])

/** Sections that never show a text heading: the top align icon bar on Layout is self-explanatory. */
const UNHEADED: ReadonlySet<string> = new Set<LayerSectionId>(['quick-align', 'animate'])

/** A section showing one control. */
const oneControl = (id: Section['id'], control: Control): Section => ({ id, controls: [control] })

/**
 * The edit panel for the selected layers: two predictable fixed tabs — Design (kind-specific hero
 * controls like Typography/Image/Shape, then Fill/Colour, Appearance, inline Outline, inline
 * Effects) and Layout (Align, Position/Size/Rotate, Auto Layout for boxes, Constraints, and Order).
 */
export function panelOf(selected: Selected): PanelLayout {
  const lock: Control = selected.viewOnly ? 'locked' : 'unlock'
  const header: Control[] = selected.facts.locked.length > 0 ? [lock] : []
  const designSections: Section[] = [...designKindSectionsOf(selected), ...styleSectionsOf(selected)]
  const layoutSections: Section[] = [
    quickAlignOf(selected),
    { id: 'position', controls: ['position', 'flip'] },
    ...layoutKindSectionsOf(selected),
    oneControl('order', 'order'),
  ]
  const switcherTabs: SwitcherTab[] = [
    { id: 'design', sections: designSections },
    { id: 'layout', sections: layoutSections },
    { id: 'animate', sections: [oneControl('animate', 'animate')] },
  ]
  return selected.viewOnly ? viewOnly(header, switcherTabs) : { header, switcherTabs }
}

/**
 * The edit panel for the picked frame: Dimensions & Position, Background fill, and Animation &
 * choreography in one compact view.
 */
export function framePanelOf(picked: { viewOnly: boolean }): PanelLayout<FrameSectionId> {
  const header: Control[] = []
  const switcherTabs: SwitcherTab<FrameSectionId>[] = [
    {
      id: 'design',
      sections: [
        { id: 'frame-position', controls: ['frame-position'] },
        { id: 'background', controls: ['background'] },
        { id: 'frame-motion', controls: ['frame-motion'] },
      ],
    },
  ]
  return picked.viewOnly ? viewOnly(header, switcherTabs) : { header, switcherTabs }
}

/** Whether the panel shows its switcher: only for two tabs or more; one tab's sections follow the header. */
export function showsSwitcher<Id extends string>(layout: PanelLayout<Id>) {
  return layout.switcherTabs.length > 1
}

/**
 * The sections of `switcherTab` that show a heading: every section except those in `UNHEADED`.
 */
export function headedSections<Id extends string>(switcherTab: SwitcherTab<Id>): ReadonlySet<Id> {
  return new Set(switcherTab.sections.map((one) => one.id).filter((id) => !UNHEADED.has(id)))
}

/**
 * The tab whose colour Shift+I starts picking into: 'design', while it shows a colour the layers
 * take; none for a locked layer, whose colour is turned off, or a tab that may only view.
 */
export function colourPickedIn(selected: Selected): SwitcherTabId | null {
  if (selected.viewOnly || selected.facts.locked.length > 0) return null
  return styleSectionsOf(selected).some((s) => s.id === 'colour') ? 'design' : null
}

/** The Layout tab's top align bar: frame align for one layer, or align/distribute + Group/Box for several. */
function quickAlignOf({ several }: Selected): Section {
  return several
    ? { id: 'quick-align', controls: ['line-up', 'group', 'boxSelection'] }
    : { id: 'quick-align', controls: ['line-up-frame'] }
}

/** Visual kind-specific hero sections placed at the top of the Design tab. */
function designKindSectionsOf({ kind, facts, several }: Selected): Section[] {
  if (kind === 'text') {
    return [
      {
        id: 'typography',
        controls: ['font', 'size', 'text-style', 'align', 'list', 'case', 'curve', 'spacing', 'features'],
      },
    ]
  }
  if (facts.anyText) {
    return [{ id: 'typography', controls: ['font'] }]
  }
  if (kind === 'photo') {
    return [{ id: 'image', controls: several ? ['replace', 'fit', 'edit'] : ['replace', 'crop', 'fit', 'edit'] }]
  }
  if (facts.videos) {
    return [oneControl('video', 'video')]
  }
  if (kind === 'shape') {
    return [
      // A rectangle's corners live in Appearance so Corners has one consistent home everywhere.
      ...(facts.ownShape && facts.ownShape !== 'rect' ? [oneControl('shape', 'shape')] : []),
      ...(facts.booleans ? [oneControl('combine', 'combine')] : []),
      ...(several ? [oneControl('combine-shapes', 'combine-shapes')] : []),
    ]
  }
  return []
}

/** Auto Layout section placed on the Layout tab for a single box or a photo held in a box. */
function layoutKindSectionsOf({ kind, facts, several }: Selected): Section[] {
  if (several) return []
  if (kind === 'box' || (kind === 'photo' && facts.boxes)) return [oneControl('layout', 'box')]
  return []
}

/**
 * Style & visual sections on the Design tab: Mask (if all are masks), Fill/Colour (text, non-line
 * shapes, boxes), Appearance (Opacity + Blend mode + Corners when every selected layer supports
 * per-corner radii), inline Outline, and inline Effects.
 */
function styleSectionsOf({ kind, facts }: Selected): Section[] {
  const shapesOrBoxes = kind === 'shape' || kind === 'box' || (kind === 'mixed' && facts.shapesOrBoxes)
  const sections: Section[] = []
  if (facts.masks) sections.push(oneControl('mask', 'mask'))
  if (kind === 'text' || (shapesOrBoxes && !facts.lines && !facts.videos)) sections.push(oneControl('colour', 'colour'))
  sections.push({
    id: 'appearance',
    controls: facts.eachCorner ? ['appearance', 'corners'] : ['appearance'],
  })
  if (kind === 'text' || kind === 'photo' || shapesOrBoxes) sections.push(oneControl('outline', 'outline'))
  sections.push(oneControl('effects', 'effects'))
  return sections
}

/** The panel a tab that may only view sees: every control that only acts left out, and what is left empty with it. */
function viewOnly<Id extends string>(header: Control[], switcherTabs: SwitcherTab<Id>[]): PanelLayout<Id> {
  const shows = (control: Control) => !ONLY_ACTS.has(control)
  return {
    header: header.filter(shows),
    switcherTabs: switcherTabs
      .map((switcherTab) => ({
        ...switcherTab,
        sections: switcherTab.sections
          .map((section) => ({ ...section, controls: section.controls.filter(shows) }))
          .filter((section) => section.controls.length > 0),
      }))
      .filter((switcherTab) => switcherTab.sections.length > 0),
  }
}
