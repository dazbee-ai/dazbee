'use client'

// The editor's chrome, as mocks/06-editor draws it: the rail (Layers, Assets, Brand, Pages and Versions), whose lit
// button is the open panel's; the left panel with Back and the design's name atop it; Snapshot, Share and Export at
// the stage's top end; and the tool dock at the bottom, its tools then Undo and the zoom. A picked AI frame shows the
// glass bar above it, and a failed AI frame its note. Nothing else sits over the canvas: with the left panel closed,
// the rail's mark leads home. The canvas runs edge to edge under all of it; the stage is the editor itself, told which edges the chrome covers so it fits the ads between.
import { MotionConfig, useReducedMotion } from 'motion/react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import type { Editor, ShapeMenuTool } from '@dazbee/editor'

import { useCopyPngKey } from '@/components/editor/menus/copy-png-key.ts'
import { QuickActions } from '@/components/editor/menus/quick-actions.tsx'
import type { SelectTool } from '@/components/editor/menus/select-menu.tsx'
import { DEFAULT_DRAWER_HEIGHT, TimelineDock } from '@/components/editor/timeline/timeline-dock.tsx'
import { VariantSwitcherBar } from '@/components/editor/variants/variant-switcher-bar.tsx'
import { AiNote } from '@/components/ui/ai-note.tsx'
import { CaretLeftIcon } from '@/components/ui/icons.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import type { ValueStore } from '@/lib/editor/value-store.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { dirOf } from '@/lib/i18n/index.ts'

import { AiFrameNotes } from './ai-frame-notes.tsx'
import { useAssetsKey } from './assets-key.ts'
import { DesignName } from './design-name.tsx'
import { type Flyout, isPanel, setFlyout, setIslandsBottom, useEditState } from './edit-store.ts'
import { EditorRail } from './editor-rail.tsx'
import { FlyoutCard } from './flyout-card.tsx'
import { GlassBar } from './glass-bar.tsx'
import { HeaderStartSlotContext, OpeningHeaderActions } from './header-actions.tsx'
import { useKeepOpeningFrames } from './opening-state.tsx'
import { SaveStatus } from './save-status.tsx'
import { type ChromeInsets, measureInsets } from './stage-insets.ts'
import { NoticeToast, ToastSlot } from './toasts.tsx'
import { type Tool, ToolDock } from './tool-dock.tsx'
import { useViewOnly } from './view-only.tsx'

const CHROME = { duration: 0.18, ease: [0.2, 0.8, 0.2, 1] as const }

export function EditorShell({
  workspaceId,
  brandId,
  brandName,
  designName,
  onRename,
  status,
  tool: shownTool,
  shape = 'rect',
  selectTool = 'select',
  onToolChange,
  corner,
  onInsets,
  fitted = true,
  actions,
  account,
  flyouts,
  editor = null,
  toast,
  children,
}: {
  workspaceId: string
  brandId: string
  brandName: string
  designName: string
  /** Saves a new name for the design; left out, the name can't be changed here. */
  onRename?: (name: string) => Promise<void>
  /** The editor's save state, or what it is doing before it opens. */
  status: ValueStore<string>
  /** The tool in use, when the editor decides it (a key, or drawing a shape ends); the dock keeps its own otherwise. */
  tool?: Tool
  /** The shape the shape tool draws (#44). */
  shape?: ShapeMenuTool
  /** The tool the dock's Select button picks: the last of Select and Hand picked. */
  selectTool?: SelectTool
  onToolChange?: (tool: Tool, shape: ShapeMenuTool) => void
  /** The zoom, at the dock's end. */
  corner?: ReactNode
  /** Called with the stage's edges the always-on chrome covers, once it is first measured and whenever they change. */
  onInsets?: (insets: ChromeInsets) => void
  /** False until the stage has fitted the design between the chrome: the editor is not ready before. */
  fitted?: boolean
  /** The design's actions at the header's end: Snapshot, Share and Export; while it opens, the three greyed out. */
  actions?: ReactNode
  /** The account avatar after it, with language, theme, settings and sign out. */
  account?: ReactNode
  /** What a flyout shows once its ticket fills it, such as the asset library (#52); an empty state until then. */
  flyouts?: Partial<Record<Flyout, ReactNode>> | ((id: Flyout) => ReactNode)
  /** The editor, once it runs: a toast keeps off its selection. */
  editor?: Editor | null
  /** The toast over the stage, if one shows: the undo toast or a notice. */
  toast?: ReactNode
  children: ReactNode
}) {
  const t = useMessages()
  // The design open, from the address: its AI notes show as its toast.
  const { designId } = useParams<{ designId: string }>()
  const [aiToast, setAiToast] = useState<{ text: string; at: number } | null>(null)
  const tellAi = useCallback((text: string) => setAiToast({ text, at: Date.now() }), [])
  const endAiToast = useCallback(() => setAiToast(null), [])
  const rtl = dirOf(useLocale()) === 'rtl'
  // Motion's own reduced-motion mode still fades; chrome should simply appear.
  const reduced = useReducedMotion()
  const chrome = reduced ? { duration: 0 } : CHROME
  const [ownTool, setTool] = useState<Tool>('select')
  const tool = shownTool ?? ownTool
  const viewOnly = useViewOnly()
  const [timelineOpen, setTimelineOpen] = useState(false)
  const [drawerHeight, setDrawerHeight] = useState(DEFAULT_DRAWER_HEIGHT)
  const [hasSelectionPanel, setHasSelectionPanel] = useState(false)
  useEffect(() => {
    if (!editor) {
      setTimelineOpen(false)
      setHasSelectionPanel(false)
      return
    }
    const syncPanel = () =>
      setHasSelectionPanel(
        editor.selection().length > 0 ||
          editor.pickedFrame() !== null ||
          editor.pickedSection() !== null ||
          editor.pickedConnector() !== null,
      )
    setTimelineOpen(editor.playback.timelineOpen())
    syncPanel()
    const offPlay = editor.playback.onChange(() => setTimelineOpen(editor.playback.timelineOpen()))
    const offSel = editor.onSelection(syncPanel)
    const offFrame = editor.onFramePick(syncPanel)
    const offSec = editor.onSectionPick(syncPanel)
    const offConn = editor.onConnectorPick(syncPanel)
    return () => {
      offPlay()
      offSel()
      offFrame()
      offSec()
      offConn()
    }
  }, [editor])
  useCopyPngKey(editor)
  useKeepOpeningFrames(editor, fitted, designId)
  const flyoutTitle = (id: Flyout) =>
    id === 'pages' ? t.editor.pages.title : id === 'versions' ? t.editor.versions.title : t.editor[id]
  // Until the screen's width is known, the shell draws Layers open (hidden below 1024 px), as a wide screen opens the
  // editor, so the panel is there from the first paint instead of pushing the stage aside a render later.
  const [settled, setSettled] = useState(false)
  const openFlyout = useEditState((s) => s.flyout)
  const panelOpen = useEditState((s) => isPanel(s.open))
  const clearRightPanel = hasSelectionPanel || panelOpen
  const flyout = settled ? openFlyout : 'layers'
  // Opens Layers on wide screens before the first paint, and closes the panel on unmount.
  useLayoutEffect(() => {
    if (window.innerWidth >= 1024) setFlyout('layers')
    setSettled(true)
    return () => setFlyout(null)
  }, [])
  useAssetsKey()
  const stage = useRef<HTMLElement>(null)

  const startIsland = useRef<HTMLDivElement>(null)
  const [startSlot, setStartSlot] = useState<HTMLDivElement | null>(null)
  const setStartRef = useCallback((el: HTMLDivElement | null) => {
    startIsland.current = el
    setStartSlot(el)
  }, [])
  const startSlotValue = useMemo(() => ({ mounted: true, node: startSlot }), [startSlot])
  const endIsland = useRef<HTMLDivElement>(null)
  const dock = useRef<HTMLDivElement>(null)
  const reported = useRef('')
  const report = useRef(onInsets)
  report.current = onInsets
  const remeasure = useRef<() => void>(() => undefined)
  const onTimelineSettled = useCallback(() => remeasure.current(), [])
  // Pages and timeline drawer chrome at the stage's bottom, so the ads end above them.
  const cornerPieces = () => [
    stage.current?.querySelector('[data-pages]') ?? null,
    stage.current?.querySelector('[data-timeline-chrome]') ?? null,
  ]
  useLayoutEffect(() => {
    const measure = () => {
      if (!stage.current) return
      const boxOf = (el: Element | null) => el?.getBoundingClientRect() ?? null
      const area = stage.current.getBoundingClientRect()
      const endBox = boxOf(endIsland.current)
      const islands = [boxOf(startIsland.current), endBox]
      setIslandsBottom(Math.round(Math.max(0, endBox ? endBox.bottom - area.top : 0)))
      const insets = measureInsets(
        area,
        {
          islands,
          dock: [dock.current, ...cornerPieces()].map(boxOf),
        },
        rtl,
        window.innerWidth,
      )
      const key = JSON.stringify(insets)
      if (key === reported.current) return
      reported.current = key
      report.current?.(insets)
    }
    const watch = new ResizeObserver(measure)
    const observeAll = () => {
      watch.disconnect()
      for (const el of [stage.current, startIsland.current, endIsland.current, dock.current, ...cornerPieces()])
        if (el) watch.observe(el)
    }
    remeasure.current = () => {
      observeAll()
      measure()
    }
    observeAll()
    measure()
    return () => {
      watch.disconnect()
    }
  }, [rtl, timelineOpen, drawerHeight])

  const dockedHeader = (
    <div className="flex h-11 items-center gap-1 pe-1">
      <Link
        href={brandPath(workspaceId, brandId)}
        aria-label={brandName}
        title={brandName}
        className="studio-ghost grid size-9 shrink-0 place-items-center rounded-full text-text"
      >
        <CaretLeftIcon size={18} aria-hidden className="rtl:-scale-x-100" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col items-start leading-[1.2]">
        <DesignName name={designName} onRename={onRename} large />
        <SaveStatus status={status} fitted={fitted} line />
      </div>
    </div>
  )

  const bottomDock = (
    <TimelineDock
      editor={editor}
      timelineOpen={timelineOpen}
      clearRightPanel={clearRightPanel}
      height={drawerHeight}
      onHeightChange={setDrawerHeight}
      onSettled={onTimelineSettled}
      dock={(expanded) => (
        <ToolDock
          box={dock}
          editor={editor}
          tool={tool}
          shape={shape}
          selectTool={selectTool}
          viewOnly={viewOnly}
          expanded={expanded}
          onToggleTimeline={editor ? () => editor.playback.toggleTimeline() : undefined}
          onPick={(id, picked) => {
            setTool(id)
            onToolChange?.(id, picked)
          }}
        />
      )}
    />
  )

  return (
    <MotionConfig reducedMotion="user">
      <div className="studio-workspace h-dvh overflow-hidden bg-bg text-text">
        <div className="relative flex h-full min-h-0">
          {/* The rail and the left panel beside the stage. */}
          <EditorRail workspaceId={workspaceId} brandId={brandId} flyout={flyout} rtl={rtl} account={account} />

          <FlyoutCard
            flyout={flyout}
            title={flyoutTitle}
            flyouts={flyouts}
            chrome={chrome}
            topHeader={dockedHeader}
            wideOnly={!settled}
          />

          <main ref={stage} className="group/stage studio-board-bg relative min-w-0 flex-1 overflow-clip">
            {/* Over the stage's top: optional board link at start, Zoom and Snapshot/Share/Export at end inside the right panel header. */}
            <HeaderStartSlotContext.Provider value={startSlotValue}>
              <header className="studio-editor-actions pointer-events-none absolute start-3.5 end-3 top-3 z-30 flex items-center justify-between gap-3">
                <div
                  ref={setStartRef}
                  data-testid="island-start"
                  className="pointer-events-auto flex min-w-0 items-center gap-1.5 empty:pointer-events-none"
                >
                  {editor && <VariantSwitcherBar {...{ editor, workspaceId, brandId }} />}
                </div>
                <div
                  ref={endIsland}
                  data-testid="island-end"
                  className="pointer-events-auto flex shrink-0 items-center justify-end gap-1.5"
                >
                  {corner && (
                    <div
                      data-testid="island-utility"
                      className="flex h-10 shrink-0 items-center rounded-row border border-line-strong bg-card shadow-panel"
                    >
                      {corner}
                    </div>
                  )}
                  {actions ?? <OpeningHeaderActions />}
                </div>
              </header>
            </HeaderStartSlotContext.Provider>
            {children}
            {bottomDock}
            {editor && <AiFrameNotes workspaceId={workspaceId} brandId={brandId} editor={editor} />}
            {editor && <GlassBar editor={editor} />}
            <ToastSlot editor={editor}>
              {toast ?? (aiToast && <NoticeToast key={aiToast.at} message={aiToast.text} onDone={endAiToast} />)}
            </ToastSlot>
            <AiNote openDesignId={designId} tell={tellAi} />
            <QuickActions editor={editor} />
          </main>
        </div>
      </div>
    </MotionConfig>
  )
}
