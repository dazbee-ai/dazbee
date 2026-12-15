'use client'

// Which card the edit panel shows, and the cards for the selection: the picked frame's, the picked
// section's (`section/section-panel.tsx`), the picked connector's (`section/connector-panel.tsx`), the
// selected layers', and the font chooser in the panel's place.
import dynamic from 'next/dynamic'
import type { ReactNode } from 'react'

import type { Editor } from '@dazbee/editor'

import { useFontCatalog } from '@/components/brand-kit/font-catalog.ts'
import { AnimateSection } from '@/components/editor/edit-panel/animate-tab/animate-tab.tsx'
import { FrameMotionSection } from '@/components/editor/edit-panel/animate-tab/frame-motion-section.tsx'
import { OrderSection, PositionSection, QuickAlignSection } from '@/components/editor/edit-panel/arrange/arrange.tsx'
import { BackgroundSection } from '@/components/editor/edit-panel/frame/background.tsx'
import { FramePositionSection } from '@/components/editor/edit-panel/frame/position.tsx'
import type { FrameSectionProps } from '@/components/editor/edit-panel/frame/types.ts'
import { ImageSection } from '@/components/editor/edit-panel/image-tab/image-tab.tsx'
import { ConnectorPanel } from '@/components/editor/edit-panel/section/connector-panel.tsx'
import { SectionPanel } from '@/components/editor/edit-panel/section/section-panel.tsx'
import { PanelHeader } from '@/components/editor/edit-panel/tabs/panel-header.tsx'
import { STYLE_SECTION_PARTS } from '@/components/editor/edit-panel/tabs/style-sections.tsx'
import {
  framePanelOf,
  type FrameSectionId,
  type PanelLayout,
  panelOf,
  type Section,
  type SectionProps,
} from '@/components/editor/edit-panel/tabs/tabs.ts'
import { TypographySection } from '@/components/editor/edit-panel/text-tab/text-tab.tsx'
import {
  FONT_CHOOSER,
  isPanel,
  panelFor,
  selectionPanelShows,
  useEditState,
  useSelectionFollower,
} from '@/components/editor/edit-store.ts'
import { usePickedConnector, usePickedFrame, usePickedSection, useSelection } from '@/components/editor/editor-hooks.ts'
import { ICON_BUTTON } from '@/components/editor/styles.ts'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { useViewOnly, ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { HashIcon, LockSimpleIcon } from '@/components/ui/icons.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format, type Messages } from '@/lib/i18n/index.ts'

import { closePanel, PanelFrame, SelectionPanel } from './edit-panel.tsx'
import { LayoutSection } from './layout-section.tsx'
import { CombineSection, CombineShapesSection, ShapeSection } from './shape-sections.tsx'
import { usePressWatch, useSheetClear } from './sheet-clear.ts'
import { useEditSheet } from './sheet-heights.ts'
import { factsOf, kindOf, type PanelProps, type Target, useTarget } from './target.ts'
import { VideoSection } from './video-panel.tsx'

const FontChooser = dynamic(() => import('@/components/editor/fonts/font-chooser.tsx').then((m) => m.FontChooser), {
  ssr: false,
})

/** What each section holds for the selection, by the section's id. */
const SECTIONS: Record<Section['id'], (props: SectionProps) => ReactNode> = {
  'quick-align': QuickAlignSection,
  position: PositionSection,
  typography: TypographySection,
  image: ImageSection,
  video: VideoSection,
  shape: ShapeSection,
  combine: CombineSection,
  'combine-shapes': CombineShapesSection,
  layout: LayoutSection,
  ...STYLE_SECTION_PARTS,
  order: OrderSection,
  animate: AnimateSection,
}
/** What each section holds for the picked frame, by the section's id. */
const FRAME_SECTIONS: Record<FrameSectionId, (props: FrameSectionProps) => ReactNode> = {
  'frame-position': FramePositionSection,
  background: BackgroundSection,
  'frame-motion': FrameMotionSection,
}

/** The picked section or connector as the edit panel's pop-ups follow it, told apart from a frame; null with neither. */
const pickedItemKey = (section: string | null, connector: string | null) =>
  section !== null ? `section ${section}` : connector !== null ? `connector ${connector}` : null

/** Accessible name of the selected layers for screen readers. */
const layersName = (target: Target, p: Messages['editor']['props']) =>
  target.ids.length > 1 ? format(p.layers, { n: target.ids.length }) : target.names[0] || p.layer

/**
 * The edit panel, following the selection: open while layers are selected or a frame, section or connector is picked,
 * unless the font chooser or a design card takes its place, which a change of selection closes.
 */
export function EditPanel({ editor, workspaceId, brandId }: { editor: Editor; workspaceId: string; brandId: string }) {
  const open = useEditState((s) => (isPanel(s.open) ? s.open : null))
  const viewOnly = useViewOnly()
  const ids = useSelection(editor)
  const picked = usePickedFrame(editor)
  const section = usePickedSection(editor)
  const connector = usePickedConnector(editor)
  useSelectionFollower(ids, picked ?? pickedItemKey(section, connector))
  usePressWatch()
  useSheetClear(editor, ids, useEditSheet())
  const selected = useTarget(editor, ids)
  const shows = panelFor(selected !== null, picked)
  if (shows === 'frame' && picked)
    return <FramePanel editor={editor} frameId={picked} workspaceId={workspaceId} brandId={brandId} />
  if (!selected && section) return <SectionPanel editor={editor} sectionId={section} />
  if (!selected && connector) return <ConnectorPanel editor={editor} connectorId={connector} />
  if (!selected) return null
  const { target, design } = selected
  if (open === FONT_CHOOSER)
    return <FontPanel target={target} design={design} workspaceId={workspaceId} brandId={brandId} />
  const kind = kindOf(target)
  const facts = factsOf(target, design)
  const layout = panelOf({ kind, facts, several: target.ids.length > 1, viewOnly })
  if (!selectionPanelShows(open, layout.switcherTabs.length > 0)) return null
  return <LayersPanel {...{ target, design, workspaceId, brandId, layout }} locked={facts.locked} />
}

/**
 * The edit panel for the picked frame: Dimensions & Position, Background, and Animation in one
 * compact view under a crisp FigCraft frame header.
 */
function FramePanel({ editor, frameId, workspaceId, brandId }: Omit<FrameSectionProps, 'design'>) {
  const visible = useEditState((s) => selectionPanelShows(s.open, true))
  const viewOnly = useViewOnly()
  const { design } = useLiveDesign(editor)
  const frame = design.frames[frameId]
  if (!frame || !visible) return null
  const layout = framePanelOf({ viewOnly })
  const frameDims = `${Math.round(frame.width)} × ${Math.round(frame.height)}`
  return (
    <SelectionPanel
      editor={editor}
      layout={layout}
      named={{ 'data-frame': frameId }}
      header={
        <PanelHeader
          editor={editor}
          name={frame.name}
          icon={<HashIcon size={13} aria-hidden className="text-accent-text" />}
          subtitle={<span className="shrink-0 font-mono text-micro text-subtle tabular-nums">{frameDims}</span>}
          controls={layout.header}
        />
      }
      section={(section) => {
        const Content = FRAME_SECTIONS[section.id]
        return (
          <Content
            key={`${section.id} ${frameId}`}
            editor={editor}
            design={design}
            frameId={frameId}
            workspaceId={workspaceId}
            brandId={brandId}
          />
        )
      }}
    />
  )
}

/**
 * The font chooser, in the edit panel's place: its back arrow, or Esc, returns to the inspector,
 * the focus to its font. The chooser's search takes the focus as it opens.
 */
function FontPanel({ target, workspaceId, brandId }: PanelProps) {
  const { bar, editPanel } = useMessages().editor
  const { catalog, fetched, refresh } = useFontCatalog(workspaceId, brandId)
  return (
    <PanelFrame id={FONT_CHOOSER} title={bar.panels.font} focus={false} back={editPanel.backToText} fills>
      <ViewOnlyFieldset>
        <FontChooser
          editor={target.editor}
          workspaceId={workspaceId}
          brandId={brandId}
          catalog={catalog}
          fetched={fetched}
          refresh={refresh}
          onDone={() => closePanel(FONT_CHOOSER, true)}
        />
      </ViewOnlyFieldset>
    </PanelFrame>
  )
}

/**
 * The edit panel for selected layers: Design | Animate pill tabs straight into unified hairline
 * sections, with lock/unlock surfaced inline on the tab bar only when the selection is locked.
 */
function LayersPanel({
  layout,
  locked,
  ...props
}: PanelProps & {
  layout: PanelLayout
  locked: string[]
}) {
  const { target } = props
  const t = useMessages()
  const showUnlock = layout.header.includes('unlock')
  const showLocked = layout.header.includes('locked')
  const tabEnd = showUnlock ? (
    <Tooltip label={t.editor.editPanel.unlock}>
      <button
        type="button"
        aria-label={t.editor.editPanel.unlock}
        data-testid="panel-unlock"
        onClick={() => target.editor.setLocked(locked, false)}
        className={`${ICON_BUTTON} text-text`}
      >
        <LockSimpleIcon size={14} weight="fill" aria-hidden />
      </button>
    </Tooltip>
  ) : showLocked ? (
    <span
      role="img"
      aria-label={t.editor.editPanel.locked}
      data-testid="panel-locked"
      className="grid size-7 place-items-center text-muted"
    >
      <LockSimpleIcon size={14} aria-hidden />
    </span>
  ) : undefined

  return (
    <SelectionPanel
      editor={target.editor}
      layout={layout}
      named={{ 'data-selection': target.ids.join(' ') }}
      srTitle={layersName(target, t.editor.props)}
      tabEnd={tabEnd}
      banner={
        locked.length > 0 ? (
          <p className="border-b border-line bg-field px-4 py-2 text-caption text-muted">{t.editor.bar.lockedRow}</p>
        ) : undefined
      }
      section={(section, headed) => {
        const Content = SECTIONS[section.id]
        return (
          <Content key={[section.id, ...target.ids].join(' ')} {...props} controls={section.controls} headed={headed} />
        )
      }}
    />
  )
}
