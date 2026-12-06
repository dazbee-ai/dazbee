'use client'

// The editor's chrome, as mocks/06-editor draws it: the rail (Layers, Assets, Brand, Pages and Versions), whose lit
// button is the open panel's; the left panel with Back and the design's name atop it; Snapshot, Share and Export at
// the stage's top end; and the tool dock at the bottom, its tools then Undo and the zoom. A picked AI frame shows the
// glass bar above it, and a failed AI frame its note. Nothing else sits over the canvas: with the left panel closed,
// the rail's mark leads home. On a phone, which has no rail, a pill at the stage's top start holds the mark, the brand
// and the design's name, and a tab bar at the bottom holds the panels' buttons, then
// the tool button, which opens the dock above it as a tray, then the zoom. The canvas runs edge to edge under all of
// it; the stage is the editor itself, told which edges the chrome covers so it fits the ads between.
import { MotionConfig, useReducedMotion } from 'motion/react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { Editor, ShapeMenuTool } from '@dazbee/editor'

import { useCopyPngKey } from '@/components/editor/menus/copy-png-key.ts'
import type { FrameTool } from '@/components/editor/menus/frame-menu.tsx'
import { QuickActions } from '@/components/editor/menus/quick-actions.tsx'
import type { SelectTool } from '@/components/editor/menus/select-menu.tsx'
import { AiNote } from '@/components/ui/ai-note.tsx'
import { DazbeeMark } from '@/components/ui/dazbee-mark.tsx'
import { CaretLeftIcon } from '@/components/ui/icons.tsx'
import { brandPath, workspacePath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import type { ValueStore } from '@/lib/editor/value-store.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { dirOf } from '@/lib/i18n/index.ts'
import { usePhone } from '@/lib/phone.ts'

import { AiFrameNotes } from './ai-frame-notes.tsx'
import { useAssetsKey } from './assets-key.ts'
import { DesignName } from './design-name.tsx'
import { type Flyout, isMenuSheet, isPanel, isSheet, setFlyout, setIslandsBottom, useEditState } from './edit-store.ts'
import { EditorRail } from './editor-rail.tsx'
import { FlyoutButtons } from './flyout-buttons.tsx'
import { FlyoutCard } from './flyout-card.tsx'
import { GlassBar } from './glass-bar.tsx'
import { OpeningHeaderActions } from './header-actions.tsx'
import { useKeepOpeningFrames } from './opening-state.tsx'
import { SaveStatus } from './save-status.tsx'
import { type ChromeInsets, measureInsets } from './stage-insets.ts'
import { BAR_DIVIDER } from './styles.ts'
import { NoticeToast, ToastSlot } from './toasts.tsx'
import { type Tool, ToolButton, ToolDock, useToolTray } from './tool-dock.tsx'
import { useViewOnly } from './view-only.tsx'

const CHROME = { duration: 0.18, ease: [0.2, 0.8, 0.2, 1] as const }

export function EditorShell({
  workspaceId,
  brandId,
  brandName,
  designName,
  onRename,
  status,
  history,
  tool: shownTool,
  shape = 'rect',
  frameTool = 'frame',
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
  /** Undo, after the dock's tools. */
  history?: ReactNode
  /** The tool in use, when the editor decides it (a key, or drawing a shape ends); the dock keeps its own otherwise. */
  tool?: Tool
  /** The shape the shape tool draws (#44). */
  shape?: ShapeMenuTool
  /** The tool the dock's Frame button picks: the last of Frame and Section picked. */
  frameTool?: FrameTool
  /** The tool the dock's Select button picks: the last of Select and Hand picked. */
  selectTool?: SelectTool
  onToolChange?: (tool: Tool, shape: ShapeMenuTool) => void
  /** The zoom: at the dock's end, or on a phone in the tab bar after the tool button (`inBar`). */
  corner?: (inBar: boolean) => ReactNode
  /** Called with the stage's edges the always-on chrome covers, once it is first measured and whenever they change. */
  onInsets?: (insets: ChromeInsets) => void
  /** False until the stage has fitted the design between the chrome: the editor is not ready before. */
  fitted?: boolean
  /** The design's actions at the header's end: Snapshot, Share and Export; while it opens, the three greyed out. */
  actions?: ReactNode
  /** The account avatar after it, with language, theme, settings and sign out. */
  account?: ReactNode
  /** What a flyout shows once its ticket fills it, such as the asset library (#52); an empty state until then. */
  flyouts?: Partial<Record<Flyout, ReactNode>>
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
  const phone = usePhone()
  const [ownTool, setTool] = useState<Tool>('select')
  const tool = shownTool ?? ownTool
  const viewOnly = useViewOnly()
  useCopyPngKey(editor)
  useKeepOpeningFrames(editor, fitted, designId)
  const flyoutTitle = (id: Flyout) =>
    id === 'pages' ? t.editor.pages.title : id === 'versions' ? t.editor.versions.title : t.editor[id]
  // What the editor has open: on a phone an edit panel, the full menu or the right-click menu is a
  // sheet, which hides the tab bar, and a sheet closes a flyout and the tool tray, as they close
  // it; so does the selection's edit panel at its full height, but not low, when the tab bar shows
  // under it. Pages opens above the tab bar instead. The tab bar keeps its place unseen under the
  // sheet, so the stage's insets keep it and a frame shown as the sheet closes lands clear of where
  // it comes back.
  const edit = useEditState()
  const { flyout } = edit
  const sheet = phone && (isSheet(edit.open) || isMenuSheet(edit) || edit.fullSheet)
  const panelOnPhone = sheet || (phone && isPanel(edit.open))
  // A menu sheet reaches the top of a short phone, so the header's islands give way to it.
  const menuSheet = phone && isMenuSheet(edit)
  const tray = useToolTray(phone)
  const { setOpen: setTray } = tray
  useEffect(() => {
    if (!panelOnPhone) return
    setFlyout(null)
    setTray(false)
  }, [panelOnPhone, setTray])
  // Open Layers by default on wide desktop screens (matching Studio mock 16-editor), and clean up on unmount.
  useEffect(() => {
    if (window.innerWidth >= 1024) setFlyout('layers')
    return () => setFlyout(null)
  }, [])
  useAssetsKey(phone)
  const stage = useRef<HTMLElement>(null)

  const startIsland = useRef<HTMLDivElement>(null)
  const endIsland = useRef<HTMLDivElement>(null)
  const tabBar = useRef<HTMLElement>(null)
  const dock = tray.box
  const reported = useRef('')
  const report = useRef(onInsets)
  report.current = onInsets
  // The zoom pill and Pages at the stage's bottom corner, so the ads end above them; on a phone they
  // are in the tab bar.
  const cornerPieces = () => [
    stage.current?.querySelector('[data-zoom]') ?? null,
    stage.current?.querySelector('[data-pages]') ?? null,
  ]
  useLayoutEffect(() => {
    const measure = () => {
      if (!stage.current) return
      const boxOf = (el: Element | null) => el?.getBoundingClientRect() ?? null
      const area = stage.current.getBoundingClientRect()
      const islands = [boxOf(startIsland.current), boxOf(endIsland.current)]
      setIslandsBottom(Math.round(Math.max(0, ...islands.map((box) => (box ? box.bottom - area.top : 0)))))
      const insets = measureInsets(
        area,
        {
          islands,
          tabBar: boxOf(tabBar.current),
          dock: [dock.current, ...cornerPieces()].map(boxOf),
        },
        rtl,
      )
      const key = JSON.stringify(insets)
      if (key === reported.current) return
      reported.current = key
      report.current?.(insets)
    }
    const watch = new ResizeObserver(measure)
    for (const el of [
      stage.current,
      startIsland.current,
      endIsland.current,
      tabBar.current,
      dock.current,
      ...cornerPieces(),
    ])
      if (el) watch.observe(el)
    measure()
    return () => watch.disconnect()
  }, [phone, dock, rtl])

  const cardFlyout = flyout
  const flyoutButtons = <FlyoutButtons flyout={flyout} title={flyoutTitle} phone={phone} rtl={rtl} reduced={reduced} />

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

  return (
    <MotionConfig reducedMotion="user">
      {/* While the phone's tool tray is open, what rests above the tab bar gives way to it (UNDER_TOOL_TRAY). */}
      <div data-tray={tray.open ? '' : undefined} className="group/shell h-dvh overflow-hidden bg-bg text-text">
        <div className="relative flex h-full min-h-0">
          {/* The rail and the left panel beside the stage, on a tablet or desktop. */}
          {!phone && (
            <EditorRail
              workspaceId={workspaceId}
              brandId={brandId}
              brandName={brandName}
              flyout={flyout}
              rtl={rtl}
              account={account}
            />
          )}

          {!phone && (
            <FlyoutCard
              flyout={cardFlyout}
              title={flyoutTitle}
              brandName={brandName}
              flyouts={flyouts}
              chrome={chrome}
              phone={false}
              rtl={rtl}
              stage={stage}
              topHeader={dockedHeader}
            />
          )}

          {phone && (
            <nav
              ref={tabBar}
              aria-label={t.editor.tools}
              data-testid="tab-bar"
              className={cn(
                // Clipped, so the AI button's soft gradient stays inside and never shows on the canvas.
                'absolute start-1/2 bottom-3 z-20 flex -translate-x-1/2 items-center gap-2 overflow-hidden rounded-full surface-frost p-2 rtl:translate-x-1/2',
                sheet && 'invisible',
              )}
            >
              {flyoutButtons}
              <span aria-hidden className={BAR_DIVIDER} />
              <div className="flex items-center gap-0.5">
                <ToolButton tray={tray} tool={tool} shape={shape} />
                {corner?.(true)}
              </div>
            </nav>
          )}

          {phone && (
            <FlyoutCard
              flyout={cardFlyout}
              title={flyoutTitle}
              brandName={brandName}
              flyouts={flyouts}
              chrome={chrome}
              phone={phone}
              rtl={rtl}
              stage={stage}
            />
          )}

          <main ref={stage} className="group/stage studio-board-bg relative min-w-0 flex-1 overflow-clip">
            {/* Over the stage's top: the start pill on a phone; Snapshot, Share and Export at the end. */}
            <header
              className={cn(
                'pointer-events-none absolute start-4 end-6 top-4 z-30 flex items-center justify-between gap-3',
                menuSheet && 'invisible',
              )}
            >
              {phone ? (
                <div
                  ref={startIsland}
                  data-testid="island-start"
                  className="pointer-events-auto flex min-w-0 items-center gap-2 rounded-full border border-line bg-bg py-1 ps-1.5 pe-3 shadow-panel"
                >
                  <Link
                    href={workspacePath(workspaceId)}
                    aria-label={t.library.home}
                    className="studio-ghost grid size-8 shrink-0 place-items-center rounded-full"
                  >
                    <DazbeeMark size={18} />
                  </Link>
                  <nav aria-label={t.library.designs} className="flex min-w-0 items-center gap-1.5 text-small">
                    <Link
                      href={brandPath(workspaceId, brandId)}
                      className="truncate text-muted transition-colors hover:text-text max-sm:hidden"
                    >
                      {brandName}
                    </Link>
                    <span aria-hidden className="text-subtle max-sm:hidden">
                      /
                    </span>
                    <DesignName name={designName} onRename={onRename} />
                  </nav>
                  <SaveStatus status={status} fitted={fitted} />
                </div>
              ) : (
                <div ref={startIsland} />
              )}
              <div
                ref={endIsland}
                data-testid="island-end"
                className="pointer-events-auto flex shrink-0 items-center gap-1.5"
              >
                {actions ?? <OpeningHeaderActions />}
                {phone && account}
              </div>
            </header>
            {children}
            <ToolDock
              tray={tray}
              tool={tool}
              shape={shape}
              frameTool={frameTool}
              selectTool={selectTool}
              sheet={sheet}
              viewOnly={viewOnly}
              onImage={() => setFlyout('assets')}
              end={
                phone ? undefined : (
                  <>
                    {history}
                    {corner?.(false)}
                  </>
                )
              }
              onPick={(id, picked) => {
                setTool(id)
                onToolChange?.(id, picked)
              }}
            />
            {editor && <AiFrameNotes workspaceId={workspaceId} brandId={brandId} editor={editor} />}
            {editor && <GlassBar editor={editor} />}
            <ToastSlot editor={editor}>
              {toast ?? (aiToast && <NoticeToast key={aiToast.at} message={aiToast.text} onDone={endAiToast} />)}
            </ToastSlot>
            <AiNote openDesignId={designId} tell={tellAi} />
            <QuickActions editor={editor} tray={tray} />
          </main>
        </div>
      </div>
    </MotionConfig>
  )
}
